# Current application architecture

## Runtime

- **Frontend:** React, TypeScript, Vite. Light-mode-only UI.
- **API:** Node.js (Express) + `better-sqlite3` in `server/node/`, bound to `127.0.0.1:8000` by default. Owns auth (scrypt password hashing, hashed session tokens), all records, plans, runs, observations, uploads, and clinic settings.
- **Imaging sidecar:** Python `ThreadingHTTPServer` in `server/sidecar.py`, spawned by the Node API on `127.0.0.1:8001` with a per-boot `X-Sidecar-Token`. Owns DICOM volume/slice rendering, threshold-surface generation (marching cubes), OpenCV checkerboard calibration and color-marker observation, and research PDF export. It only reads paths inside the upload directory.
- **Legacy reference:** `server/app.py` is the original Python monolith, retained for the Python imaging test suite (`python -m unittest discover -s tests`); it is not the running API.
- **Database:** SQLite with foreign keys, `CHECK` constraints, unique indexes, and WAL mode.
- **Files:** Uploads are stored outside the static web root in `server/data/uploads/`; SQLite stores ownership, case/patient association, media type, byte count, SHA-256, and processing status.

The Vite development server proxies `/api` to the local API. The API has no third-party package dependencies. Persistent API data is ignored by Git.

## Data flow

```text
First-run doctor setup / sign-in
             │
             ▼
       SQLite doctor record ── salted scrypt password hash
             │
             ▼
Authenticated React client
       ├── Patient demographics, reported history, allergies
       ├── CBCT/report file + clinician-entered report text
       ├── Procedure and clinician-entered case parameters
       └── Case-linked surgical video upload and browser playback
                                      │
                                      ▼
       Authenticated DICOM voxel volume and tri-planar source views
       Rescaled-intensity threshold surface persisted as PLY
       User-entered research plan and phantom comparisons in SQLite
       Opt-in checkerboard camera intrinsic calibration
       Opt-in color-marker image-plane observations
       Playback-synchronized surgical-video frame mirror
       Case history and non-clinical research PDF
```

Patient and case relations, unique identifiers, required fields, enumerated values, age ranges, and FDI tooth identifiers are checked in application validation and/or SQLite constraints. Plan approvals are scoped to phantom testing; a partial unique database index permits at most one open test session per case. Historical phantom observations retain the plan snapshot, entered coordinates, and computed comparison. Each authenticated doctor uses a database-backed account; sessions expire and only their token hashes are persisted. Access to case plans, runs, observations, and reports is checked against the case owner.

The surgical video view includes a procedural phase guide generated client-side from the case's surgery type (`src/lib/surgicalPhases.ts`). Phases carry recommended durations, mandatory hold windows, and directional guidance; a normalized progress value derived from video playback time drives the active phase, hold state, and the schematic alignment frame map (`AlignmentFrameMap`). Waypoints come from the saved research plan and target teeth but are explicitly schematic — not registered anatomy or camera tracking.

## Explicit capability boundary

The app's bounded DICOM reader loads a single DICOM image or ZIP containing one consistent series into a voxel array using available pixel-rescale and geometric metadata, and renders axial, coronal, and sagittal slices. A user-selected rescaled-pixel threshold creates a marching-cubes surface in DICOM patient coordinates; it is an intensity isosurface and not labeled anatomical segmentation. Measurements and orientation are only as trustworthy as the source DICOM metadata, and pixel values are not automatically assumed to be HU.

The user may save manually entered plan endpoints/checkpoints and mark the plan for phantom testing. The API calculates geometric differences from manually supplied external phantom coordinates, records run history, and generates a PDF summary. It does not derive these coordinates from a camera, validate their physical reference frame, or verify performance.

The browser camera panel obtains a local `MediaStream` only after a user starts it, lists available video inputs, and stops its tracks when the panel unmounts. Captured frames are sent to the authenticated API only when the user explicitly starts calibration or marker observation. OpenCV checkerboard calibration calculates camera intrinsics; HSV masks locate two configured color markers. Neither is a learned dental-instrument detector or 3D pose tracker. Intrinsics and image-plane values do not establish camera-to-world, phantom, or CBCT registration.

The video player synchronizes a frame mirror to playback time; it does not map video coordinates to the DICOM volume, detect procedural steps, or track instruments. The authenticated `GET /api/navigation/capabilities` route reports CBCT segmentation, video instrument tracking, and calibrated registration as `not_configured`, with clinical outputs explicitly unavailable. No automatic patient-specific anatomy, depth, anatomy-boundary proximity, safety, accuracy, or confidence result is produced. Implementing these capabilities requires appropriate annotated imaging/video data, calibrated tracking hardware, validated provider integrations, and clinical verification; this repository does not supply those prerequisites.

## Prototype security boundary

The server binds to loopback by default and does not expose upload files through static routes. Nonetheless, this is not production clinical infrastructure: database and files are unencrypted at rest, there is no TLS, audit trail, role/clinic isolation, backup policy, external license verification, malware scanning, or regulatory validation. Do not use real patient information or rely on it for patient care.
