"""DentalNav imaging/vision sidecar.

Loopback-only companion service spawned by the Node.js API. It owns the
Python-only workloads: DICOM volume/slice rendering, marching-cubes surface
generation, OpenCV camera calibration and color-marker observation, and the
research PDF export. It never exposes uploaded files directly and only reads
paths inside the configured upload directory.
"""

import json
import math
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

try:
    from .imaging import (
        ImagingError, create_threshold_surface, inspect_series, load_volume,
        render_slice, render_volume_slice,
    )
    from .vision import VisionError, calibrate_intrinsics, detect_color_markers
    from .research_report import build_research_pdf
except ImportError:
    from imaging import (
        ImagingError, create_threshold_surface, inspect_series, load_volume,
        render_slice, render_volume_slice,
    )
    from vision import VisionError, calibrate_intrinsics, detect_color_markers
    from research_report import build_research_pdf


ROOT = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("NAVIGATION_DATA_DIR", ROOT / "data")).resolve()
UPLOAD_DIR = (DATA_DIR / "uploads").resolve()
RECONSTRUCTION_DIR = (DATA_DIR / "reconstructions").resolve()
HOST = os.environ.get("NAVIGATION_SIDECAR_HOST", "127.0.0.1")
PORT = int(os.environ.get("NAVIGATION_SIDECAR_PORT", "8001"))
TOKEN = os.environ.get("NAVIGATION_SIDECAR_TOKEN", "")
MAX_JSON_BYTES = 64 * 1024 * 1024

RECONSTRUCTION_DIR.mkdir(parents=True, exist_ok=True)


class SidecarError(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


def authorized(handler):
    return hmac_compare(handler.headers.get("X-Sidecar-Token", ""), TOKEN)


def hmac_compare(left, right):
    import hmac
    return hmac.compare_digest(str(left), str(right))


def upload_path(value):
    if not isinstance(value, str) or not value:
        raise SidecarError(400, "A stored upload path is required.")
    candidate = Path(value)
    if not candidate.is_absolute():
        candidate = UPLOAD_DIR / candidate
    resolved = candidate.resolve()
    try:
        resolved.relative_to(UPLOAD_DIR)
    except ValueError:
        raise SidecarError(400, "Requested file is outside the upload directory.")
    if not resolved.is_file():
        raise SidecarError(404, "Uploaded file was not found.")
    return resolved


def read_json(handler):
    try:
        length = int(handler.headers.get("Content-Length", ""))
    except ValueError:
        raise SidecarError(411, "Content-Length is required.")
    if length < 0 or length > MAX_JSON_BYTES:
        raise SidecarError(413, "Request body is too large.")
    try:
        payload = json.loads(handler.rfile.read(length) or b"{}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise SidecarError(400, "Request body must be valid JSON.")
    if not isinstance(payload, dict):
        raise SidecarError(400, "Request body must be a JSON object.")
    return payload


def finite_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


class Handler(BaseHTTPRequestHandler):
    server_version = "DentalNavSidecar/1.0"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def send_json(self, status, value):
        data = json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def send_bytes(self, status, content_type, data, headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def route(self):
        if not authorized(self):
            raise SidecarError(401, "Sidecar token is invalid.")
        path = urlparse(self.path).path
        query = parse_qs(urlparse(self.path).query)

        if self.command == "GET" and path == "/health":
            return self.send_json(200, {"ok": True})

        if self.command == "POST" and path == "/series":
            data = read_json(self)
            series = inspect_series(upload_path(data.get("path")))
            return self.send_json(200, {
                "series": {key: value for key, value in series.items() if not key.startswith("_")},
            })

        if self.command == "GET" and path == "/slice":
            source = upload_path(query.get("path", [""])[0])
            try:
                index = int(query.get("index", ["-"])[0])
            except ValueError:
                raise SidecarError(400, "Slice index must be an integer.")
            try:
                image, _ = render_slice(source, index)
            except ImagingError as error:
                raise SidecarError(422, str(error)) from error
            return self.send_bytes(200, "image/png", image)

        if self.command == "GET" and path == "/volume":
            source = upload_path(query.get("path", [""])[0])
            try:
                _, metadata = load_volume(source)
            except ImagingError as error:
                raise SidecarError(422, str(error)) from error
            return self.send_json(200, {"metadata": metadata})

        if self.command == "GET" and path == "/volume-slice":
            source = upload_path(query.get("path", [""])[0])
            plane = query.get("plane", [""])[0]
            try:
                index = int(query.get("index", ["-"])[0])
            except ValueError:
                raise SidecarError(400, "Slice index must be an integer.")
            try:
                image, _ = render_volume_slice(source, plane, index)
            except ImagingError as error:
                raise SidecarError(422, str(error)) from error
            return self.send_bytes(200, "image/png", image)

        if self.command == "POST" and path == "/surface":
            data = read_json(self)
            source = upload_path(data.get("path"))
            threshold = data.get("threshold")
            if not finite_number(threshold):
                raise SidecarError(400, "Surface threshold must be a finite numeric pixel value.")
            artifact_name = data.get("artifactName")
            if (not isinstance(artifact_name, str)
                    or not artifact_name.endswith(".ply")
                    or Path(artifact_name).name != artifact_name):
                raise SidecarError(400, "A valid .ply artifact name is required.")
            try:
                mesh, metadata = create_threshold_surface(source, float(threshold))
            except ImagingError as error:
                raise SidecarError(422, str(error)) from error
            artifact_path = RECONSTRUCTION_DIR / artifact_name
            temporary = artifact_path.with_suffix(".part")
            try:
                temporary.write_bytes(mesh)
                temporary.replace(artifact_path)
            except OSError:
                temporary.unlink(missing_ok=True)
                artifact_path.unlink(missing_ok=True)
                raise SidecarError(500, "Could not persist the generated surface artifact.")
            return self.send_json(201, {"metadata": metadata})

        if self.command == "POST" and path == "/calibrate":
            data = read_json(self)
            try:
                calibration = calibrate_intrinsics(
                    data.get("frames"),
                    data.get("checkerboardColumns"),
                    data.get("checkerboardRows"),
                    data.get("squareSizeMm"),
                )
            except VisionError as error:
                status = 503 if "OpenCV" in str(error) else 422
                raise SidecarError(status, str(error)) from error
            return self.send_json(201, {"calibration": calibration})

        if self.command == "POST" and path == "/markers":
            data = read_json(self)
            try:
                observation = detect_color_markers(
                    data.get("frame"),
                    data.get("markerA"),
                    data.get("markerB"),
                    data.get("minimumAreaPx", 8),
                )
            except VisionError as error:
                status = 503 if "OpenCV" in str(error) else 422
                raise SidecarError(status, str(error)) from error
            calibration = data.get("calibration")
            same_dimensions = bool(
                isinstance(calibration, dict)
                and calibration.get("imageWidth") == observation["imageSizePx"][0]
                and calibration.get("imageHeight") == observation["imageSizePx"][1]
            )
            observation["lensDistortionCorrected"] = False
            observation["calibrationId"] = None
            if same_dimensions:
                try:
                    import cv2
                    import numpy as np
                    camera_matrix = np.asarray(calibration["cameraMatrix"], dtype=np.float64)
                    distortion = np.asarray(
                        calibration["distortionCoefficients"], dtype=np.float64
                    )
                    for marker in observation["markers"]:
                        if marker["found"]:
                            point = np.asarray([[marker["centroidPx"]]], dtype=np.float64)
                            corrected = cv2.undistortPoints(
                                point, camera_matrix, distortion, P=camera_matrix
                            )[0, 0]
                            marker["centroidPx"] = corrected.tolist()
                    observation["lensDistortionCorrected"] = True
                    observation["calibrationId"] = calibration.get("id")
                except (ImportError, ValueError, TypeError, KeyError) as error:
                    raise SidecarError(422, f"Calibrated marker correction failed: {error}") from error
            if all(marker["found"] for marker in observation["markers"]):
                first = observation["markers"][0]["centroidPx"]
                second = observation["markers"][1]["centroidPx"]
                dx = second[0] - first[0]
                dy = second[1] - first[1]
                observation["markerAxis"] = {
                    "angleDegInImagePlane": math.degrees(math.atan2(-dy, dx)),
                    "separationPx": math.hypot(dx, dy),
                    "midpointPx": [(first[0] + second[0]) / 2, (first[1] + second[1]) / 2],
                }
            return self.send_json(200, {"observation": observation})

        if self.command == "POST" and path == "/report":
            data = read_json(self)
            try:
                pdf = build_research_pdf(
                    data.get("case") or {},
                    data.get("patient") or {},
                    data.get("plan"),
                    data.get("runs") or [],
                    data.get("observations") or [],
                )
            except RuntimeError as error:
                raise SidecarError(503, str(error)) from error
            return self.send_bytes(
                200, "application/pdf", pdf,
                headers={"Content-Disposition": 'attachment; filename="dentalnav-research-report.pdf"'},
            )

        raise SidecarError(404, "Sidecar route not found.")

    def do_GET(self):
        try:
            self.route()
        except SidecarError as error:
            self.send_json(error.status, {"error": error.message})
        except Exception:
            self.log_error("Unhandled sidecar error")
            self.send_json(500, {"error": "Internal sidecar error."})

    def do_POST(self):
        try:
            self.route()
        except SidecarError as error:
            self.send_json(error.status, {"error": error.message})
        except Exception:
            self.log_error("Unhandled sidecar error")
            self.send_json(500, {"error": "Internal sidecar error."})


def main():
    if not TOKEN:
        print("NAVIGATION_SIDECAR_TOKEN is required.", file=sys.stderr)
        sys.exit(1)
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    print(f"DentalNav imaging sidecar listening on http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
