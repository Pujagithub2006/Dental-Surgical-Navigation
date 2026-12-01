import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DATA_DIR = path.resolve(
  process.env.NAVIGATION_DATA_DIR || path.join(__dirname, '..', 'data'),
);
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const RECONSTRUCTION_DIR = path.join(DATA_DIR, 'reconstructions');
export const DATABASE_PATH = path.join(DATA_DIR, 'navigation.sqlite3');

export const SPECIALIZATIONS = new Set([
  'Implantologist', 'Oral Surgeon', 'Periodontist', 'Endodontist', 'General Dentist',
]);
export const SURGERY_TYPES = new Set([
  'Implant Placement', 'Tooth Extraction', 'Endodontic Surgery',
  'Bone Grafting', 'Periodontal Surgery',
]);
export const GENDERS = new Set(['Male', 'Female', 'Other']);
export const CBCT_EXTENSIONS = new Set(['.dcm', '.dicom', '.zip', '.pdf', '.txt', '.nii', '.gz']);
export const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.m4v', '.avi', '.mpeg', '.mpg']);

export function nowIso() {
  return new Date().toISOString();
}

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

const SCHEMA = `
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
`;

export function createDatabase() {
  const db = new Database(DATABASE_PATH);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.exec(SCHEMA);
  const columns = db.prepare('PRAGMA table_info(patients)').all().map(row => row.name);
  if (!columns.includes('cbct_report_text')) {
    db.exec("ALTER TABLE patients ADD COLUMN cbct_report_text TEXT NOT NULL DEFAULT ''");
  }
  return db;
}

export function publicDoctor(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    avatarUrl: row.avatar_url,
    specialization: row.specialization,
    yearsExperience: row.years_experience,
    licenseNumber: row.license_number,
    surgicalCasesCompleted: 0,
    trackerCertified: false,
    assignedRoom: row.assigned_room,
  };
}

export function publicPatient(db, row) {
  const cbct = db.prepare(
    "SELECT original_name, content_type, byte_length, sha256, processing_status, created_at " +
    "FROM media_uploads WHERE patient_id=? AND kind='cbct' ORDER BY created_at DESC LIMIT 1",
  ).get(row.id);
  return {
    id: row.id,
    patientCode: row.patient_code,
    name: row.name,
    age: row.age,
    gender: row.gender,
    medicalHistory: JSON.parse(row.medical_history),
    allergies: JSON.parse(row.allergies),
    previousProcedures: JSON.parse(row.previous_procedures),
    cbctReportText: row.cbct_report_text,
    cbctScanDate: cbct ? cbct.created_at.slice(0, 10) : '',
    cbctScanResolution: 'Not provided',
    cbctScanStatus: cbct ? 'Pending Segmentation' : 'Required',
    riskCategory: 'Not assessed',
    cbctUpload: cbct ? {
      fileName: cbct.original_name,
      contentType: cbct.content_type,
      byteLength: cbct.byte_length,
      sha256: cbct.sha256,
      processingStatus: cbct.processing_status,
    } : null,
  };
}

export function publicCase(row) {
  try {
    return JSON.parse(row.payload);
  } catch {
    return {};
  }
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
