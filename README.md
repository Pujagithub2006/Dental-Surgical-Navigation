# Dental Surgical Navigation — Research Prototype

DentalNav is an academic software prototype exploring workflows around dental case records, CBCT review, experimental planning, and surgical-video review. It is **not** a clinically validated navigation system and must not be used to guide patient care.

> **Important:** This repository does not provide automatic patient-specific anatomical segmentation, live instrument tracking, calibrated video-to-CBCT registration, clinical navigation, or safety alerts. The user-entered and experimental outputs described below are not clinical measurements.

## Project overview

The long-term project concept is to relate patient-specific imaging and procedure context to observations during surgery. The current implementation is a local research scaffold for parts of that workflow:

1. A doctor signs in to a local SQLite-backed application.
2. Patient details, medical history, procedure information, CBCT/report files, and case-linked video can be entered or uploaded.
3. Supported DICOM data can be reviewed as source slices and as a threshold-derived intensity surface.
4. A user can save a manually defined experimental plan and compare it to manually entered external phantom coordinates.
5. Uploaded surgical video can be played with controls and a frame mirror synchronized to the playback position.

Steps 3–5 are **not** automated clinical interpretation or live surgical guidance. See [Implemented workflow](#implemented-workflow) and [Not implemented](#not-implemented).

## Hosted preview

[Open the hosted NaviDent preview](https://4b958b1a.dental-surgical-navigation.pages.dev/).

The hosted preview is a separate deployment and may not include the local Python API, SQLite database, imaging dependencies, or the latest repository changes. Use the local setup below for the database-backed research workflow. The hosted page is not a clinical service.

## Implemented workflow

### Doctor access and records

- Initial doctor account setup and subsequent sign-in use a local SQLite database.
- Passwords are stored as salted scrypt hashes; session tokens are stored as hashes.
- Doctor email/license, patient code, case number, required fields, references, enumerated values, and basic field ranges are validated in the API and/or SQLite constraints.
- Patient demographics, medical history, allergies, procedure configuration, clinician-entered report text, and upload metadata are associated with patient/case records.
- Doctor license numbers are user-supplied and are **not** verified against an external licensing authority.

### CBCT review and research surface

- The API accepts supported DICOM files and ZIPs containing one consistent CT/CBCT DICOM series. Other upload types may be stored as files but are not interpreted by the DICOM viewer.
- A valid series can be loaded as a bounded voxel volume and reviewed in axial, coronal, and sagittal planes.
- Available DICOM rescale and patient-coordinate geometry metadata is used by the volume and surface workflows. Pixel values are described as rescaled DICOM values; Hounsfield units are not assumed.
- A user-selected intensity threshold can generate and persist a PLY surface in the DICOM patient coordinate frame.
- The surface is an **intensity-threshold isosurface**, not tooth segmentation, a labeled anatomical model, or a clinically meaningful reconstruction. No nerve, sinus, root, or bone structures are identified automatically.

### Experimental plan and phantom comparison

- A case plan can store user-entered entry/target coordinates, an axis length calculated from those endpoints, and interpolated checkpoints.
- The plan can be marked **approved for phantom testing only**. This is not medical or clinical approval.
- External phantom entry/tip coordinates can be entered manually; the API calculates geometric differences from the saved plan and stores observation history and plan snapshots.
- Phantom-test sessions and research summaries are persisted in SQLite. The geometric comparison is based on the entered coordinates; it is not camera-derived or independently verified.

### Camera and video review

- A browser camera preview starts only after the user grants access.
- Opt-in checkerboard processing can calculate experimental camera intrinsic parameters from captured views. It does not calibrate the camera to a phantom, patient, or CBCT.
- Opt-in HSV color masks can locate two user-configured colored markers in a captured frame. Any resulting angle or movement is image-plane information only; this is not a learned dental-instrument detector or 3D tracker.
- A case-linked surgical video has browser playback, pause, seek, stop/rewind, and a frame mirror synchronized to playback time.
- While paused, two manually placed points can produce a 2D image-plane angle estimate. No depth, instrument identity, patient-coordinate position, automatic surgical-step recognition, or anatomy overlay is produced.

### Research PDF

A case research PDF can summarize the saved plan, phantom-test sessions, and manually entered observations. It labels the information non-clinical and describes capability limitations. It does not establish anatomy, safety, accuracy, suitability, or clinical validation.

## Not implemented

The following capabilities are unavailable in this repository:

- Automatic radiology report interpretation or AI-agent clinical knowledge integration.
- Patient-specific tooth, root, nerve, sinus, or bone segmentation and labeled 3D anatomy.
- Learned dental-instrument recognition or robust instrument identity tracking.
- Video-to-CBCT/anatomy registration or calibrated camera-to-patient/phantom registration.
- Camera-derived instrument 3D position, orientation, depth, or physical movement.
- Automatic surgical phase/checkpoint detection, deviation alerts, risk estimates, or safety boundaries.
- Clinical decision support, validated accuracy, or real-time clinical navigation.

The app's capability API reports key navigation integrations as not configured. Do not interpret a displayed plan axis, threshold surface, image-plane angle, phantom comparison, or report as a measured clinical result.

## Technology

- **Frontend:** React, TypeScript, Vite, and Three.js.
- **API:** Node.js (Express) in `server/node/` — authentication, records, plans, uploads, and all REST routes.
- **Imaging sidecar:** Python standard-library `ThreadingHTTPServer` in `server/sidecar.py`, spawned automatically by the Node API on loopback. It owns the Python-only workloads: DICOM volume/slice rendering, marching-cubes surface generation, OpenCV camera calibration and color-marker observation, and research PDF export. It requires a per-boot shared token and only reads files inside the upload directory.
- **Database:** SQLite (via `better-sqlite3`) with foreign keys, checks, unique constraints, and WAL mode.
- **Imaging and research dependencies:** pydicom, NumPy, Pillow, scikit-image, OpenCV headless, and ReportLab (sidecar only).
- **Data storage:** Local files under `server/data/` (ignored by Git), with metadata and ownership references in SQLite.

## Run locally

Requirements: Node.js 20+ and Python 3.10+.

In PowerShell, from the repository root:

```powershell
npm ci
python -m pip install -r server\requirements-imaging.txt
npm run api
```

`npm run api` starts the Node.js API on `http://127.0.0.1:8000` and automatically spawns the Python imaging sidecar on `127.0.0.1:8001` with a random per-boot token. If Python or the imaging dependencies are missing, core records/auth keep working and imaging routes return `503`.

In a second terminal, from the same repository:

```powershell
npm run dev
```

Open the Vite URL printed in the second terminal. The development server proxies `/api` requests to `http://127.0.0.1:8000`. On first use, create the initial doctor account. The API binds to loopback by default.

The database and uploaded files are stored under `server/data/`. Set `NAVIGATION_DATA_DIR` to use another local data directory. Uploaded files are associated with records and are not served as public static files.

### Useful commands

```powershell
npm run build
npm run lint
npm run test:api
python -m unittest discover -s tests
```

`npm run test:api` runs the Node.js suite (`tests/api.test.mjs`), which exercises authentication, SQLite-backed records and constraints, plan/run/observation persistence, uploads, origin checks, and an end-to-end DICOM upload through the Node API to the Python imaging sidecar. `python -m unittest discover -s tests` runs the Python imaging/vision suite against `server/app.py` (the legacy reference implementation retained for the imaging pipeline tests). Synthetic fixtures validate software behavior only; they do not validate clinical performance, real CBCT interpretation, or physical camera hardware.

## Safety and security limitations

This is a local research prototype, not production clinical infrastructure. Doctor accounts are database-backed, but license details are not externally verified. The prototype does not provide production account recovery, organization/role isolation, a comprehensive audit trail, encryption at rest, TLS, backups, malware scanning, or regulatory compliance.

**Do not store real patient information. Do not use this application for diagnosis, treatment planning, or patient care.**
