import base64
import binascii
import math

import numpy as np


MAX_FRAME_BYTES = 2 * 1024 * 1024
MAX_FRAME_DIMENSION = 4096


class VisionError(Exception):
    pass


def _opencv():
    try:
        import cv2
    except ImportError as error:
        raise VisionError(
            "Experimental camera processing requires OpenCV; install server/requirements-imaging.txt."
        ) from error
    return cv2


def decode_frame(encoded):
    if not isinstance(encoded, str) or not encoded or len(encoded) > MAX_FRAME_BYTES * 4 // 3 + 8:
        raise VisionError("Each camera frame must be a base64-encoded JPEG no larger than 2 MB.")
    try:
        content = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as error:
        raise VisionError("Camera frame data is not valid base64.") from error
    if not content or len(content) > MAX_FRAME_BYTES:
        raise VisionError("Each camera frame must be between 1 byte and 2 MB.")
    cv2 = _opencv()
    image = cv2.imdecode(np.frombuffer(content, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise VisionError("Camera frame is not a decodable JPEG image.")
    height, width = image.shape[:2]
    if not 64 <= width <= MAX_FRAME_DIMENSION or not 64 <= height <= MAX_FRAME_DIMENSION:
        raise VisionError("Camera frame dimensions must be between 64 and 4096 pixels.")
    return image


def calibrate_intrinsics(frames, columns, rows, square_size_mm):
    cv2 = _opencv()
    if not isinstance(frames, list) or not 8 <= len(frames) <= 30:
        raise VisionError("Capture 8 to 30 checkerboard views for the experimental calibration.")
    if not isinstance(columns, int) or not 3 <= columns <= 20:
        raise VisionError("Checkerboard inner-corner columns must be between 3 and 20.")
    if not isinstance(rows, int) or not 3 <= rows <= 20:
        raise VisionError("Checkerboard inner-corner rows must be between 3 and 20.")
    if (not isinstance(square_size_mm, (int, float)) or isinstance(square_size_mm, bool)
            or not math.isfinite(square_size_mm) or not 0.1 <= square_size_mm <= 100):
        raise VisionError("Checkerboard square size must be a measured value between 0.1 and 100 mm.")

    template = np.zeros((columns * rows, 3), dtype=np.float32)
    template[:, :2] = np.mgrid[0:columns, 0:rows].T.reshape(-1, 2)
    template *= float(square_size_mm)
    object_points = []
    image_points = []
    image_size = None
    rejected_views = 0

    for frame_data in frames:
        image = decode_frame(frame_data)
        height, width = image.shape[:2]
        if image_size is None:
            image_size = (width, height)
        elif image_size != (width, height):
            raise VisionError("All calibration frames must use the same camera resolution.")
        grayscale = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        found, corners = cv2.findChessboardCornersSB(
            grayscale,
            (columns, rows),
            flags=cv2.CALIB_CB_NORMALIZE_IMAGE,
        )
        if found and corners is not None and len(corners) == columns * rows:
            object_points.append(template.copy())
            image_points.append(corners.astype(np.float32))
        else:
            rejected_views += 1

    if len(image_points) < 8:
        raise VisionError(
            f"Only {len(image_points)} checkerboard views were detected; at least 8 valid views are required."
        )
    try:
        rms, camera_matrix, distortion, rotations, translations = cv2.calibrateCamera(
            object_points, image_points, image_size, None, None
        )
    except cv2.error as error:
        raise VisionError(f"OpenCV could not solve this calibration set: {error}") from error
    values = np.concatenate((camera_matrix.ravel(), distortion.ravel(), np.asarray([rms])))
    if not np.all(np.isfinite(values)) or rms < 0:
        raise VisionError("OpenCV returned non-finite calibration parameters.")
    return {
        "imageWidth": image_size[0],
        "imageHeight": image_size[1],
        "checkerboardInnerCorners": [columns, rows],
        "checkerboardSquareSizeMm": float(square_size_mm),
        "cameraMatrix": camera_matrix.tolist(),
        "distortionCoefficients": distortion.ravel().tolist(),
        "rmsReprojectionErrorPx": float(rms),
        "validViewCount": len(image_points),
        "rejectedViewCount": rejected_views,
        "method": "OpenCV calibrateCamera with detected checkerboard corners",
        "limitations": "Experimental camera intrinsics only; this does not establish camera-to-phantom or CBCT registration.",
    }


def _hsv_range(value, name):
    if not isinstance(value, dict):
        raise VisionError(f"{name} marker HSV limits are required.")
    lower = value.get("lower")
    upper = value.get("upper")
    if (not isinstance(lower, list) or not isinstance(upper, list)
            or len(lower) != 3 or len(upper) != 3):
        raise VisionError(f"{name} marker HSV limits must each contain H, S, and V values.")
    for low, high, hue_max in zip(lower, upper, (179, 255, 255)):
        if (not isinstance(low, int) or isinstance(low, bool)
                or not isinstance(high, int) or isinstance(high, bool)
                or low < 0 or high > hue_max or low > high):
            raise VisionError(f"{name} marker HSV limits are outside OpenCV ranges.")
    return np.asarray(lower, dtype=np.uint8), np.asarray(upper, dtype=np.uint8)


def detect_color_markers(encoded, marker_a, marker_b, min_area_px=8):
    cv2 = _opencv()
    image = decode_frame(encoded)
    if not isinstance(min_area_px, int) or isinstance(min_area_px, bool) or not 1 <= min_area_px <= 100000:
        raise VisionError("Minimum marker area must be a whole number between 1 and 100000 pixels.")
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    kernel = np.ones((3, 3), np.uint8)
    detected = []
    for name, config in (("markerA", marker_a), ("markerB", marker_b)):
        lower, upper = _hsv_range(config, name)
        mask = cv2.inRange(hsv, lower, upper)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        candidates = [contour for contour in contours if cv2.contourArea(contour) >= min_area_px]
        if not candidates:
            detected.append({"name": name, "found": False})
            continue
        contour = max(candidates, key=cv2.contourArea)
        moments = cv2.moments(contour)
        if moments["m00"] == 0:
            detected.append({"name": name, "found": False})
            continue
        x, y, width, height = cv2.boundingRect(contour)
        detected.append({
            "name": name,
            "found": True,
            "centroidPx": [
                float(moments["m10"] / moments["m00"]),
                float(moments["m01"] / moments["m00"]),
            ],
            "boundingBoxPx": [int(x), int(y), int(width), int(height)],
            "contourAreaPx": float(cv2.contourArea(contour)),
            "candidateCount": len(candidates),
        })

    result = {
        "status": "both_markers_found" if all(item["found"] for item in detected) else "marker_missing",
        "imageSizePx": [int(image.shape[1]), int(image.shape[0])],
        "markers": detected,
        "measurementType": "Image-plane color-mask centroids; not a learned dental-instrument detector.",
        "clinicalOutputsAvailable": False,
        "depthMm": None,
        "registeredPatientPointMm": None,
        "limitation": "Colored reference markers must be visibly attached. Occlusion, lighting, reflections, marker identity, and monocular depth are not resolved.",
    }
    if all(item["found"] for item in detected):
        first = np.asarray(detected[0]["centroidPx"], dtype=np.float64)
        second = np.asarray(detected[1]["centroidPx"], dtype=np.float64)
        delta = second - first
        result["markerAxis"] = {
            "angleDegInImagePlane": float(math.degrees(math.atan2(-delta[1], delta[0]))),
            "separationPx": float(np.linalg.norm(delta)),
            "midpointPx": ((first + second) / 2).tolist(),
        }
    return result
