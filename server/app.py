import hashlib
import hmac
import json
import math
import mimetypes
import os
import re
import secrets
import sqlite3
import sys
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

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
UPLOAD_DIR = DATA_DIR / "uploads"
RECONSTRUCTION_DIR = DATA_DIR / "reconstructions"
DATABASE_PATH = DATA_DIR / "navigation.sqlite3"
HOST = os.environ.get("NAVIGATION_HOST", "127.0.0.1")
PORT = int(os.environ.get("NAVIGATION_PORT", "8000"))
ALLOWED_ORIGINS = {
    origin.strip() for origin in os.environ.get(
        "NAVIGATION_ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",") if origin.strip()
}
MAX_JSON_BYTES = 16 * 1024 * 1024
MAX_CBCT_BYTES = 1024 * 1024 * 1024
MAX_VIDEO_BYTES = 1024 * 1024 * 1024
SESSION_SECONDS = 12 * 60 * 60
SPECIALIZATIONS = {
    "Implantologist", "Oral Surgeon", "Periodontist", "Endodontist", "General Dentist"
}
SURGERY_TYPES = {
    "Implant Placement", "Tooth Extraction", "Endodontic Surgery",
    "Bone Grafting", "Periodontal Surgery"
}
GENDERS = {"Male", "Female", "Other"}
CBCT_EXTENSIONS = {".dcm", ".dicom", ".zip", ".pdf", ".txt", ".nii", ".gz"}
VIDEO_EXTENSIONS = {".mp4", ".mov", ".webm", ".m4v", ".avi", ".mpeg", ".mpg"}

DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
RECONSTRUCTION_DIR.mkdir(parents=True, exist_ok=True)


def connect():
    db = sqlite3.connect(DATABASE_PATH, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("PRAGMA journal_mode = WAL")
    return db


@contextmanager
def database():
    db = connect()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def initialize_database():
    with database() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS doctors (
                id TEXT PRIMARY KEY,
                email TEXT NOT NULL COLLATE NOCASE UNIQUE,
                name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 120),
                specialization TEXT NOT NULL CHECK(specialization IN (
                    'Implantologist', 'Oral Surgeon', 'Periodontist',
                    'Endodontist', 'General Dentist'
                )),
                license_number TEXT NOT NULL UNIQUE CHECK(length(trim(license_number)) BETWEEN 3 AND 80),
                years_experience INTEGER NOT NULL CHECK(years_experience BETWEEN 0 AND 80),
                assigned_room TEXT NOT NULL CHECK(length(trim(assigned_room)) BETWEEN 1 AND 120),
                avatar_url TEXT NOT NULL DEFAULT '',
                password_salt BLOB NOT NULL,
                password_hash BLOB NOT NULL,
                active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS patients (
                id TEXT PRIMARY KEY,
                patient_code TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(trim(patient_code)) BETWEEN 2 AND 80),
                name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 120),
                age INTEGER NOT NULL CHECK(age BETWEEN 0 AND 120),
                gender TEXT NOT NULL CHECK(gender IN ('Male', 'Female', 'Other')),
                medical_history TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(medical_history)),
                allergies TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(allergies)),
                previous_procedures TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(previous_procedures)),
                cbct_report_text TEXT NOT NULL DEFAULT '',
                created_by TEXT NOT NULL REFERENCES doctors(id),
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS surgical_cases (
                id TEXT PRIMARY KEY,
                case_number TEXT NOT NULL COLLATE NOCASE UNIQUE,
                patient_id TEXT NOT NULL REFERENCES patients(id),
                doctor_id TEXT NOT NULL REFERENCES doctors(id),
                surgery_type TEXT NOT NULL CHECK(surgery_type IN (
                    'Implant Placement', 'Tooth Extraction', 'Endodontic Surgery',
                    'Bone Grafting', 'Periodontal Surgery'
                )),
                payload TEXT NOT NULL CHECK(json_valid(payload)),
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS media_uploads (
                id TEXT PRIMARY KEY,
                patient_id TEXT NOT NULL REFERENCES patients(id),
                case_id TEXT REFERENCES surgical_cases(id),
                uploaded_by TEXT NOT NULL REFERENCES doctors(id),
                kind TEXT NOT NULL CHECK(kind IN ('cbct', 'video')),
                original_name TEXT NOT NULL CHECK(length(original_name) BETWEEN 1 AND 255),
                stored_name TEXT NOT NULL UNIQUE,
                content_type TEXT NOT NULL,
                byte_length INTEGER NOT NULL CHECK(byte_length > 0),
                sha256 TEXT NOT NULL CHECK(length(sha256) = 64),
                processing_status TEXT NOT NULL CHECK(processing_status IN ('not_configured', 'uploaded')),
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_cases_patient ON surgical_cases(patient_id);
            CREATE INDEX IF NOT EXISTS idx_media_patient_kind ON media_uploads(patient_id, kind);
            CREATE INDEX IF NOT EXISTS idx_media_case_kind ON media_uploads(case_id, kind);
            CREATE TABLE IF NOT EXISTS auth_sessions (
                token_hash TEXT PRIMARY KEY,
                doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
                expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS clinic_settings (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                clinic_name TEXT NOT NULL CHECK(length(trim(clinic_name)) BETWEEN 2 AND 160),
                registration_number TEXT NOT NULL CHECK(length(trim(registration_number)) BETWEEN 1 AND 120),
                city TEXT NOT NULL CHECK(length(trim(city)) BETWEEN 1 AND 120),
                country TEXT NOT NULL CHECK(length(trim(country)) BETWEEN 1 AND 120),
                phone TEXT NOT NULL CHECK(length(trim(phone)) BETWEEN 1 AND 80),
                contact_email TEXT NOT NULL CHECK(length(trim(contact_email)) BETWEEN 3 AND 254),
                admin_name TEXT NOT NULL CHECK(length(trim(admin_name)) BETWEEN 2 AND 120),
                admin_email TEXT NOT NULL CHECK(length(trim(admin_email)) BETWEEN 3 AND 254),
                or_suites_count INTEGER NOT NULL CHECK(or_suites_count BETWEEN 1 AND 20),
                payload TEXT NOT NULL CHECK(json_valid(payload)),
                updated_by TEXT NOT NULL REFERENCES doctors(id),
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS patient_reconstructions (
                id TEXT PRIMARY KEY,
                patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
                source_sha256 TEXT NOT NULL CHECK(length(source_sha256) = 64),
                threshold REAL NOT NULL,
                artifact_name TEXT NOT NULL UNIQUE,
                metadata TEXT NOT NULL CHECK(json_valid(metadata)),
                created_by TEXT NOT NULL REFERENCES doctors(id),
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_reconstructions_patient
                ON patient_reconstructions(patient_id, created_at DESC);
            CREATE TABLE IF NOT EXISTS case_plans (
                case_id TEXT PRIMARY KEY REFERENCES surgical_cases(id) ON DELETE CASCADE,
                payload TEXT NOT NULL CHECK(json_valid(payload)),
                state TEXT NOT NULL CHECK(state IN ('draft', 'approved_for_phantom_testing')),
                created_by TEXT NOT NULL REFERENCES doctors(id),
                approved_by TEXT REFERENCES doctors(id),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS case_observations (
                case_id TEXT PRIMARY KEY REFERENCES surgical_cases(id) ON DELETE CASCADE,
                payload TEXT NOT NULL CHECK(json_valid(payload)),
                metrics TEXT NOT NULL CHECK(json_valid(metrics)),
                source TEXT NOT NULL CHECK(source = 'manually entered external phantom coordinates'),
                entered_by TEXT NOT NULL REFERENCES doctors(id),
                measured_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS case_observation_history (
                id TEXT PRIMARY KEY,
                case_id TEXT NOT NULL REFERENCES surgical_cases(id) ON DELETE CASCADE,
                run_id TEXT REFERENCES case_runs(id),
                plan_snapshot TEXT NOT NULL CHECK(json_valid(plan_snapshot)),
                payload TEXT NOT NULL CHECK(json_valid(payload)),
                metrics TEXT NOT NULL CHECK(json_valid(metrics)),
                source TEXT NOT NULL CHECK(source = 'manually entered external phantom coordinates'),
                entered_by TEXT NOT NULL REFERENCES doctors(id),
                measured_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_observations_case
                ON case_observation_history(case_id, measured_at);
            CREATE TABLE IF NOT EXISTS case_runs (
                id TEXT PRIMARY KEY,
                case_id TEXT NOT NULL REFERENCES surgical_cases(id) ON DELETE CASCADE,
                started_by TEXT NOT NULL REFERENCES doctors(id),
                started_at TEXT NOT NULL,
                ended_at TEXT
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_case_runs_one_open
                ON case_runs(case_id) WHERE ended_at IS NULL;
            CREATE TABLE IF NOT EXISTS camera_calibrations (
                id TEXT PRIMARY KEY,
                doctor_id TEXT NOT NULL REFERENCES doctors(id),
                payload TEXT NOT NULL CHECK(json_valid(payload)),
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_camera_calibrations_doctor
                ON camera_calibrations(doctor_id, created_at DESC);
        """)
        patient_columns = {row["name"] for row in db.execute("PRAGMA table_info(patients)")}
        if "cbct_report_text" not in patient_columns:
            db.execute("ALTER TABLE patients ADD COLUMN cbct_report_text TEXT NOT NULL DEFAULT ''")


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def normalize_email(value):
    return value.strip().lower() if isinstance(value, str) else ""


def password_digest(password, salt):
    return hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=32768, r=8, p=1,
        maxmem=64 * 1024 * 1024, dklen=64
    )


def public_doctor(row):
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "avatarUrl": row["avatar_url"],
        "specialization": row["specialization"],
        "yearsExperience": row["years_experience"],
        "licenseNumber": row["license_number"],
        "surgicalCasesCompleted": 0,
        "trackerCertified": False,
        "assignedRoom": row["assigned_room"],
    }


def public_patient(db, row):
    cbct = db.execute(
        "SELECT original_name, content_type, byte_length, sha256, processing_status, created_at "
        "FROM media_uploads WHERE patient_id=? AND kind='cbct' ORDER BY created_at DESC LIMIT 1",
        (row["id"],),
    ).fetchone()
    return {
        "id": row["id"],
        "patientCode": row["patient_code"],
        "name": row["name"],
        "age": row["age"],
        "gender": row["gender"],
        "medicalHistory": json.loads(row["medical_history"]),
        "allergies": json.loads(row["allergies"]),
        "previousProcedures": json.loads(row["previous_procedures"]),
        "cbctReportText": row["cbct_report_text"],
        "cbctScanDate": cbct["created_at"][:10] if cbct else "",
        "cbctScanResolution": "Not provided",
        "cbctScanStatus": "Pending Segmentation" if cbct else "Required",
        "riskCategory": "Not assessed",
        "cbctUpload": {
            "fileName": cbct["original_name"],
            "contentType": cbct["content_type"],
            "byteLength": cbct["byte_length"],
            "sha256": cbct["sha256"],
            "processingStatus": cbct["processing_status"],
        } if cbct else None,
    }


def public_case(row):
    try:
        return json.loads(row["payload"])
    except (ValueError, TypeError):
        return {}


class ApiError(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


class Handler(BaseHTTPRequestHandler):
    server_version = "DentalNavigationAPI/1.0"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def send_json(self, status, value):
        data = json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if status >= 400:
            self.send_header("Connection", "close")
            self.close_connection = True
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

    def read_json(self):
        length = self.content_length()
        if length > MAX_JSON_BYTES:
            raise ApiError(413, "Request body is too large.")
        try:
            payload = json.loads(self.rfile.read(length) or b"{}")
        except (json.JSONDecodeError, UnicodeDecodeError):
            raise ApiError(400, "Request body must be valid JSON.")
        if not isinstance(payload, dict):
            raise ApiError(400, "Request body must be a JSON object.")
        return payload

    def content_length(self):
        value = self.headers.get("Content-Length", "")
        try:
            length = int(value)
        except ValueError:
            raise ApiError(411, "Content-Length is required.")
        if length < 0:
            raise ApiError(400, "Invalid Content-Length.")
        return length

    def require_string(self, data, key, label, maximum=255, minimum=1):
        value = data.get(key)
        if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
            raise ApiError(400, f"{label} must contain {minimum} to {maximum} characters.")
        return value.strip()

    def doctor_registration(self, data, first=False):
        name = self.require_string(data, "name", "Doctor name", 120, 2)
        email = normalize_email(data.get("email"))
        if len(email) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            raise ApiError(400, "Enter a valid email address.")
        license_number = self.require_string(data, "licenseNumber", "License number", 80, 3)
        specialization = data.get("specialization")
        if specialization not in SPECIALIZATIONS:
            raise ApiError(400, "Choose a valid specialization.")
        assigned_room = self.require_string(data, "assignedRoom", "Assigned room", 120)
        try:
            years = int(data.get("yearsExperience"))
        except (ValueError, TypeError):
            raise ApiError(400, "Years of experience must be a whole number.")
        if years < 0 or years > 80:
            raise ApiError(400, "Years of experience must be between 0 and 80.")
        password = data.get("password")
        if not isinstance(password, str) or len(password) < 12 or len(password) > 256:
            raise ApiError(400, "Password must be between 12 and 256 characters.")
        avatar_url = data.get("avatarUrl", "")
        if not isinstance(avatar_url, str) or len(avatar_url) > 2048:
            raise ApiError(400, "Avatar URL is invalid.")
        return {
            "id": "doc-" + uuid.uuid4().hex,
            "name": name,
            "email": email,
            "license_number": license_number,
            "specialization": specialization,
            "years_experience": years,
            "assigned_room": assigned_room,
            "avatar_url": avatar_url,
            "password": password,
        }

    def current_doctor(self, db):
        header = self.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            raise ApiError(401, "Sign in is required.")
        token = header[7:].strip()
        if not token or len(token) > 256:
            raise ApiError(401, "Session is invalid or expired.")
        digest = hashlib.sha256(token.encode("ascii", "ignore")).hexdigest()
        row = db.execute(
            "SELECT d.* FROM auth_sessions s JOIN doctors d ON d.id=s.doctor_id "
            "WHERE s.token_hash=? AND s.expires_at>? AND d.active=1",
            (digest, int(time.time())),
        ).fetchone()
        if not row:
            raise ApiError(401, "Session is invalid or expired.")
        return row

    def setup_status(self, db):
        count = db.execute("SELECT count(*) FROM doctors").fetchone()[0]
        self.send_json(200, {"setupRequired": count == 0})

    def create_doctor(self, db, data):
        doctor = self.doctor_registration(data)
        salt = secrets.token_bytes(16)
        digest = password_digest(doctor["password"], salt)
        db.execute(
            "INSERT INTO doctors (id,email,name,specialization,license_number,years_experience,"
            "assigned_room,avatar_url,password_salt,password_hash,created_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (doctor["id"], doctor["email"], doctor["name"], doctor["specialization"],
             doctor["license_number"], doctor["years_experience"], doctor["assigned_room"],
             doctor["avatar_url"], salt, digest, now_iso()),
        )
        return db.execute("SELECT * FROM doctors WHERE id=?", (doctor["id"],)).fetchone()

    def create_session(self, db, doctor):
        token = secrets.token_urlsafe(48)
        db.execute(
            "INSERT INTO auth_sessions (token_hash,doctor_id,expires_at) VALUES (?,?,?)",
            (hashlib.sha256(token.encode("ascii")).hexdigest(), doctor["id"],
             int(time.time()) + SESSION_SECONDS),
        )
        return {"token": token, "doctor": public_doctor(doctor)}

    def do_GET(self):
        try:
            self.route("GET")
        except ApiError as error:
            self.send_json(error.status, {"error": error.message})
        except sqlite3.IntegrityError:
            self.send_json(409, {"error": "A database constraint rejected this record."})
        except Exception:
            self.log_error("Unhandled API error")
            self.send_json(500, {"error": "Internal server error."})

    def do_POST(self):
        try:
            self.route("POST")
        except ApiError as error:
            self.send_json(error.status, {"error": error.message})
        except sqlite3.IntegrityError as error:
            message = str(error).lower()
            if "unique" in message:
                self.send_json(409, {"error": "Email, license number, patient code, or case number already exists."})
            else:
                self.send_json(400, {"error": "A database validation constraint rejected this record."})
        except Exception:
            self.log_error("Unhandled API error")
            self.send_json(500, {"error": "Internal server error."})

    def do_DELETE(self):
        try:
            self.route("DELETE")
        except ApiError as error:
            self.send_json(error.status, {"error": error.message})
        except Exception:
            self.log_error("Unhandled API error")
            self.send_json(500, {"error": "Internal server error."})

    def route(self, method):
        origin = self.headers.get("Origin")
        if origin and origin not in ALLOWED_ORIGINS:
            raise ApiError(403, "Request origin is not allowed.")
        path = unquote(urlparse(self.path).path)
        with database() as db:
            if method == "GET" and path == "/api/status":
                return self.setup_status(db)

            if method == "POST" and path == "/api/auth/setup":
                data = self.read_json()
                db.execute("BEGIN IMMEDIATE")
                count = db.execute("SELECT count(*) FROM doctors").fetchone()[0]
                if count:
                    raise ApiError(409, "Initial setup is already complete.")
                doctor = self.create_doctor(db, data)
                session = self.create_session(db, doctor)
                db.commit()
                return self.send_json(201, session)

            if method == "POST" and path == "/api/auth/login":
                data = self.read_json()
                email = normalize_email(data.get("email"))
                password = data.get("password")
                if not email or not isinstance(password, str) or len(password) > 256:
                    raise ApiError(400, "Email and password are required.")
                doctor = db.execute(
                    "SELECT * FROM doctors WHERE email=? AND active=1", (email,)
                ).fetchone()
                if not doctor:
                    raise ApiError(401, "Email or password is incorrect.")
                calculated = password_digest(password, doctor["password_salt"])
                if not hmac.compare_digest(calculated, doctor["password_hash"]):
                    raise ApiError(401, "Email or password is incorrect.")
                with db:
                    session = self.create_session(db, doctor)
                return self.send_json(200, session)

            if method == "POST" and path == "/api/auth/logout":
                header = self.headers.get("Authorization", "")
                token = header[7:].strip() if header.startswith("Bearer ") else ""
                if token:
                    with db:
                        db.execute("DELETE FROM auth_sessions WHERE token_hash=?",
                                   (hashlib.sha256(token.encode("ascii", "ignore")).hexdigest(),))
                return self.send_json(200, {"ok": True})

            doctor = self.current_doctor(db)

            if method == "GET" and path == "/api/auth/me":
                return self.send_json(200, {"doctor": public_doctor(doctor)})

            if method == "GET" and path == "/api/navigation/capabilities":
                not_configured = {
                    "status": "not_configured",
                    "clinicalOutputsAvailable": False,
                }
                return self.send_json(200, {
                    "clinicalNavigationAvailable": False,
                    "capabilities": {
                        "cbctSegmentation": {
                            **not_configured,
                            "limitation": "No CBCT segmentation provider is configured.",
                        },
                        "videoInstrumentTracking": {
                            **not_configured,
                            "limitation": "No instrument-tracking provider is configured.",
                        },
                        "calibratedImageRegistration": {
                            **not_configured,
                            "limitation": "No calibrated registration or tracking hardware is configured.",
                        },
                    },
                })

            if method == "GET" and path == "/api/clinic":
                row = db.execute("SELECT payload FROM clinic_settings WHERE id=1").fetchone()
                return self.send_json(200, {"clinic": json.loads(row["payload"]) if row else None})

            if method == "POST" and path == "/api/clinic":
                clinic = self.clinic_payload(self.read_json())
                with db:
                    db.execute(
                        "INSERT INTO clinic_settings (id,clinic_name,registration_number,city,country,phone,"
                        "contact_email,admin_name,admin_email,or_suites_count,payload,updated_by,updated_at) "
                        "VALUES (1,?,?,?,?,?,?,?,?,?,?,?,?) "
                        "ON CONFLICT(id) DO UPDATE SET clinic_name=excluded.clinic_name,"
                        "registration_number=excluded.registration_number,city=excluded.city,country=excluded.country,"
                        "phone=excluded.phone,contact_email=excluded.contact_email,admin_name=excluded.admin_name,"
                        "admin_email=excluded.admin_email,or_suites_count=excluded.or_suites_count,"
                        "payload=excluded.payload,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
                        (clinic["clinicName"], clinic["registrationNumber"], clinic["location"]["city"],
                         clinic["location"]["country"], clinic["contact"]["phone"], clinic["contact"]["email"],
                         clinic["adminAccount"]["adminName"], clinic["adminAccount"]["workEmail"],
                         clinic["location"]["orSuitesCount"], json.dumps(clinic, separators=(",", ":")),
                         doctor["id"], now_iso()),
                    )
                return self.send_json(200, {"clinic": clinic})

            if method == "GET" and path == "/api/cameras/calibration":
                row = db.execute(
                    "SELECT id,payload,created_at FROM camera_calibrations "
                    "WHERE doctor_id=? ORDER BY created_at DESC LIMIT 1",
                    (doctor["id"],),
                ).fetchone()
                return self.send_json(200, {
                    "calibration": {
                        **json.loads(row["payload"]),
                        "id": row["id"],
                        "createdAt": row["created_at"],
                    } if row else None
                })

            if method == "POST" and path == "/api/cameras/calibration":
                data = self.read_json()
                try:
                    calibration = calibrate_intrinsics(
                        data.get("frames"),
                        data.get("checkerboardColumns"),
                        data.get("checkerboardRows"),
                        data.get("squareSizeMm"),
                    )
                except VisionError as error:
                    status = 503 if "OpenCV" in str(error) else 422
                    raise ApiError(status, str(error)) from error
                calibration_id = "cal-" + uuid.uuid4().hex
                created_at = now_iso()
                with db:
                    db.execute(
                        "INSERT INTO camera_calibrations (id,doctor_id,payload,created_at) VALUES (?,?,?,?)",
                        (calibration_id, doctor["id"],
                         json.dumps(calibration, separators=(",", ":")), created_at),
                    )
                return self.send_json(201, {
                    "calibration": {**calibration, "id": calibration_id, "createdAt": created_at},
                    "clinicalOutputsAvailable": False,
                })

            if method == "POST" and path == "/api/cameras/marker-observations":
                data = self.read_json()
                calibration_row = db.execute(
                    "SELECT id,payload FROM camera_calibrations WHERE doctor_id=? "
                    "ORDER BY created_at DESC LIMIT 1",
                    (doctor["id"],),
                ).fetchone()
                try:
                    observation = detect_color_markers(
                        data.get("frame"),
                        data.get("markerA"),
                        data.get("markerB"),
                        data.get("minimumAreaPx", 8),
                    )
                except VisionError as error:
                    status = 503 if "OpenCV" in str(error) else 422
                    raise ApiError(status, str(error)) from error
                calibration = json.loads(calibration_row["payload"]) if calibration_row else None
                same_dimensions = bool(
                    calibration
                    and calibration["imageWidth"] == observation["imageSizePx"][0]
                    and calibration["imageHeight"] == observation["imageSizePx"][1]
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
                        observation["calibrationId"] = calibration_row["id"]
                    except (ImportError, ValueError, TypeError) as error:
                        raise ApiError(422, f"Calibrated marker correction failed: {error}") from error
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

            if method == "GET" and path == "/api/doctors":
                rows = db.execute("SELECT * FROM doctors WHERE active=1 ORDER BY name").fetchall()
                return self.send_json(200, {"doctors": [public_doctor(row) for row in rows]})

            if method == "POST" and path == "/api/doctors":
                with db:
                    created = self.create_doctor(db, self.read_json())
                return self.send_json(201, {"doctor": public_doctor(created)})

            if method == "GET" and path == "/api/patients":
                rows = db.execute("SELECT * FROM patients ORDER BY created_at DESC").fetchall()
                return self.send_json(200, {"patients": [public_patient(db, row) for row in rows]})

            if method == "POST" and path == "/api/patients":
                data = self.read_json()
                patient = self.patient_payload(data)
                with db:
                    db.execute(
                        "INSERT INTO patients (id,patient_code,name,age,gender,medical_history,"
                        "allergies,previous_procedures,cbct_report_text,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                        (patient["id"], patient["patientCode"], patient["name"], patient["age"],
                         patient["gender"], json.dumps(patient["medicalHistory"]),
                         json.dumps(patient["allergies"]), json.dumps(patient["previousProcedures"]),
                         patient["cbctReportText"],
                         doctor["id"], now_iso()),
                    )
                row = db.execute("SELECT * FROM patients WHERE id=?", (patient["id"],)).fetchone()
                return self.send_json(201, {"patient": public_patient(db, row)})

            if method == "GET" and path == "/api/cases":
                rows = db.execute("SELECT payload FROM surgical_cases ORDER BY created_at DESC").fetchall()
                return self.send_json(200, {"cases": [public_case(row) for row in rows]})

            if method == "POST" and path == "/api/cases":
                data = self.read_json()
                case = self.case_payload(db, data, doctor["id"])
                with db:
                    db.execute(
                        "INSERT INTO surgical_cases (id,case_number,patient_id,doctor_id,surgery_type,payload,created_at) "
                        "VALUES (?,?,?,?,?,?,?)",
                        (case["id"], case["caseNumber"], case["patientId"], case["doctorId"],
                         case["surgeryType"], json.dumps(case, separators=(",", ":")), now_iso()),
                    )
                return self.send_json(201, {"case": case})

            case_plan_match = re.fullmatch(r"/api/cases/([^/]+)/plan", path)
            case_plan_approve_match = re.fullmatch(r"/api/cases/([^/]+)/plan/approve", path)
            case_observation_match = re.fullmatch(r"/api/cases/([^/]+)/observation", path)
            case_runs_match = re.fullmatch(r"/api/cases/([^/]+)/runs", path)
            case_run_stop_match = re.fullmatch(r"/api/cases/([^/]+)/runs/([^/]+)/stop", path)
            case_report_match = re.fullmatch(r"/api/cases/([^/]+)/research-report\.pdf", path)
            if (case_plan_match or case_plan_approve_match or case_observation_match
                    or case_runs_match or case_run_stop_match or case_report_match):
                case_id = (
                    case_plan_match or case_plan_approve_match or case_observation_match
                    or case_runs_match or case_run_stop_match or case_report_match
                ).group(1)
                case = db.execute(
                    "SELECT doctor_id FROM surgical_cases WHERE id=?", (case_id,)
                ).fetchone()
                if not case:
                    raise ApiError(404, "Surgical case not found.")
                if case["doctor_id"] != doctor["id"]:
                    raise ApiError(403, "Only the case owner can manage this experimental plan.")
                if case_report_match and method == "GET":
                    case_row = db.execute(
                        "SELECT payload FROM surgical_cases WHERE id=?", (case_id,)
                    ).fetchone()
                    patient_row = db.execute(
                        "SELECT p.patient_code FROM patients p JOIN surgical_cases c ON c.patient_id=p.id "
                        "WHERE c.id=?",
                        (case_id,),
                    ).fetchone()
                    plan_row = db.execute(
                        "SELECT payload,state,created_at,updated_at FROM case_plans WHERE case_id=?",
                        (case_id,),
                    ).fetchone()
                    run_rows = db.execute(
                        "SELECT id,started_at,ended_at FROM case_runs WHERE case_id=? ORDER BY started_at",
                        (case_id,),
                    ).fetchall()
                    observation_rows = db.execute(
                        "SELECT payload,metrics,source,measured_at FROM case_observation_history "
                        "WHERE case_id=? ORDER BY measured_at",
                        (case_id,),
                    ).fetchall()
                    plan = None
                    if plan_row:
                        plan = {
                            **json.loads(plan_row["payload"]),
                            "state": plan_row["state"],
                            "createdAt": plan_row["created_at"],
                            "updatedAt": plan_row["updated_at"],
                        }
                    try:
                        pdf = build_research_pdf(
                            json.loads(case_row["payload"]),
                            dict(patient_row),
                            plan,
                            [dict(row) for row in run_rows],
                            [dict(row) for row in observation_rows],
                        )
                    except RuntimeError as error:
                        raise ApiError(503, str(error)) from error
                    return self.send_bytes(
                        200,
                        "application/pdf",
                        pdf,
                        headers={"Content-Disposition": 'attachment; filename="dentalnav-research-report.pdf"'},
                    )

                if case_runs_match:
                    if method == "GET":
                        runs = db.execute(
                            "SELECT id,started_at,ended_at FROM case_runs WHERE case_id=? ORDER BY started_at DESC",
                            (case_id,),
                        ).fetchall()
                        return self.send_json(200, {
                            "runs": [{
                                "id": row["id"],
                                "startedAt": row["started_at"],
                                "endedAt": row["ended_at"],
                                "status": "open" if row["ended_at"] is None else "ended",
                            } for row in runs]
                        })
                    if method == "POST":
                        plan_row = db.execute(
                            "SELECT state FROM case_plans WHERE case_id=?", (case_id,)
                        ).fetchone()
                        if not plan_row or plan_row["state"] != "approved_for_phantom_testing":
                            raise ApiError(409, "Mark an experimental plan approved for phantom testing before starting a run.")
                        active_run = db.execute(
                            "SELECT id FROM case_runs WHERE case_id=? AND ended_at IS NULL",
                            (case_id,),
                        ).fetchone()
                        if active_run:
                            raise ApiError(409, "A phantom-test session is already open for this case.")
                        run_id = "run-" + uuid.uuid4().hex
                        started_at = now_iso()
                        with db:
                            db.execute(
                                "INSERT INTO case_runs (id,case_id,started_by,started_at) VALUES (?,?,?,?)",
                                (run_id, case_id, doctor["id"], started_at),
                            )
                        return self.send_json(201, {
                            "run": {"id": run_id, "startedAt": started_at, "endedAt": None, "status": "open"}
                        })

                if case_run_stop_match and method == "POST":
                    run_id = case_run_stop_match.group(2)
                    ended_at = now_iso()
                    with db:
                        updated = db.execute(
                            "UPDATE case_runs SET ended_at=? "
                            "WHERE id=? AND case_id=? AND ended_at IS NULL",
                            (ended_at, run_id, case_id),
                        ).rowcount
                    if not updated:
                        raise ApiError(404, "Open phantom-test session was not found.")
                    return self.send_json(200, {
                        "run": {"id": run_id, "endedAt": ended_at, "status": "ended"}
                    })

                if case_observation_match:
                    plan_row = db.execute(
                        "SELECT payload,state FROM case_plans WHERE case_id=?", (case_id,)
                    ).fetchone()
                    if not plan_row:
                        raise ApiError(409, "Save an experimental plan before comparing phantom coordinates.")
                    if method == "GET":
                        observation = db.execute(
                            "SELECT payload,metrics,source,measured_at FROM case_observations WHERE case_id=?",
                            (case_id,),
                        ).fetchone()
                        return self.send_json(200, {
                            "observation": {
                                "coordinates": json.loads(observation["payload"]),
                                "metrics": json.loads(observation["metrics"]),
                                "source": observation["source"],
                                "measuredAt": observation["measured_at"],
                            } if observation else None
                        })
                    if method == "POST":
                        coordinates, metrics = self.observation_payload(
                            self.read_json(), json.loads(plan_row["payload"])
                        )
                        measured_at = now_iso()
                        run = db.execute(
                            "SELECT id FROM case_runs WHERE case_id=? AND ended_at IS NULL",
                            (case_id,),
                        ).fetchone()
                        source = "manually entered external phantom coordinates"
                        with db:
                            db.execute(
                                "INSERT INTO case_observations "
                                "(case_id,payload,metrics,source,entered_by,measured_at) "
                                "VALUES (?,?,?,'manually entered external phantom coordinates',?,?) "
                                "ON CONFLICT(case_id) DO UPDATE SET payload=excluded.payload,"
                                "metrics=excluded.metrics,source=excluded.source,entered_by=excluded.entered_by,"
                                "measured_at=excluded.measured_at",
                                (case_id, json.dumps(coordinates, separators=(",", ":")),
                                 json.dumps(metrics, separators=(",", ":")), doctor["id"], measured_at),
                            )
                            db.execute(
                                "INSERT INTO case_observation_history "
                                "(id,case_id,run_id,plan_snapshot,payload,metrics,source,entered_by,measured_at) "
                                "VALUES (?,?,?,?,?,?,?,?,?)",
                                ("obs-" + uuid.uuid4().hex, case_id, run["id"] if run else None,
                                 json.dumps(json.loads(plan_row["payload"]), separators=(",", ":")),
                                 json.dumps(coordinates, separators=(",", ":")),
                                 json.dumps(metrics, separators=(",", ":")), source, doctor["id"], measured_at),
                            )
                        return self.send_json(200, {
                            "observation": {
                                "coordinates": coordinates,
                                "metrics": metrics,
                                "source": source,
                                "measuredAt": measured_at,
                            }
                        })
                if method == "GET" and case_plan_match:
                    row = db.execute(
                        "SELECT payload,state,created_at,updated_at FROM case_plans WHERE case_id=?",
                        (case_id,),
                    ).fetchone()
                    return self.send_json(200, {
                        "plan": {
                            **json.loads(row["payload"]),
                            "state": row["state"],
                            "createdAt": row["created_at"],
                            "updatedAt": row["updated_at"],
                        } if row else None
                    })
                if method == "POST" and case_plan_match:
                    plan = self.plan_payload(self.read_json())
                    plan["revisionId"] = "plan-" + uuid.uuid4().hex
                    timestamp = now_iso()
                    with db:
                        db.execute(
                            "INSERT INTO case_plans "
                            "(case_id,payload,state,created_by,approved_by,created_at,updated_at) "
                            "VALUES (?,?,'draft',?,NULL,?,?) "
                            "ON CONFLICT(case_id) DO UPDATE SET payload=excluded.payload,state='draft',"
                            "approved_by=NULL,updated_at=excluded.updated_at",
                            (case_id, json.dumps(plan, separators=(",", ":")), doctor["id"],
                             timestamp, timestamp),
                        )
                        db.execute("DELETE FROM case_observations WHERE case_id=?", (case_id,))
                    return self.send_json(200, {
                        "plan": {
                            **plan,
                            "state": "draft",
                            "createdAt": timestamp,
                            "updatedAt": timestamp,
                        }
                    })
                if method == "POST" and case_plan_approve_match:
                    with db:
                        updated = db.execute(
                            "UPDATE case_plans SET state='approved_for_phantom_testing',"
                            "approved_by=?,updated_at=? WHERE case_id=?",
                            (doctor["id"], now_iso(), case_id),
                        ).rowcount
                    if not updated:
                        raise ApiError(404, "Save an experimental plan before marking it approved for phantom testing.")
                    row = db.execute(
                        "SELECT payload,state,created_at,updated_at FROM case_plans WHERE case_id=?",
                        (case_id,),
                    ).fetchone()
                    return self.send_json(200, {
                        "plan": {
                            **json.loads(row["payload"]),
                            "state": row["state"],
                            "createdAt": row["created_at"],
                            "updatedAt": row["updated_at"],
                        }
                    })

            series_match = re.fullmatch(r"/api/patients/([^/]+)/cbct/series", path)
            slice_match = re.fullmatch(r"/api/patients/([^/]+)/cbct/slices/(\d+)", path)
            if method == "GET" and (series_match or slice_match):
                patient_id = (series_match or slice_match).group(1)
                if not db.execute("SELECT 1 FROM patients WHERE id=?", (patient_id,)).fetchone():
                    raise ApiError(404, "Patient not found.")
                upload = db.execute(
                    "SELECT stored_name FROM media_uploads WHERE patient_id=? AND kind='cbct' "
                    "ORDER BY created_at DESC LIMIT 1",
                    (patient_id,),
                ).fetchone()
                if not upload:
                    raise ApiError(404, "No CBCT upload is attached to this patient.")
                source_path = UPLOAD_DIR / upload["stored_name"]
                try:
                    if series_match:
                        series = inspect_series(source_path)
                        return self.send_json(200, {
                            "viewerStatus": "research_slice_viewer",
                            "clinicalOutputsAvailable": False,
                            "series": {key: value for key, value in series.items() if not key.startswith("_")},
                        })
                    index = int(slice_match.group(2))
                    image, series = render_slice(source_path, index)
                except ImagingError as error:
                    message = str(error)
                    status = 503 if "dependencies are missing" in message else 422
                    raise ApiError(status, message) from error
                return self.send_bytes(200, "image/png", image)

            volume_metadata_match = re.fullmatch(r"/api/patients/([^/]+)/cbct/volume", path)
            volume_slice_match = re.fullmatch(
                r"/api/patients/([^/]+)/cbct/volume/(axial|coronal|sagittal)/(\d+)", path
            )
            reconstruction_match = re.fullmatch(
                r"/api/patients/([^/]+)/cbct/reconstruction", path
            )
            reconstruction_mesh_match = re.fullmatch(
                r"/api/patients/([^/]+)/cbct/reconstruction/mesh", path
            )
            if method == "GET" and (
                volume_metadata_match or volume_slice_match or reconstruction_match
                or reconstruction_mesh_match
            ):
                patient_id = (
                    volume_metadata_match or volume_slice_match or reconstruction_match
                    or reconstruction_mesh_match
                ).group(1)
                if not db.execute("SELECT 1 FROM patients WHERE id=?", (patient_id,)).fetchone():
                    raise ApiError(404, "Patient not found.")
                upload = db.execute(
                    "SELECT stored_name,sha256 FROM media_uploads WHERE patient_id=? AND kind='cbct' "
                    "ORDER BY created_at DESC LIMIT 1",
                    (patient_id,),
                ).fetchone()
                if not upload:
                    raise ApiError(404, "No CBCT upload is attached to this patient.")
                source_path = UPLOAD_DIR / upload["stored_name"]
                try:
                    if volume_metadata_match:
                        _, metadata = load_volume(source_path)
                        return self.send_json(200, {
                            "viewerStatus": "research_multiplanar_volume",
                            "clinicalOutputsAvailable": False,
                            "metadata": metadata,
                        })
                    if volume_slice_match:
                        plane = volume_slice_match.group(2)
                        index = int(volume_slice_match.group(3))
                        image, _ = render_volume_slice(source_path, plane, index)
                        return self.send_bytes(200, "image/png", image)
                    row = db.execute(
                        "SELECT * FROM patient_reconstructions WHERE patient_id=? AND source_sha256=? "
                        "ORDER BY created_at DESC LIMIT 1",
                        (patient_id, upload["sha256"]),
                    ).fetchone()
                    if not row:
                        return self.send_json(200, {"reconstruction": None})
                    if reconstruction_match:
                        return self.send_json(200, {
                            "reconstruction": {
                                "id": row["id"],
                                "threshold": row["threshold"],
                                "metadata": json.loads(row["metadata"]),
                                "createdAt": row["created_at"],
                                "meshUrl": f"/api/patients/{patient_id}/cbct/reconstruction/mesh",
                            }
                        })
                    artifact_path = DATA_DIR / "reconstructions" / row["artifact_name"]
                    if not artifact_path.is_file():
                        raise ApiError(410, "The saved surface artifact is missing; regenerate it.")
                    return self.send_bytes(
                        200, "application/vnd.ply", artifact_path.read_bytes(),
                        headers={"Content-Disposition": 'attachment; filename="research-surface.ply"'},
                    )
                except ImagingError as error:
                    raise ApiError(422, str(error)) from error

            if method == "POST" and reconstruction_match:
                patient_id = reconstruction_match.group(1)
                if not db.execute("SELECT 1 FROM patients WHERE id=?", (patient_id,)).fetchone():
                    raise ApiError(404, "Patient not found.")
                upload = db.execute(
                    "SELECT stored_name,sha256 FROM media_uploads WHERE patient_id=? AND kind='cbct' "
                    "ORDER BY created_at DESC LIMIT 1",
                    (patient_id,),
                ).fetchone()
                if not upload:
                    raise ApiError(404, "No CBCT upload is attached to this patient.")
                data = self.read_json()
                threshold = data.get("threshold")
                if (not isinstance(threshold, (int, float)) or isinstance(threshold, bool)
                        or not math.isfinite(threshold)):
                    raise ApiError(400, "Surface threshold must be a finite numeric pixel value.")
                try:
                    mesh, metadata = create_threshold_surface(
                        UPLOAD_DIR / upload["stored_name"], float(threshold)
                    )
                except ImagingError as error:
                    raise ApiError(422, str(error)) from error
                reconstruction_id = "recon-" + uuid.uuid4().hex
                artifact_name = reconstruction_id + ".ply"
                reconstruction_dir = DATA_DIR / "reconstructions"
                reconstruction_dir.mkdir(parents=True, exist_ok=True)
                temporary_path = reconstruction_dir / (artifact_name + ".part")
                artifact_path = reconstruction_dir / artifact_name
                try:
                    temporary_path.write_bytes(mesh)
                    temporary_path.replace(artifact_path)
                    with db:
                        db.execute(
                            "INSERT INTO patient_reconstructions "
                            "(id,patient_id,source_sha256,threshold,artifact_name,metadata,created_by,created_at) "
                            "VALUES (?,?,?,?,?,?,?,?)",
                            (reconstruction_id, patient_id, upload["sha256"], float(threshold),
                             artifact_name, json.dumps(metadata, separators=(",", ":")),
                             doctor["id"], now_iso()),
                        )
                except Exception:
                    temporary_path.unlink(missing_ok=True)
                    artifact_path.unlink(missing_ok=True)
                    raise
                return self.send_json(201, {
                    "reconstruction": {
                        "id": reconstruction_id,
                        "threshold": float(threshold),
                        "metadata": metadata,
                        "createdAt": now_iso(),
                        "meshUrl": f"/api/patients/{patient_id}/cbct/reconstruction/mesh",
                    }
                })

            upload_match = re.fullmatch(r"/api/(patients|cases)/([^/]+)/(cbct|video)", path)
            if method == "POST" and upload_match:
                collection, record_id, kind = upload_match.groups()
                if (collection, kind) not in {("patients", "cbct"), ("cases", "video")}:
                    raise ApiError(404, "Upload route not found.")
                patient_id = record_id
                case_id = None
                if collection == "cases":
                    case = db.execute("SELECT patient_id FROM surgical_cases WHERE id=?", (record_id,)).fetchone()
                    if not case:
                        raise ApiError(404, "Surgical case not found.")
                    patient_id = case["patient_id"]
                    case_id = record_id
                elif not db.execute("SELECT 1 FROM patients WHERE id=?", (patient_id,)).fetchone():
                    raise ApiError(404, "Patient not found.")
                return self.store_upload(db, doctor, patient_id, case_id, kind)

            if method == "GET" and path.startswith("/api/patients/") and path.endswith("/cbct"):
                patient_id = path[len("/api/patients/"):-len("/cbct")].strip("/")
                if not db.execute("SELECT 1 FROM patients WHERE id=?", (patient_id,)).fetchone():
                    raise ApiError(404, "Patient not found.")
                media = db.execute(
                    "SELECT original_name,content_type,byte_length,sha256,processing_status,created_at "
                    "FROM media_uploads WHERE patient_id=? AND kind='cbct' ORDER BY created_at DESC",
                    (patient_id,),
                ).fetchall()
                return self.send_json(200, {"uploads": [dict(row) for row in media]})

            if method == "DELETE" and path == "/api/auth/sessions":
                db.execute("DELETE FROM auth_sessions WHERE expires_at<=?", (int(time.time()),))
                return self.send_json(200, {"ok": True})

        raise ApiError(404, "API route not found.")

    def clinic_payload(self, data):
        location = data.get("location")
        contact = data.get("contact")
        admin = data.get("adminAccount")
        if not isinstance(location, dict) or not isinstance(contact, dict) or not isinstance(admin, dict):
            raise ApiError(400, "Clinic location, contact, and administrator details are required.")
        name = self.require_string(data, "clinicName", "Clinic name", 160, 2)
        registration = self.require_string(data, "registrationNumber", "Registration number", 120)
        address = self.require_string(location, "address", "Street address", 240)
        city = self.require_string(location, "city", "City", 120)
        state = self.require_string(location, "state", "State or province", 120)
        postal_code = self.require_string(location, "postalCode", "Postal code", 40)
        country = self.require_string(location, "country", "Country", 120)
        try:
            suite_count = int(location.get("orSuitesCount"))
        except (ValueError, TypeError):
            raise ApiError(400, "Surgical suite count must be a whole number.")
        if not 1 <= suite_count <= 20:
            raise ApiError(400, "Surgical suite count must be between 1 and 20.")
        phone = self.require_string(contact, "phone", "Clinic phone", 80)
        emergency_line = self.require_string(contact, "emergencyLine", "Emergency line", 80)
        email = normalize_email(contact.get("email"))
        admin_email = normalize_email(admin.get("workEmail"))
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            raise ApiError(400, "Enter a valid clinic email address.")
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", admin_email):
            raise ApiError(400, "Enter a valid administrator email address.")
        admin_name = self.require_string(admin, "adminName", "Administrator name", 120, 2)
        regulatory_body = data.get("regulatoryBody", "")
        website = contact.get("website", "")
        if not isinstance(regulatory_body, str) or len(regulatory_body) > 200:
            raise ApiError(400, "Regulatory body is invalid.")
        if not isinstance(website, str) or len(website) > 2048:
            raise ApiError(400, "Website address is invalid.")
        clearance = admin.get("securityClearance")
        allowed_clearances = {
            "Level 4 (Chief Administrator)", "Level 3 (Surgical Director)",
            "Level 2 (Biomedical Staff)",
        }
        if clearance not in allowed_clearances:
            raise ApiError(400, "Choose a valid profile label.")
        return {
            "clinicName": name,
            "registrationNumber": registration,
            "regulatoryBody": regulatory_body.strip(),
            "location": {
                "address": address, "city": city, "state": state,
                "postalCode": postal_code, "country": country, "orSuitesCount": suite_count,
            },
            "contact": {
                "phone": phone, "emergencyLine": emergency_line, "email": email,
                "website": website.strip(),
            },
            "adminAccount": {
                "adminName": admin_name, "workEmail": admin_email,
                "securityClearance": clearance, "role": "", "twoFactorEnabled": False,
            },
            "setupCompleted": True,
        }

    def plan_payload(self, data):
        def point(key, label):
            value = data.get(key)
            if not isinstance(value, list) or len(value) != 3:
                raise ApiError(400, f"{label} must contain three patient-coordinate values in millimetres.")
            if any(
                not isinstance(component, (int, float))
                or isinstance(component, bool)
                or not math.isfinite(component)
                or abs(component) > 10000
                for component in value
            ):
                raise ApiError(400, f"{label} must contain finite coordinates between -10000 and 10000 mm.")
            return [float(component) for component in value]

        entry = point("entryPointMm", "Entry point")
        target = point("targetPointMm", "Target point")
        delta = [target[index] - entry[index] for index in range(3)]
        length = math.sqrt(sum(component * component for component in delta))
        if length < 0.1 or length > 500:
            raise ApiError(400, "The entered plan axis length must be between 0.1 and 500 mm.")
        diameter_input = data.get("implantDiameterMm")
        tolerance_input = data.get("configuredToleranceMm")
        count_input = data.get("checkpointCount")
        if any(isinstance(value, bool) or not isinstance(value, (int, float))
               for value in (diameter_input, tolerance_input, count_input)):
            raise ApiError(400, "Diameter, experimental tolerance, and checkpoint count are required.")
        diameter = float(diameter_input)
        tolerance = float(tolerance_input)
        count = int(count_input)
        if count != count_input:
            raise ApiError(400, "Checkpoint count must be a whole number.")
        if not math.isfinite(diameter) or not 0.1 <= diameter <= 30:
            raise ApiError(400, "Entered implant diameter must be between 0.1 and 30 mm.")
        if not math.isfinite(tolerance) or not 0 <= tolerance <= 50:
            raise ApiError(400, "Experimental comparison tolerance must be between 0 and 50 mm.")
        if not 1 <= count <= 50:
            raise ApiError(400, "Checkpoint count must be between 1 and 50.")
        unit_axis = [component / length for component in delta]
        checkpoints = [
            {
                "index": number + 1,
                "fraction": (number + 1) / (count + 1),
                "pointMm": [
                    entry[axis] + delta[axis] * (number + 1) / (count + 1)
                    for axis in range(3)
                ],
            }
            for number in range(count)
        ]
        return {
            "coordinateFrame": "DICOM patient coordinates (LPS), millimetres",
            "entryPointMm": entry,
            "targetPointMm": target,
            "axisUnitVectorLps": unit_axis,
            "plannedLengthMm": length,
            "implantDiameterMm": diameter,
            "configuredToleranceMm": tolerance,
            "checkpointCount": count,
            "checkpoints": checkpoints,
            "provenance": "Manually entered phantom research plan; not anatomy-derived or clinically approved.",
        }

    def observation_payload(self, data, plan):
        def point(key, label):
            value = data.get(key)
            if not isinstance(value, list) or len(value) != 3:
                raise ApiError(400, f"{label} must contain three externally measured patient-coordinate values.")
            if any(
                not isinstance(component, (int, float))
                or isinstance(component, bool)
                or not math.isfinite(component)
                or abs(component) > 10000
                for component in value
            ):
                raise ApiError(400, f"{label} must contain finite coordinates between -10000 and 10000 mm.")
            return [float(component) for component in value]

        observed_entry = point("observedEntryPointMm", "Observed entry point")
        observed_tip = point("observedTipPointMm", "Observed tip point")
        observed_delta = [
            observed_tip[index] - observed_entry[index] for index in range(3)
        ]
        observed_length = math.sqrt(sum(value * value for value in observed_delta))
        if observed_length < 0.1 or observed_length > 500:
            raise ApiError(400, "Externally measured phantom axis length must be between 0.1 and 500 mm.")

        planned_axis = plan["axisUnitVectorLps"]
        observed_axis = [value / observed_length for value in observed_delta]
        dot = max(-1.0, min(1.0, sum(
            planned_axis[index] * observed_axis[index] for index in range(3)
        )))
        angular_deviation = math.degrees(math.acos(dot))
        entry_deviation = math.sqrt(sum(
            (observed_entry[index] - plan["entryPointMm"][index]) ** 2
            for index in range(3)
        ))
        planned_length = plan["plannedLengthMm"]
        tip_at_planned_length = [
            observed_entry[index] + observed_axis[index] * planned_length
            for index in range(3)
        ]
        terminal_lateral_deviation = math.sqrt(sum(
            (tip_at_planned_length[index] - plan["targetPointMm"][index]) ** 2
            for index in range(3)
        ))
        observed_depth_difference = observed_length - planned_length
        tip_from_plan_entry = [
            observed_tip[index] - plan["entryPointMm"][index] for index in range(3)
        ]
        projected_fraction = sum(
            tip_from_plan_entry[index] * planned_axis[index] for index in range(3)
        ) / planned_length
        checkpoints_projected_past = sum(
            projected_fraction >= checkpoint["fraction"]
            for checkpoint in plan["checkpoints"]
        )
        tolerance = plan["configuredToleranceMm"]
        deviation_status = (
            "within_user_configured_tolerance"
            if entry_deviation <= tolerance and terminal_lateral_deviation <= tolerance
            else "exceeds_user_configured_tolerance"
        )
        coordinates = {
            "observedEntryPointMm": observed_entry,
            "observedTipPointMm": observed_tip,
        }
        metrics = {
            "observedAxisLengthMm": observed_length,
            "entryPointDifferenceMm": entry_deviation,
            "angularDeviationDeg": angular_deviation,
            "terminalLateralDifferenceAtPlannedLengthMm": terminal_lateral_deviation,
            "observedLengthMinusPlannedLengthMm": observed_depth_difference,
            "projectedPathFraction": projected_fraction,
            "checkpointsProjectedPast": checkpoints_projected_past,
            "configuredToleranceMm": tolerance,
            "comparisonStatus": deviation_status,
            "measurementSource": "manually entered external phantom coordinates",
            "limitation": "Not camera-tracked, not independently verified, and not a clinical safety result.",
        }
        return coordinates, metrics

    def patient_payload(self, data):
        patient_id = data.get("id")
        if not isinstance(patient_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", patient_id):
            raise ApiError(400, "Patient ID is invalid.")
        patient_code = self.require_string(data, "patientCode", "Patient code", 80, 2)
        name = self.require_string(data, "name", "Patient name", 120, 2)
        try:
            age = int(data.get("age"))
        except (ValueError, TypeError):
            raise ApiError(400, "Patient age must be a whole number.")
        if not 0 <= age <= 120:
            raise ApiError(400, "Patient age must be between 0 and 120.")
        gender = data.get("gender")
        if gender not in GENDERS:
            raise ApiError(400, "Choose a valid gender.")
        return {
            "id": patient_id,
            "patientCode": patient_code,
            "name": name,
            "age": age,
            "gender": gender,
            "medicalHistory": self.string_list(data.get("medicalHistory", []), "Medical history"),
            "allergies": self.string_list(data.get("allergies", []), "Allergies"),
            "previousProcedures": self.string_list(data.get("previousProcedures", []), "Previous procedures"),
            "cbctReportText": self.require_string(data, "cbctReportText", "CBCT report text", 100000, 0)
            if data.get("cbctReportText") else "",
        }

    def string_list(self, value, label):
        if not isinstance(value, list) or len(value) > 100:
            raise ApiError(400, f"{label} must be a list of up to 100 entries.")
        result = []
        for item in value:
            if not isinstance(item, str) or not item.strip() or len(item.strip()) > 500:
                raise ApiError(400, f"Each {label.lower()} entry must contain 1 to 500 characters.")
            result.append(item.strip())
        return result

    def case_payload(self, db, data, doctor_id):
        case_id = data.get("id")
        if not isinstance(case_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", case_id):
            raise ApiError(400, "Case ID is invalid.")
        case_number = self.require_string(data, "caseNumber", "Case number", 80, 2)
        patient_id = data.get("patientId")
        if not isinstance(patient_id, str) or not db.execute(
            "SELECT 1 FROM patients WHERE id=?", (patient_id,)
        ).fetchone():
            raise ApiError(400, "Choose a patient registered in this database.")
        surgery_type = data.get("surgeryType")
        if surgery_type not in SURGERY_TYPES:
            raise ApiError(400, "Choose a valid surgery type.")
        if data.get("doctorId") != doctor_id:
            raise ApiError(403, "A doctor can only create a case under their own account.")
        teeth = data.get("targetTeeth")
        if not isinstance(teeth, list) or not teeth or len(teeth) > 32:
            raise ApiError(400, "At least one target tooth is required.")
        if any(
            not isinstance(tooth, int)
            or tooth // 10 not in {1, 2, 3, 4}
            or tooth % 10 not in {1, 2, 3, 4, 5, 6, 7, 8}
            for tooth in teeth
        ):
            raise ApiError(400, "Target teeth must be valid permanent-tooth FDI identifiers (11-48).")
        anatomy = data.get("anatomy", {})
        if not isinstance(anatomy, dict):
            raise ApiError(400, "Case anatomy inputs must be an object.")
        dimensions = anatomy.get("toothDimensions")
        if dimensions is not None:
            if not isinstance(dimensions, dict) or dimensions.get("source") != "Clinician-entered from CBCT report":
                raise ApiError(400, "Tooth dimensions must be explicitly identified as clinician-entered CBCT report inputs.")
            if dimensions.get("toothNumber") not in teeth:
                raise ApiError(400, "Tooth dimensions must refer to a target tooth in this case.")
            for key in ("mesiodistalWidthMm", "buccolingualWidthMm", "crownHeightMm", "rootLengthMm"):
                measurement = dimensions.get(key)
                if measurement is not None and (
                    not isinstance(measurement, (int, float))
                    or isinstance(measurement, bool)
                    or not 0.1 <= measurement <= 100
                ):
                    raise ApiError(400, f"{key} must be a positive report measurement in millimetres.")
        payload = dict(data)
        payload["caseNumber"] = case_number
        return payload

    def store_upload(self, db, doctor, patient_id, case_id, kind):
        length = self.content_length()
        maximum = MAX_CBCT_BYTES if kind == "cbct" else MAX_VIDEO_BYTES
        if length <= 0 or length > maximum:
            raise ApiError(413, f"{kind.upper()} upload must be between 1 byte and {maximum // (1024 * 1024)} MB.")
        original_name = self.headers.get("X-File-Name", "")
        original_name = Path(unquote(original_name)).name.strip()
        if not original_name or len(original_name) > 255 or any(ord(char) < 32 for char in original_name):
            raise ApiError(400, "A valid upload filename is required.")
        extension = "".join(Path(original_name.lower()).suffixes[-2:]) if original_name.lower().endswith(".nii.gz") else Path(original_name).suffix.lower()
        allowed = VIDEO_EXTENSIONS if kind == "video" else CBCT_EXTENSIONS
        if extension not in allowed:
            raise ApiError(415, f"Unsupported {kind.upper()} file extension.")
        content_type = self.headers.get("Content-Type", "application/octet-stream").split(";")[0].strip().lower()
        if kind == "video" and not content_type.startswith("video/") and content_type != "application/octet-stream":
            raise ApiError(415, "Video upload has an invalid content type.")

        upload_id = uuid.uuid4().hex
        stored_name = upload_id + extension
        temporary = UPLOAD_DIR / (stored_name + ".part")
        destination = UPLOAD_DIR / stored_name
        remaining = length
        sha = hashlib.sha256()
        try:
            with temporary.open("wb") as file:
                while remaining:
                    chunk = self.rfile.read(min(1024 * 1024, remaining))
                    if not chunk:
                        raise ApiError(400, "Upload ended before all bytes were received.")
                    file.write(chunk)
                    sha.update(chunk)
                    remaining -= len(chunk)
            temporary.replace(destination)
            with db:
                db.execute(
                    "INSERT INTO media_uploads (id,patient_id,case_id,uploaded_by,kind,original_name,"
                    "stored_name,content_type,byte_length,sha256,processing_status,created_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                    (upload_id, patient_id, case_id, doctor["id"], kind, original_name,
                     stored_name, content_type or mimetypes.guess_type(original_name)[0] or "application/octet-stream",
                     length, sha.hexdigest(), "not_configured" if kind == "cbct" else "uploaded", now_iso()),
                )
        except Exception:
            temporary.unlink(missing_ok=True)
            destination.unlink(missing_ok=True)
            raise
        return self.send_json(201, {
            "upload": {
                "id": upload_id,
                "fileName": original_name,
                "kind": kind,
                "byteLength": length,
                "sha256": sha.hexdigest(),
                "processingStatus": "not_configured" if kind == "cbct" else "uploaded",
            }
        })


def main():
    initialize_database()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    print(f"Dental navigation API listening on http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
