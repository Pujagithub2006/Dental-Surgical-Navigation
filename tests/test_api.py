import base64
import io
import json
import sqlite3
import tempfile
import threading
import unittest
import zipfile
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import numpy as np
import cv2
from PIL import Image
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import CTImageStorage, ExplicitVRLittleEndian, generate_uid

import server.app as app


class ApiIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp_dir = tempfile.TemporaryDirectory()
        data_dir = Path(cls.temp_dir.name)
        app.DATA_DIR = data_dir
        app.UPLOAD_DIR = data_dir / "uploads"
        app.DATABASE_PATH = data_dir / "test.sqlite3"
        app.UPLOAD_DIR.mkdir()
        app.initialize_database()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        cls.base_url = f"http://127.0.0.1:{cls.server.server_address[1]}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=3)
        cls.temp_dir.cleanup()

    def request(self, method, path, body=None, token=None, content_type="application/json", headers=None):
        request_headers = {"Content-Type": content_type}
        if token:
            request_headers["Authorization"] = "Bearer " + token
        if headers:
            request_headers.update(headers)
        data = body
        if content_type == "application/json" and body is not None:
            data = json.dumps(body).encode()
        request = Request(self.base_url + path, data=data, headers=request_headers, method=method)
        try:
            with urlopen(request, timeout=5) as response:
                return response.status, json.loads(response.read())
        except HTTPError as error:
            return error.code, json.loads(error.read())

    @staticmethod
    def dicom_slice(series_uid, instance_number):
        sop_uid = generate_uid()
        file_meta = FileMetaDataset()
        file_meta.MediaStorageSOPClassUID = CTImageStorage
        file_meta.MediaStorageSOPInstanceUID = sop_uid
        file_meta.TransferSyntaxUID = ExplicitVRLittleEndian
        file_meta.ImplementationClassUID = generate_uid()
        dataset = FileDataset(None, {}, file_meta=file_meta, preamble=b"\0" * 128)
        dataset.SOPClassUID = CTImageStorage
        dataset.SOPInstanceUID = sop_uid
        dataset.Modality = "CT"
        dataset.SeriesInstanceUID = series_uid
        dataset.InstanceNumber = instance_number
        dataset.Rows = 4
        dataset.Columns = 5
        dataset.SamplesPerPixel = 1
        dataset.PhotometricInterpretation = "MONOCHROME2"
        dataset.BitsAllocated = 16
        dataset.BitsStored = 16
        dataset.HighBit = 15
        dataset.PixelRepresentation = 0
        dataset.PixelSpacing = [0.2, 0.3]
        dataset.SliceThickness = 0.5
        dataset.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
        dataset.ImagePositionPatient = [0, 0, float(instance_number) * 0.5]
        dataset.PixelData = np.full((4, 5), instance_number * 100, dtype="<u2").tobytes()
        output = io.BytesIO()
        dataset.save_as(output, enforce_file_format=True)
        return output.getvalue()

    @staticmethod
    def checkerboard_jpeg(scale=1.0, x=40, y=35):
        columns, rows, square = 7, 6, 40
        board = np.full(((rows + 1) * square, (columns + 1) * square), 255, np.uint8)
        for row in range(rows + 1):
            for column in range(columns + 1):
                if (row + column) % 2 == 0:
                    cv2.rectangle(
                        board,
                        (column * square, row * square),
                        ((column + 1) * square - 1, (row + 1) * square - 1),
                        0,
                        -1,
                    )
        resized = cv2.resize(board, None, fx=scale, fy=scale)
        image = np.full((480, 640), 255, np.uint8)
        height, width = resized.shape
        image[y:min(y + height, 480), x:min(x + width, 640)] = resized[:480 - y, :640 - x]
        success, encoded = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 90])
        if not success:
            raise RuntimeError("Could not encode generated checkerboard test image.")
        return base64.b64encode(encoded.tobytes()).decode("ascii")

    def test_database_backed_auth_patient_case_and_upload_flow(self):
        status, response = self.request("GET", "/api/status")
        self.assertEqual(status, 200)
        self.assertTrue(response["setupRequired"])
        status, _ = self.request("GET", "/api/navigation/capabilities")
        self.assertEqual(status, 401)
        self.assertEqual(self.request("GET", "/api/clinic")[0], 401)

        credentials = {
            "name": "Test Dentist",
            "email": "dentist@example.test",
            "password": "a-test-password-that-is-long",
            "licenseNumber": "TEST-LICENSE-100",
            "specialization": "Endodontist",
            "yearsExperience": 5,
            "assignedRoom": "Test room",
        }
        status, setup = self.request("POST", "/api/auth/setup", credentials)
        self.assertEqual(status, 201)
        self.assertNotIn("password", setup["doctor"])
        token = setup["token"]

        status, _ = self.request("POST", "/api/auth/setup", credentials)
        self.assertEqual(status, 409)
        status, _ = self.request("POST", "/api/auth/login", {
            "email": credentials["email"], "password": "wrong-password"
        })
        self.assertEqual(status, 401)
        status, logged_in = self.request("POST", "/api/auth/login", {
            "email": credentials["email"], "password": credentials["password"]
        })
        self.assertEqual(status, 200)
        token = logged_in["token"]
        self.assertEqual(self.request("GET", "/api/auth/me", token=token)[0], 200)
        status, capabilities = self.request("GET", "/api/navigation/capabilities", token=token)
        self.assertEqual(status, 200)
        self.assertFalse(capabilities["clinicalNavigationAvailable"])
        for integration in capabilities["capabilities"].values():
            self.assertEqual(integration["status"], "not_configured")
            self.assertFalse(integration["clinicalOutputsAvailable"])
            self.assertIn("configured", integration["limitation"])

        self.assertIsNone(self.request("GET", "/api/cameras/calibration", token=token)[1]["calibration"])
        checkerboard_frames = [
            self.checkerboard_jpeg(
                scale=0.65 + index * 0.035,
                x=40 + (index % 5) * 30,
                y=35 + (index // 5) * 50,
            )
            for index in range(10)
        ]
        status, calibration = self.request(
            "POST",
            "/api/cameras/calibration",
            {
                "frames": checkerboard_frames,
                "checkerboardColumns": 7,
                "checkerboardRows": 6,
                "squareSizeMm": 10,
            },
            token,
        )
        self.assertEqual(status, 201)
        self.assertEqual(calibration["calibration"]["validViewCount"], 10)
        self.assertGreater(calibration["calibration"]["cameraMatrix"][0][0], 0)
        self.assertGreaterEqual(calibration["calibration"]["rmsReprojectionErrorPx"], 0)
        self.assertFalse(calibration["clinicalOutputsAvailable"])
        self.assertEqual(
            self.request("GET", "/api/cameras/calibration", token=token)[1]["calibration"]["id"],
            calibration["calibration"]["id"],
        )
        status, invalid_calibration = self.request(
            "POST",
            "/api/cameras/calibration",
            {
                "frames": checkerboard_frames[:7],
                "checkerboardColumns": 7,
                "checkerboardRows": 6,
                "squareSizeMm": 10,
            },
            token,
        )
        self.assertEqual(status, 422)
        self.assertIn("8", invalid_calibration["error"])

        marker_image = np.zeros((480, 640, 3), dtype=np.uint8)
        cv2.circle(marker_image, (240, 240), 20, (0, 0, 255), -1)
        cv2.circle(marker_image, (400, 240), 20, (255, 0, 0), -1)
        success, marker_jpeg = cv2.imencode(".jpg", marker_image)
        self.assertTrue(success)
        status, marker_result = self.request(
            "POST",
            "/api/cameras/marker-observations",
            {
                "frame": base64.b64encode(marker_jpeg.tobytes()).decode("ascii"),
                "markerA": {"lower": [0, 150, 150], "upper": [10, 255, 255]},
                "markerB": {"lower": [110, 150, 150], "upper": [130, 255, 255]},
                "minimumAreaPx": 20,
            },
            token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(marker_result["observation"]["status"], "both_markers_found")
        self.assertTrue(marker_result["observation"]["lensDistortionCorrected"])
        self.assertAlmostEqual(marker_result["observation"]["markerAxis"]["angleDegInImagePlane"], 0, delta=0.2)
        self.assertIsNone(marker_result["observation"]["depthMm"])
        self.assertIsNone(marker_result["observation"]["registeredPatientPointMm"])
        self.assertFalse(marker_result["observation"]["clinicalOutputsAvailable"])

        self.assertIsNone(self.request("GET", "/api/clinic", token=token)[1]["clinic"])
        clinic_input = {
            "clinicName": "Test Clinic",
            "registrationNumber": "TEST-CLINIC-1",
            "regulatoryBody": "",
            "location": {
                "address": "1 Test Street",
                "city": "Test City",
                "state": "Test State",
                "postalCode": "12345",
                "country": "Test Country",
                "orSuitesCount": 2,
            },
            "contact": {
                "phone": "555-0100",
                "emergencyLine": "555-0101",
                "email": "clinic@example.test",
                "website": "",
            },
            "adminAccount": {
                "adminName": "Test Administrator",
                "workEmail": "admin@example.test",
                "securityClearance": "Level 2 (Biomedical Staff)",
            },
        }
        status, saved_clinic = self.request("POST", "/api/clinic", clinic_input, token)
        self.assertEqual(status, 200)
        self.assertEqual(saved_clinic["clinic"]["clinicName"], "Test Clinic")
        status, loaded_clinic = self.request("GET", "/api/clinic", token=token)
        self.assertEqual(status, 200)
        self.assertEqual(loaded_clinic["clinic"], saved_clinic["clinic"])
        invalid_clinic = {**clinic_input, "location": {**clinic_input["location"], "orSuitesCount": 21}}
        self.assertEqual(self.request("POST", "/api/clinic", invalid_clinic, token)[0], 400)
        with app.database() as db:
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute(
                    "UPDATE clinic_settings SET or_suites_count=21 WHERE id=1"
                )

        with app.database() as db:
            stored = db.execute("SELECT password_salt,password_hash FROM doctors WHERE id=?", (setup["doctor"]["id"],)).fetchone()
            self.assertNotEqual(stored["password_hash"], credentials["password"].encode())
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute(
                    "INSERT INTO patients (id,patient_code,name,age,gender,created_by,created_at) "
                    "VALUES (?,?,?,?,?,?,?)",
                    ("invalid-age", "INVALID-AGE", "Invalid Age", 200, "Other", setup["doctor"]["id"], "test"),
                )

        duplicate_doctor = {**credentials, "name": "Duplicate Dentist"}
        status, _ = self.request("POST", "/api/doctors", duplicate_doctor, token)
        self.assertEqual(status, 409)

        patient = {
            "id": "patient-test-1",
            "patientCode": "TEST-PATIENT-1",
            "name": "Patient Test",
            "age": 44,
            "gender": "Other",
            "medicalHistory": ["User-entered history"],
            "allergies": [],
            "previousProcedures": [],
            "cbctReportText": "Test fixture text; not a clinical report.",
        }
        status, patient_response = self.request("POST", "/api/patients", patient, token)
        self.assertEqual(status, 201)
        self.assertEqual(patient_response["patient"]["cbctReportText"], patient["cbctReportText"])

        status, _ = self.request("POST", "/api/patients", patient, token)
        self.assertEqual(status, 409)

        status, cbct = self.request(
            "POST", f"/api/patients/{patient['id']}/cbct", b"test report",
            token, "text/plain", {"X-File-Name": "report.txt"},
        )
        self.assertEqual(status, 201)
        self.assertEqual(cbct["upload"]["processingStatus"], "not_configured")

        case = {
            "id": "case-test-1",
            "caseNumber": "TEST-CASE-1",
            "patientId": patient["id"],
            "doctorId": setup["doctor"]["id"],
            "surgeryType": "Endodontic Surgery",
            "targetTeeth": [36],
            "surgicalStage": "Incision / Access",
            "anatomy": {
                "boneDensity": "Not assessed",
                "toothDimensions": {
                    "toothNumber": 36,
                    "mesiodistalWidthMm": 10.2,
                    "source": "Clinician-entered from CBCT report",
                },
            },
            "riskStructures": [],
            "instrument": {"type": "Surgical Bur"},
            "status": "Planned",
        }
        status, case_response = self.request("POST", "/api/cases", case, token)
        self.assertEqual(status, 201)
        self.assertEqual(case_response["case"]["surgeryType"], "Endodontic Surgery")

        plan = {
            "entryPointMm": [1, 2, 3],
            "targetPointMm": [1, 2, 13],
            "implantDiameterMm": 3.5,
            "configuredToleranceMm": 0.8,
            "checkpointCount": 3,
        }
        status, saved_plan = self.request(
            "POST", f"/api/cases/{case['id']}/plan", plan, token
        )
        self.assertEqual(status, 200)
        self.assertEqual(saved_plan["plan"]["state"], "draft")
        self.assertAlmostEqual(saved_plan["plan"]["plannedLengthMm"], 10)
        self.assertEqual([point["pointMm"] for point in saved_plan["plan"]["checkpoints"]], [
            [1, 2, 5.5], [1, 2, 8], [1, 2, 10.5]
        ])
        self.assertEqual(
            self.request("GET", f"/api/cases/{case['id']}/plan", token=token)[1]["plan"],
            saved_plan["plan"],
        )
        status, approved_plan = self.request(
            "POST", f"/api/cases/{case['id']}/plan/approve", {}, token
        )
        self.assertEqual(status, 200)
        self.assertEqual(approved_plan["plan"]["state"], "approved_for_phantom_testing")
        status, run = self.request("POST", f"/api/cases/{case['id']}/runs", {}, token)
        self.assertEqual(status, 201)
        self.assertEqual(run["run"]["status"], "open")
        self.assertEqual(self.request("POST", f"/api/cases/{case['id']}/runs", {}, token)[0], 409)
        status, observation = self.request(
            "POST",
            f"/api/cases/{case['id']}/observation",
            {
                "observedEntryPointMm": [2, 2, 3],
                "observedTipPointMm": [2, 2, 13],
            },
            token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(observation["observation"]["metrics"]["angularDeviationDeg"], 0)
        self.assertAlmostEqual(observation["observation"]["metrics"]["entryPointDifferenceMm"], 1)
        self.assertAlmostEqual(
            observation["observation"]["metrics"]["terminalLateralDifferenceAtPlannedLengthMm"], 1
        )
        self.assertEqual(
            observation["observation"]["metrics"]["comparisonStatus"],
            "exceeds_user_configured_tolerance",
        )
        self.assertEqual(
            self.request("GET", f"/api/cases/{case['id']}/observation", token=token)[1]["observation"],
            observation["observation"],
        )
        status, ended = self.request(
            "POST", f"/api/cases/{case['id']}/runs/{run['run']['id']}/stop", {}, token
        )
        self.assertEqual(status, 200)
        self.assertEqual(ended["run"]["status"], "ended")
        self.assertEqual(
            self.request("GET", f"/api/cases/{case['id']}/runs", token=token)[1]["runs"][0]["id"],
            run["run"]["id"],
        )
        report_request = Request(
            self.base_url + f"/api/cases/{case['id']}/research-report.pdf",
            headers={"Authorization": "Bearer " + token},
        )
        with urlopen(report_request, timeout=5) as response:
            self.assertEqual(response.headers["Content-Type"], "application/pdf")
            report_pdf = response.read()
        self.assertTrue(report_pdf.startswith(b"%PDF-"))
        self.assertGreater(len(report_pdf), 500)
        invalid_plan = {**plan, "targetPointMm": plan["entryPointMm"]}
        self.assertEqual(
            self.request("POST", f"/api/cases/{case['id']}/plan", invalid_plan, token)[0],
            400,
        )

        status, video = self.request(
            "POST", f"/api/cases/{case['id']}/video", b"video fixture",
            token, "video/mp4", {"X-File-Name": "procedure.mp4"},
        )
        self.assertEqual(status, 201)
        self.assertEqual(video["upload"]["kind"], "video")

        listed = self.request("GET", "/api/patients", token=token)[1]["patients"]
        self.assertEqual(len(listed), 1)
        self.assertEqual(listed[0]["cbctUpload"]["fileName"], "report.txt")
        self.assertEqual(self.request("GET", "/api/cases", token=token)[1]["cases"][0]["id"], case["id"])

        imaging_patient = {
            **patient,
            "id": "patient-dicom-1",
            "patientCode": "TEST-DICOM-1",
            "name": "DICOM Test",
        }
        status, _ = self.request("POST", "/api/patients", imaging_patient, token)
        self.assertEqual(status, 201)
        archive = io.BytesIO()
        series_uid = generate_uid()
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as dicom_zip:
            for instance_number in (2, 0, 1):
                dicom_zip.writestr(
                    f"series/slice-{instance_number}.dcm",
                    self.dicom_slice(series_uid, instance_number),
                )
        status, _ = self.request(
            "POST",
            f"/api/patients/{imaging_patient['id']}/cbct",
            archive.getvalue(),
            token,
            "application/zip",
            {"X-File-Name": "phantom-series.zip"},
        )
        self.assertEqual(status, 201)

        status, series_response = self.request(
            "GET", f"/api/patients/{imaging_patient['id']}/cbct/series", token=token
        )
        self.assertEqual(status, 200)
        self.assertFalse(series_response["clinicalOutputsAvailable"])
        self.assertEqual(series_response["series"]["sliceCount"], 3)
        self.assertEqual(series_response["series"]["rows"], 4)
        self.assertEqual(series_response["series"]["columns"], 5)
        self.assertEqual(series_response["series"]["pixelSpacingMm"], [0.2, 0.3])
        self.assertEqual(series_response["series"]["sliceSpacingMm"], 0.5)

        status, volume_response = self.request(
            "GET", f"/api/patients/{imaging_patient['id']}/cbct/volume", token=token
        )
        self.assertEqual(status, 200)
        self.assertFalse(volume_response["clinicalOutputsAvailable"])
        self.assertEqual(volume_response["metadata"]["shape"], [3, 4, 5])
        self.assertEqual(volume_response["metadata"]["spacingMm"], [0.5, 0.2, 0.3])
        self.assertEqual(volume_response["metadata"]["valueRange"], [0, 200])
        for plane, index, size in (
            ("axial", 1, (5, 4)),
            ("coronal", 1, (5, 3)),
            ("sagittal", 1, (4, 3)),
        ):
            request = Request(
                self.base_url + f"/api/patients/{imaging_patient['id']}/cbct/volume/{plane}/{index}",
                headers={"Authorization": "Bearer " + token},
            )
            with urlopen(request, timeout=5) as response:
                self.assertEqual(response.headers["Content-Type"], "image/png")
                plane_png = response.read()
            with Image.open(io.BytesIO(plane_png)) as image:
                self.assertEqual(image.size, size)

        status, surface = self.request(
            "POST",
            f"/api/patients/{imaging_patient['id']}/cbct/reconstruction",
            {"threshold": 50},
            token,
        )
        self.assertEqual(status, 201)
        self.assertGreater(surface["reconstruction"]["metadata"]["vertexCount"], 0)
        self.assertGreater(surface["reconstruction"]["metadata"]["triangleCount"], 0)
        self.assertIn("not anatomical segmentation", surface["reconstruction"]["metadata"]["surfaceMeaning"].lower())
        status, saved_surface = self.request(
            "GET", f"/api/patients/{imaging_patient['id']}/cbct/reconstruction", token=token
        )
        self.assertEqual(status, 200)
        self.assertEqual(saved_surface["reconstruction"]["id"], surface["reconstruction"]["id"])
        mesh_request = Request(
            self.base_url + f"/api/patients/{imaging_patient['id']}/cbct/reconstruction/mesh",
            headers={"Authorization": "Bearer " + token},
        )
        with urlopen(mesh_request, timeout=5) as response:
            self.assertEqual(response.headers["Content-Type"], "application/vnd.ply")
            self.assertTrue(response.read().startswith(b"ply\nformat ascii 1.0"))
        status, _ = self.request(
            "POST",
            f"/api/patients/{imaging_patient['id']}/cbct/reconstruction",
            {"threshold": 500},
            token,
        )
        self.assertEqual(status, 422)

        slice_request = Request(
            self.base_url + f"/api/patients/{imaging_patient['id']}/cbct/slices/1",
            headers={"Authorization": "Bearer " + token},
        )
        with urlopen(slice_request, timeout=5) as response:
            self.assertEqual(response.headers["Content-Type"], "image/png")
            rendered = response.read()
        with Image.open(io.BytesIO(rendered)) as image:
            self.assertEqual(image.size, (5, 4))

        status, invalid_series = self.request(
            "GET", f"/api/patients/{patient['id']}/cbct/series", token=token
        )
        self.assertEqual(status, 422)
        self.assertIn("DICOM", invalid_series["error"])

    def test_patient_writes_require_a_valid_database_session(self):
        status, response = self.request("POST", "/api/patients", {
            "id": "patient-invalid",
            "patientCode": "X",
            "name": "X",
            "age": 200,
            "gender": "Unknown",
            "medicalHistory": [],
            "allergies": [],
            "previousProcedures": [],
        }, token="not-a-session")
        self.assertEqual(status, 401)
        self.assertIn("error", response)

    def test_browser_writes_reject_untrusted_origins(self):
        status, response = self.request(
            "POST",
            "/api/auth/setup",
            {
                "name": "Blocked Dentist",
                "email": "blocked@example.test",
                "password": "a-test-password-that-is-long",
                "licenseNumber": "BLOCKED-LICENSE",
                "specialization": "Endodontist",
                "yearsExperience": 1,
                "assignedRoom": "Test room",
            },
            headers={"Origin": "https://untrusted.example"},
        )
        self.assertEqual(status, 403)
        self.assertIn("error", response)


if __name__ == "__main__":
    unittest.main()
