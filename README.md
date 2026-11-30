# Dental Surgical Navigation — Local Research Prototype

This repository provides a local, database-backed prototype for doctor sign-in, patient and procedure records, CBCT/report intake, source-slice review, an experimental DICOM surface, manual phantom planning/comparison, camera experiments, and surgical-video review. It is **not** a clinically validated navigation system and must not be used to guide patient care.

## Run locally

Requirements: Node.js 20+ and Python 3.10+. Imaging, camera experiments, and PDF export require the Python packages in `server/requirements-imaging.txt`.

```powershell
npm ci
python -m pip install -r server\requirements-imaging.txt
npm run api
```

In another terminal:

```powershell
npm run dev
```

Open the Vite URL printed in the terminal. The Vite development server proxies `/api` requests to `http://127.0.0.1:8000`. On first use, create the initial doctor account; subsequent sign-ins are verified against the SQLite database. The API binds to loopback by default.

The database and uploaded files are stored under `server/data/` (ignored by Git). Set `NAVIGATION_DATA_DIR` to use another local data directory. Uploaded files are associated with patient or case records and are not served as public static files.

## Implemented data flow

- Doctor accounts, clinic contact profile, patient demographics/history/allergies, surgical case configuration, CBCT/report upload metadata, video upload metadata, reconstructions, plans, calibration data, observations, and phantom-test sessions persist in SQLite.
- SQLite constraints enforce unique doctor emails/licenses, unique patient and case identifiers, valid references, and basic field ranges. Passwords are stored as salted scrypt hashes; bearer session tokens are stored as hashes.
- CBCT/report files are attached to a patient; a report can also be entered as user-provided text. Procedure type, target tooth, personal/medical details, and any dimensions transcribed by a clinician are saved as user-provided case information.
- A `.dcm` image or ZIP containing one consistent CT/CBCT DICOM series can be loaded as a bounded voxel volume with axial, coronal, and sagittal source slices. A user-selected rescaled-pixel threshold can produce a persisted PLY isosurface in DICOM patient coordinates; it is explicitly an intensity-threshold surface, not tooth/anatomy segmentation, and values are not assumed to be HU.
- An experimental plan stores clinician-entered endpoints, axis length, and checkpoints in the case coordinate frame. A manual external phantom observation can be compared geometrically with the plan. Starting/ending phantom-test sessions and every submitted observation are persisted; the comparison is **not** camera-derived and does not indicate clinical accuracy.
- A browser camera can capture frames on user action for checkerboard intrinsic calibration, and opt-in color-mask processing can find two manually configured markers in an image. These are experimental camera parameters/image-plane observations, not dental instrument recognition, tracking, camera-to-patient registration, depth, or 3D navigation.
- A surgical video can be attached to its case with browser playback controls and an adjacent frame mirror synchronized to the video's time. This is video review only; the video is not automatically aligned with CBCT anatomy or compared with a surgical checkpoint.
- A case research PDF can be downloaded with the saved plan, phantom-test sessions, and manual comparisons. It labels the output non-clinical and describes known limitations.

## Not implemented

There is no automatic CBCT segmentation, personalized tooth/nerve/sinus model, radiology report parser, AI knowledge agent, trained instrument-detection model, video checkpoint recognition, calibrated camera-to-patient/CBCT registration, instrument 3D pose, hidden depth, live anatomy navigation, deviation alert, or clinical safety result. Uploaded imaging/report/video is not clinically interpreted. Entered plan values are user-provided and not verified. The threshold surface is not labeled anatomy; phantom comparisons rely on manually entered external coordinates; camera marker angles are image-plane only. The video frame mirror does not overlay or navigate an anatomy map.

Doctor license numbers are self-reported and are not checked with a licensing authority. This local prototype does not provide production account recovery, organization/role isolation, audit logging, encryption at rest, TLS, backups, malware scanning, or regulatory compliance. **Do not store real patient information or use this application for clinical decisions.**

## Checks

```powershell
npm run build
npm run lint
npm run test:api
```

`npm run test:api` exercises the SQLite-backed authentication and case workflow, generated DICOM volume/surface, synthetic camera inputs, manual phantom comparisons, run history, and PDF response using temporary test data. Synthetic fixtures verify software behavior only; they do not validate clinical performance or physical camera hardware.
