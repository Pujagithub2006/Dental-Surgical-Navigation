import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  ApiError,
  CBCT_EXTENSIONS,
  DATA_DIR,
  GENDERS,
  RECONSTRUCTION_DIR,
  SPECIALIZATIONS,
  SURGERY_TYPES,
  UPLOAD_DIR,
  VIDEO_EXTENSIONS,
  createDatabase,
  normalizeEmail,
  nowIso,
  publicCase,
  publicDoctor,
  publicPatient,
} from './db.js';
import { ensureSidecar, sidecarRequest, shutdownSidecar } from './sidecar.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOST = process.env.NAVIGATION_HOST || '127.0.0.1';
const PORT = Number(process.env.NAVIGATION_PORT || process.env.PORT || 8000);
const ALLOWED_ORIGINS = new Set(
  (process.env.NAVIGATION_ALLOWED_ORIGINS ||
    'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean),
);
const MAX_JSON_BYTES = 16 * 1024 * 1024;
const MAX_CBCT_BYTES = 1024 * 1024 * 1024;
const MAX_VIDEO_BYTES = 1024 * 1024 * 1024;
const SESSION_SECONDS = 12 * 60 * 60;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(RECONSTRUCTION_DIR, { recursive: true });

const db = createDatabase();
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', false);

// --- Security middleware -------------------------------------------------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const origin = req.headers.origin;
  if (origin) {
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {
      originHost = '';
    }
    const sameOrigin = originHost !== '' && originHost === req.headers.host;
    if (!sameOrigin && !ALLOWED_ORIGINS.has(origin)) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }
    if (ALLOWED_ORIGINS.has(origin) || sameOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
  }
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use((req, res, next) => {
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({
  limit: MAX_JSON_BYTES,
  type: ['application/json', 'application/*+json'],
}));

// --- Helpers ---------------------------------------------------------------
function requireString(data, key, label, maximum = 255, minimum = 1) {
  const value = data[key];
  if (typeof value !== 'string' || value.trim().length < minimum || value.trim().length > maximum) {
    throw new ApiError(400, `${label} must contain ${minimum} to ${maximum} characters.`);
  }
  return value.trim();
}

function doctorRegistration(data) {
  const name = requireString(data, 'name', 'Doctor name', 120, 2);
  const email = normalizeEmail(data.email);
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new ApiError(400, 'Enter a valid email address.');
  }
  const licenseNumber = requireString(data, 'licenseNumber', 'License number', 80, 3);
  const specialization = data.specialization;
  if (!SPECIALIZATIONS.has(specialization)) {
    throw new ApiError(400, 'Choose a valid specialization.');
  }
  const assignedRoom = requireString(data, 'assignedRoom', 'Assigned room', 120);
  const years = Number(data.yearsExperience);
  if (!Number.isInteger(years)) {
    throw new ApiError(400, 'Years of experience must be a whole number.');
  }
  if (years < 0 || years > 80) {
    throw new ApiError(400, 'Years of experience must be between 0 and 80.');
  }
  const password = data.password;
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
    throw new ApiError(400, 'Password must be between 12 and 256 characters.');
  }
  const avatarUrl = data.avatarUrl ?? '';
  if (typeof avatarUrl !== 'string' || avatarUrl.length > 2048) {
    throw new ApiError(400, 'Avatar URL is invalid.');
  }
  return {
    id: 'doc-' + crypto.randomUUID().replaceAll('-', ''),
    name,
    email,
    licenseNumber,
    specialization,
    yearsExperience: years,
    assignedRoom,
    avatarUrl,
    password,
  };
}

function passwordDigest(password, salt) {
  return crypto.scryptSync(password, salt, 64, {
    N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024,
  });
}

function createDoctor(data) {
  const doctor = doctorRegistration(data);
  const salt = crypto.randomBytes(16);
  const digest = passwordDigest(doctor.password, salt);
  db.prepare(
    'INSERT INTO doctors (id,email,name,specialization,license_number,years_experience,' +
    'assigned_room,avatar_url,password_salt,password_hash,created_at) ' +
    'VALUES (?,?,?,?,?,?,?,?,?,?,?)',
  ).run(
    doctor.id, doctor.email, doctor.name, doctor.specialization,
    doctor.licenseNumber, doctor.yearsExperience, doctor.assignedRoom,
    doctor.avatarUrl, salt, digest, nowIso(),
  );
  return db.prepare('SELECT * FROM doctors WHERE id=?').get(doctor.id);
}

function createSession(doctor) {
  const token = crypto.randomBytes(48).toString('base64url');
  db.prepare('INSERT INTO auth_sessions (token_hash,doctor_id,expires_at) VALUES (?,?,?)')
    .run(
      crypto.createHash('sha256').update(token).digest('hex'),
      doctor.id,
      Math.floor(Date.now() / 1000) + SESSION_SECONDS,
    );
  return { token, doctor: publicDoctor(doctor) };
}

function currentDoctor(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) throw new ApiError(401, 'Sign in is required.');
  const token = header.slice(7).trim();
  if (!token || token.length > 256) throw new ApiError(401, 'Session is invalid or expired.');
  const digest = crypto.createHash('sha256').update(token).digest('hex');
  const row = db.prepare(
    'SELECT d.* FROM auth_sessions s JOIN doctors d ON d.id=s.doctor_id ' +
    'WHERE s.token_hash=? AND s.expires_at>? AND d.active=1',
  ).get(digest, Math.floor(Date.now() / 1000));
  if (!row) throw new ApiError(401, 'Session is invalid or expired.');
  return row;
}

function stringList(value, label) {
  if (!Array.isArray(value) || value.length > 100) {
    throw new ApiError(400, `${label} must be a list of up to 100 entries.`);
  }
  return value.map(item => {
    if (typeof item !== 'string' || !item.trim() || item.trim().length > 500) {
      throw new ApiError(400, `Each ${label.toLowerCase()} entry must contain 1 to 500 characters.`);
    }
    return item.trim();
  });
}

function patientPayload(data) {
  const patientId = data.id;
  if (typeof patientId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(patientId)) {
    throw new ApiError(400, 'Patient ID is invalid.');
  }
  const patientCode = requireString(data, 'patientCode', 'Patient code', 80, 2);
  const name = requireString(data, 'name', 'Patient name', 120, 2);
  const age = Number(data.age);
  if (!Number.isInteger(age)) throw new ApiError(400, 'Patient age must be a whole number.');
  if (age < 0 || age > 120) throw new ApiError(400, 'Patient age must be between 0 and 120.');
  const gender = data.gender;
  if (!GENDERS.has(gender)) throw new ApiError(400, 'Choose a valid gender.');
  return {
    id: patientId,
    patientCode,
    name,
    age,
    gender,
    medicalHistory: stringList(data.medicalHistory ?? [], 'Medical history'),
    allergies: stringList(data.allergies ?? [], 'Allergies'),
    previousProcedures: stringList(data.previousProcedures ?? [], 'Previous procedures'),
    cbctReportText: data.cbctReportText
      ? requireString(data, 'cbctReportText', 'CBCT report text', 100000, 0)
      : '',
  };
}

function clinicPayload(data) {
  const { location, contact, adminAccount: admin } = data;
  if (!location || typeof location !== 'object' || Array.isArray(location) ||
      !contact || typeof contact !== 'object' || Array.isArray(contact) ||
      !admin || typeof admin !== 'object' || Array.isArray(admin)) {
    throw new ApiError(400, 'Clinic location, contact, and administrator details are required.');
  }
  const clinicName = requireString(data, 'clinicName', 'Clinic name', 160, 2);
  const registrationNumber = requireString(data, 'registrationNumber', 'Registration number', 120);
  const address = requireString(location, 'address', 'Street address', 240);
  const city = requireString(location, 'city', 'City', 120);
  const state = requireString(location, 'state', 'State or province', 120);
  const postalCode = requireString(location, 'postalCode', 'Postal code', 40);
  const country = requireString(location, 'country', 'Country', 120);
  const orSuitesCount = Number(location.orSuitesCount);
  if (!Number.isInteger(orSuitesCount)) {
    throw new ApiError(400, 'Surgical suite count must be a whole number.');
  }
  if (orSuitesCount < 1 || orSuitesCount > 20) {
    throw new ApiError(400, 'Surgical suite count must be between 1 and 20.');
  }
  const phone = requireString(contact, 'phone', 'Clinic phone', 80);
  const emergencyLine = requireString(contact, 'emergencyLine', 'Emergency line', 80);
  const email = normalizeEmail(contact.email);
  const adminEmail = normalizeEmail(admin.workEmail);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new ApiError(400, 'Enter a valid clinic email address.');
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adminEmail)) {
    throw new ApiError(400, 'Enter a valid administrator email address.');
  }
  const adminName = requireString(admin, 'adminName', 'Administrator name', 120, 2);
  const regulatoryBody = data.regulatoryBody ?? '';
  const website = contact.website ?? '';
  if (typeof regulatoryBody !== 'string' || regulatoryBody.length > 200) {
    throw new ApiError(400, 'Regulatory body is invalid.');
  }
  if (typeof website !== 'string' || website.length > 2048) {
    throw new ApiError(400, 'Website address is invalid.');
  }
  const allowedClearances = new Set([
    'Level 4 (Chief Administrator)', 'Level 3 (Surgical Director)',
    'Level 2 (Biomedical Staff)',
  ]);
  if (!allowedClearances.has(admin.securityClearance)) {
    throw new ApiError(400, 'Choose a valid profile label.');
  }
  return {
    clinicName,
    registrationNumber,
    regulatoryBody: regulatoryBody.trim(),
    location: {
      address, city, state, postalCode, country, orSuitesCount,
    },
    contact: { phone, emergencyLine, email, website: website.trim() },
    adminAccount: {
      adminName, workEmail: adminEmail,
      securityClearance: admin.securityClearance, role: '', twoFactorEnabled: false,
    },
    setupCompleted: true,
  };
}

function planPoint(data, key, label) {
  const value = data[key];
  if (!Array.isArray(value) || value.length !== 3) {
    throw new ApiError(400, `${label} must contain three patient-coordinate values in millimetres.`);
  }
  if (value.some(component =>
    typeof component !== 'number' || !Number.isFinite(component) || Math.abs(component) > 10000)) {
    throw new ApiError(400, `${label} must contain finite coordinates between -10000 and 10000 mm.`);
  }
  return value.map(Number);
}

function planPayload(data) {
  const entry = planPoint(data, 'entryPointMm', 'Entry point');
  const target = planPoint(data, 'targetPointMm', 'Target point');
  const delta = target.map((component, index) => component - entry[index]);
  const length = Math.hypot(...delta);
  if (length < 0.1 || length > 500) {
    throw new ApiError(400, 'The entered plan axis length must be between 0.1 and 500 mm.');
  }
  const diameterInput = data.implantDiameterMm;
  const toleranceInput = data.configuredToleranceMm;
  const countInput = data.checkpointCount;
  if ([diameterInput, toleranceInput, countInput].some(value =>
    typeof value !== 'number' || !Number.isFinite(value))) {
    throw new ApiError(400, 'Diameter, experimental tolerance, and checkpoint count are required.');
  }
  const diameter = diameterInput;
  const tolerance = toleranceInput;
  const count = countInput;
  if (!Number.isInteger(count)) {
    throw new ApiError(400, 'Checkpoint count must be a whole number.');
  }
  if (diameter < 0.1 || diameter > 30) {
    throw new ApiError(400, 'Entered implant diameter must be between 0.1 and 30 mm.');
  }
  if (tolerance < 0 || tolerance > 50) {
    throw new ApiError(400, 'Experimental comparison tolerance must be between 0 and 50 mm.');
  }
  if (count < 1 || count > 50) {
    throw new ApiError(400, 'Checkpoint count must be between 1 and 50.');
  }
  const unitAxis = delta.map(component => component / length);
  const checkpoints = Array.from({ length: count }, (_, number) => ({
    index: number + 1,
    fraction: (number + 1) / (count + 1),
    pointMm: entry.map((component, axis) =>
      component + delta[axis] * (number + 1) / (count + 1)),
  }));
  return {
    coordinateFrame: 'DICOM patient coordinates (LPS), millimetres',
    entryPointMm: entry,
    targetPointMm: target,
    axisUnitVectorLps: unitAxis,
    plannedLengthMm: length,
    implantDiameterMm: diameter,
    configuredToleranceMm: tolerance,
    checkpointCount: count,
    checkpoints,
    provenance: 'Manually entered phantom research plan; not anatomy-derived or clinically approved.',
  };
}

function observationPayload(data, plan) {
  const observedEntry = planPoint(data, 'observedEntryPointMm', 'Observed entry point');
  const observedTip = planPoint(data, 'observedTipPointMm', 'Observed tip point');
  const observedDelta = observedTip.map((component, index) => component - observedEntry[index]);
  const observedLength = Math.hypot(...observedDelta);
  if (observedLength < 0.1 || observedLength > 500) {
    throw new ApiError(400, 'Externally measured phantom axis length must be between 0.1 and 500 mm.');
  }
  const plannedAxis = plan.axisUnitVectorLps;
  const observedAxis = observedDelta.map(component => component / observedLength);
  const dot = Math.max(-1, Math.min(1, plannedAxis.reduce(
    (sum, component, index) => sum + component * observedAxis[index], 0)));
  const angularDeviation = Math.acos(dot) * 180 / Math.PI;
  const entryDeviation = Math.hypot(...observedEntry.map(
    (component, index) => component - plan.entryPointMm[index]));
  const plannedLength = plan.plannedLengthMm;
  const tipAtPlannedLength = observedEntry.map(
    (component, index) => component + observedAxis[index] * plannedLength);
  const terminalLateralDeviation = Math.hypot(...tipAtPlannedLength.map(
    (component, index) => component - plan.targetPointMm[index]));
  const observedDepthDifference = observedLength - plannedLength;
  const tipFromPlanEntry = observedTip.map(
    (component, index) => component - plan.entryPointMm[index]);
  const projectedFraction = tipFromPlanEntry.reduce(
    (sum, component, index) => sum + component * plannedAxis[index], 0) / plannedLength;
  const checkpointsProjectedPast = plan.checkpoints.filter(
    checkpoint => projectedFraction >= checkpoint.fraction).length;
  const tolerance = plan.configuredToleranceMm;
  const deviationStatus = entryDeviation <= tolerance && terminalLateralDeviation <= tolerance
    ? 'within_user_configured_tolerance'
    : 'exceeds_user_configured_tolerance';
  const coordinates = {
    observedEntryPointMm: observedEntry,
    observedTipPointMm: observedTip,
  };
  const metrics = {
    observedAxisLengthMm: observedLength,
    entryPointDifferenceMm: entryDeviation,
    angularDeviationDeg: angularDeviation,
    terminalLateralDifferenceAtPlannedLengthMm: terminalLateralDeviation,
    observedLengthMinusPlannedLengthMm: observedDepthDifference,
    projectedPathFraction: projectedFraction,
    checkpointsProjectedPast,
    configuredToleranceMm: tolerance,
    comparisonStatus: deviationStatus,
    measurementSource: 'manually entered external phantom coordinates',
    limitation: 'Not camera-tracked, not independently verified, and not a clinical safety result.',
  };
  return { coordinates, metrics };
}

function casePayload(dbHandle, data, doctorId) {
  const caseId = data.id;
  if (typeof caseId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(caseId)) {
    throw new ApiError(400, 'Case ID is invalid.');
  }
  const caseNumber = requireString(data, 'caseNumber', 'Case number', 80, 2);
  const patientId = data.patientId;
  if (typeof patientId !== 'string' ||
      !dbHandle.prepare('SELECT 1 FROM patients WHERE id=?').get(patientId)) {
    throw new ApiError(400, 'Choose a patient registered in this database.');
  }
  const surgeryType = data.surgeryType;
  if (!SURGERY_TYPES.has(surgeryType)) {
    throw new ApiError(400, 'Choose a valid surgery type.');
  }
  if (data.doctorId !== doctorId) {
    throw new ApiError(403, 'A doctor can only create a case under their own account.');
  }
  const teeth = data.targetTeeth;
  if (!Array.isArray(teeth) || teeth.length === 0 || teeth.length > 32 ||
      teeth.some(tooth => !Number.isInteger(tooth) ||
        ![1, 2, 3, 4].includes(Math.floor(tooth / 10)) ||
        ![1, 2, 3, 4, 5, 6, 7, 8].includes(tooth % 10))) {
    throw new ApiError(400, 'Target teeth must be valid permanent-tooth FDI identifiers (11-48).');
  }
  const anatomy = data.anatomy ?? {};
  if (typeof anatomy !== 'object' || anatomy === null || Array.isArray(anatomy)) {
    throw new ApiError(400, 'Case anatomy inputs must be an object.');
  }
  const dimensions = anatomy.toothDimensions;
  if (dimensions !== undefined && dimensions !== null) {
    if (typeof dimensions !== 'object' || Array.isArray(dimensions) ||
        dimensions.source !== 'Clinician-entered from CBCT report') {
      throw new ApiError(400, 'Tooth dimensions must be explicitly identified as clinician-entered CBCT report inputs.');
    }
    if (!teeth.includes(dimensions.toothNumber)) {
      throw new ApiError(400, 'Tooth dimensions must refer to a target tooth in this case.');
    }
    for (const key of ['mesiodistalWidthMm', 'buccolingualWidthMm', 'crownHeightMm', 'rootLengthMm']) {
      const measurement = dimensions[key];
      if (measurement !== undefined && measurement !== null &&
          (typeof measurement !== 'number' || !Number.isFinite(measurement) ||
           measurement < 0.1 || measurement > 100)) {
        throw new ApiError(400, `${key} must be a positive report measurement in millimetres.`);
      }
    }
  }
  return { ...data, caseNumber };
}

// --- Upload streaming ------------------------------------------------------
function storeUpload(req, res, doctor, patientId, caseId, kind) {
  const declared = Number(req.headers['content-length'] || 0);
  const maximum = kind === 'cbct' ? MAX_CBCT_BYTES : MAX_VIDEO_BYTES;
  if (!Number.isInteger(declared) || declared <= 0 || declared > maximum) {
    throw new ApiError(413, `${kind.toUpperCase()} upload must be between 1 byte and ${maximum / (1024 * 1024)} MB.`);
  }
  let originalName = '';
  try {
    originalName = path.basename(decodeURIComponent(req.headers['x-file-name'] || '')).trim();
  } catch {
    originalName = '';
  }
  if (!originalName || originalName.length > 255 ||
      [...originalName].some(char => char.charCodeAt(0) < 32)) {
    throw new ApiError(400, 'A valid upload filename is required.');
  }
  const lower = originalName.toLowerCase();
  const extension = lower.endsWith('.nii.gz')
    ? '.nii.gz'
    : path.extname(lower);
  const allowed = kind === 'video' ? VIDEO_EXTENSIONS : CBCT_EXTENSIONS;
  if (!allowed.has(extension)) {
    throw new ApiError(415, `Unsupported ${kind.toUpperCase()} file extension.`);
  }
  const contentType = String(req.headers['content-type'] || 'application/octet-stream')
    .split(';')[0].trim().toLowerCase();
  if (kind === 'video' && !contentType.startsWith('video/') && contentType !== 'application/octet-stream') {
    throw new ApiError(415, 'Video upload has an invalid content type.');
  }

  const uploadId = crypto.randomUUID().replaceAll('-', '');
  const storedName = uploadId + extension;
  const temporary = path.join(UPLOAD_DIR, storedName + '.part');
  const destination = path.join(UPLOAD_DIR, storedName);
  const hash = crypto.createHash('sha256');
  const output = fs.createWriteStream(temporary);
  let received = 0;

  return new Promise((resolve, reject) => {
    const fail = error => {
      req.destroy();
      output.destroy();
      fs.rmSync(temporary, { force: true });
      fs.rmSync(destination, { force: true });
      reject(error instanceof ApiError ? error : new ApiError(500, 'Upload failed.'));
    };
    req.on('data', chunk => {
      received += chunk.length;
      if (received > declared) return fail(new ApiError(400, 'Upload exceeded declared length.'));
      hash.update(chunk);
      if (!output.write(chunk)) req.pause();
    });
    output.on('drain', () => req.resume());
    req.on('end', () => {
      if (received !== declared) return fail(new ApiError(400, 'Upload ended before all bytes were received.'));
      output.end(() => {
        try {
          fs.renameSync(temporary, destination);
          const sha256 = hash.digest('hex');
          db.prepare(
            'INSERT INTO media_uploads (id,patient_id,case_id,uploaded_by,kind,original_name,' +
            'stored_name,content_type,byte_length,sha256,processing_status,created_at) ' +
            'VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
          ).run(
            uploadId, patientId, caseId, doctor.id, kind, originalName,
            storedName, contentType || 'application/octet-stream',
            declared, sha256,
            kind === 'cbct' ? 'not_configured' : 'uploaded', nowIso(),
          );
          res.status(201).json({
            upload: {
              id: uploadId,
              fileName: originalName,
              kind,
              byteLength: declared,
              sha256,
              processingStatus: kind === 'cbct' ? 'not_configured' : 'uploaded',
            },
          });
          resolve();
        } catch (error) {
          fail(error);
        }
      });
    });
    req.on('error', () => fail(new ApiError(400, 'Upload stream failed.')));
    output.on('error', () => fail(new ApiError(500, 'Could not write upload.')));
  });
}

// --- Auth routes -----------------------------------------------------------
app.get('/api/status', (req, res) => {
  const count = db.prepare('SELECT count(*) AS count FROM doctors').get().count;
  res.json({ setupRequired: count === 0 });
});

const loginAttempts = new Map();
function loginRateLimited(email) {
  const now = Date.now();
  const entry = loginAttempts.get(email);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(email, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > LOGIN_MAX_ATTEMPTS;
}

app.post('/api/auth/setup', (req, res) => {
  const count = db.prepare('SELECT count(*) AS count FROM doctors').get().count;
  if (count > 0) throw new ApiError(409, 'Initial setup is already complete.');
  const doctor = createDoctor(req.body || {});
  const session = createSession(doctor);
  res.status(201).json(session);
});

app.post('/api/auth/login', (req, res) => {
  const data = req.body || {};
  const email = normalizeEmail(data.email);
  const password = data.password;
  if (!email || typeof password !== 'string' || password.length > 256) {
    throw new ApiError(400, 'Email and password are required.');
  }
  if (loginRateLimited(email)) {
    throw new ApiError(429, 'Too many sign-in attempts. Try again in a few minutes.');
  }
  const doctor = db.prepare('SELECT * FROM doctors WHERE email=? AND active=1').get(email);
  if (!doctor) throw new ApiError(401, 'Email or password is incorrect.');
  const calculated = passwordDigest(password, doctor.password_salt);
  const expected = Buffer.from(doctor.password_hash);
  if (calculated.length !== expected.length || !crypto.timingSafeEqual(calculated, expected)) {
    throw new ApiError(401, 'Email or password is incorrect.');
  }
  loginAttempts.delete(email);
  res.json(createSession(doctor));
});

app.post('/api/auth/logout', (req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (token) {
    db.prepare('DELETE FROM auth_sessions WHERE token_hash=?')
      .run(crypto.createHash('sha256').update(token).digest('hex'));
  }
  res.json({ ok: true });
});

// --- Authenticated routes ---------------------------------------------------
function auth(req, res, next) {
  try {
    req.doctor = currentDoctor(req);
    next();
  } catch (error) {
    next(error);
  }
}

app.get('/api/auth/me', auth, (req, res) => {
  res.json({ doctor: publicDoctor(req.doctor) });
});

app.get('/api/navigation/capabilities', auth, (req, res) => {
  const notConfigured = {
    status: 'not_configured',
    clinicalOutputsAvailable: false,
  };
  res.json({
    clinicalNavigationAvailable: false,
    capabilities: {
      cbctSegmentation: {
        ...notConfigured,
        limitation: 'No CBCT segmentation provider is configured.',
      },
      videoInstrumentTracking: {
        ...notConfigured,
        limitation: 'No instrument-tracking provider is configured.',
      },
      calibratedImageRegistration: {
        ...notConfigured,
        limitation: 'No calibrated registration or tracking hardware is configured.',
      },
    },
  });
});

app.get('/api/clinic', auth, (req, res) => {
  const row = db.prepare('SELECT payload FROM clinic_settings WHERE id=1').get();
  res.json({ clinic: row ? JSON.parse(row.payload) : null });
});

app.post('/api/clinic', auth, (req, res) => {
  const clinic = clinicPayload(req.body || {});
  db.prepare(
    'INSERT INTO clinic_settings (id,clinic_name,registration_number,city,country,phone,' +
    'contact_email,admin_name,admin_email,or_suites_count,payload,updated_by,updated_at) ' +
    'VALUES (1,?,?,?,?,?,?,?,?,?,?,?,?) ' +
    'ON CONFLICT(id) DO UPDATE SET clinic_name=excluded.clinic_name,' +
    'registration_number=excluded.registration_number,city=excluded.city,country=excluded.country,' +
    'phone=excluded.phone,contact_email=excluded.contact_email,admin_name=excluded.admin_name,' +
    'admin_email=excluded.admin_email,or_suites_count=excluded.or_suites_count,' +
    'payload=excluded.payload,updated_by=excluded.updated_by,updated_at=excluded.updated_at',
  ).run(
    clinic.clinicName, clinic.registrationNumber, clinic.location.city,
    clinic.location.country, clinic.contact.phone, clinic.contact.email,
    clinic.adminAccount.adminName, clinic.adminAccount.workEmail,
    clinic.location.orSuitesCount, JSON.stringify(clinic),
    req.doctor.id, nowIso(),
  );
  res.json({ clinic });
});

// --- Camera calibration / markers (Python vision sidecar) --------------------
app.get('/api/cameras/calibration', auth, (req, res) => {
  const row = db.prepare(
    'SELECT id,payload,created_at FROM camera_calibrations ' +
    'WHERE doctor_id=? ORDER BY created_at DESC LIMIT 1',
  ).get(req.doctor.id);
  res.json({
    calibration: row
      ? { ...JSON.parse(row.payload), id: row.id, createdAt: row.created_at }
      : null,
  });
});

app.post('/api/cameras/calibration', auth, async (req, res, next) => {
  try {
    const data = req.body || {};
    const { calibration } = await sidecarRequest('/calibrate', {
      method: 'POST',
      body: {
        frames: data.frames,
        checkerboardColumns: data.checkerboardColumns,
        checkerboardRows: data.checkerboardRows,
        squareSizeMm: data.squareSizeMm,
      },
    });
    const calibrationId = 'cal-' + crypto.randomUUID().replaceAll('-', '');
    const createdAt = nowIso();
    db.prepare(
      'INSERT INTO camera_calibrations (id,doctor_id,payload,created_at) VALUES (?,?,?,?)',
    ).run(calibrationId, req.doctor.id, JSON.stringify(calibration), createdAt);
    res.status(201).json({
      calibration: { ...calibration, id: calibrationId, createdAt },
      clinicalOutputsAvailable: false,
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/cameras/marker-observations', auth, async (req, res, next) => {
  try {
    const data = req.body || {};
    const calibrationRow = db.prepare(
      'SELECT id,payload FROM camera_calibrations WHERE doctor_id=? ' +
      'ORDER BY created_at DESC LIMIT 1',
    ).get(req.doctor.id);
    const calibration = calibrationRow ? JSON.parse(calibrationRow.payload) : null;
    const { observation } = await sidecarRequest('/markers', {
      method: 'POST',
      body: {
        frame: data.frame,
        markerA: data.markerA,
        markerB: data.markerB,
        minimumAreaPx: data.minimumAreaPx ?? 8,
        calibration: calibration
          ? { ...calibration, id: calibrationRow.id }
          : null,
      },
    });
    res.json({ observation });
  } catch (error) {
    next(error);
  }
});

// --- Doctors / patients / cases ----------------------------------------------
app.get('/api/doctors', auth, (req, res) => {
  const rows = db.prepare('SELECT * FROM doctors WHERE active=1 ORDER BY name').all();
  res.json({ doctors: rows.map(publicDoctor) });
});

app.post('/api/doctors', auth, (req, res) => {
  const created = createDoctor(req.body || {});
  res.status(201).json({ doctor: publicDoctor(created) });
});

app.get('/api/patients', auth, (req, res) => {
  const rows = db.prepare('SELECT * FROM patients ORDER BY created_at DESC').all();
  res.json({ patients: rows.map(row => publicPatient(db, row)) });
});

app.post('/api/patients', auth, (req, res) => {
  const patient = patientPayload(req.body || {});
  db.prepare(
    'INSERT INTO patients (id,patient_code,name,age,gender,medical_history,' +
    'allergies,previous_procedures,cbct_report_text,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
  ).run(
    patient.id, patient.patientCode, patient.name, patient.age, patient.gender,
    JSON.stringify(patient.medicalHistory), JSON.stringify(patient.allergies),
    JSON.stringify(patient.previousProcedures), patient.cbctReportText,
    req.doctor.id, nowIso(),
  );
  const row = db.prepare('SELECT * FROM patients WHERE id=?').get(patient.id);
  res.status(201).json({ patient: publicPatient(db, row) });
});

app.get('/api/cases', auth, (req, res) => {
  const rows = db.prepare('SELECT payload FROM surgical_cases ORDER BY created_at DESC').all();
  res.json({ cases: rows.map(publicCase) });
});

app.post('/api/cases', auth, (req, res) => {
  const caseConfig = casePayload(db, req.body || {}, req.doctor.id);
  db.prepare(
    'INSERT INTO surgical_cases (id,case_number,patient_id,doctor_id,surgery_type,payload,created_at) ' +
    'VALUES (?,?,?,?,?,?,?)',
  ).run(
    caseConfig.id, caseConfig.caseNumber, caseConfig.patientId, caseConfig.doctorId,
    caseConfig.surgeryType, JSON.stringify(caseConfig), nowIso(),
  );
  res.status(201).json({ case: caseConfig });
});

// --- Case sub-resources -------------------------------------------------------
function ownedCase(req) {
  const caseRow = db.prepare('SELECT doctor_id FROM surgical_cases WHERE id=?').get(req.params.caseId);
  if (!caseRow) throw new ApiError(404, 'Surgical case not found.');
  if (caseRow.doctor_id !== req.doctor.id) {
    throw new ApiError(403, 'Only the case owner can manage this experimental plan.');
  }
  return caseRow;
}

app.get('/api/cases/:caseId/plan', auth, (req, res) => {
  ownedCase(req);
  const row = db.prepare(
    'SELECT payload,state,created_at,updated_at FROM case_plans WHERE case_id=?',
  ).get(req.params.caseId);
  res.json({
    plan: row
      ? { ...JSON.parse(row.payload), state: row.state, createdAt: row.created_at, updatedAt: row.updated_at }
      : null,
  });
});

app.post('/api/cases/:caseId/plan', auth, (req, res) => {
  ownedCase(req);
  const plan = planPayload(req.body || {});
  plan.revisionId = 'plan-' + crypto.randomUUID().replaceAll('-', '');
  const timestamp = nowIso();
  db.prepare(
    "INSERT INTO case_plans (case_id,payload,state,created_by,approved_by,created_at,updated_at) " +
    "VALUES (?,?,'draft',?,NULL,?,?) " +
    "ON CONFLICT(case_id) DO UPDATE SET payload=excluded.payload,state='draft'," +
    'approved_by=NULL,updated_at=excluded.updated_at',
  ).run(req.params.caseId, JSON.stringify(plan), req.doctor.id, timestamp, timestamp);
  db.prepare('DELETE FROM case_observations WHERE case_id=?').run(req.params.caseId);
  res.json({
    plan: { ...plan, state: 'draft', createdAt: timestamp, updatedAt: timestamp },
  });
});

app.post('/api/cases/:caseId/plan/approve', auth, (req, res) => {
  ownedCase(req);
  const updated = db.prepare(
    "UPDATE case_plans SET state='approved_for_phantom_testing'," +
    'approved_by=?,updated_at=? WHERE case_id=?',
  ).run(req.doctor.id, nowIso(), req.params.caseId).changes;
  if (!updated) {
    throw new ApiError(404, 'Save an experimental plan before marking it approved for phantom testing.');
  }
  const row = db.prepare(
    'SELECT payload,state,created_at,updated_at FROM case_plans WHERE case_id=?',
  ).get(req.params.caseId);
  res.json({
    plan: {
      ...JSON.parse(row.payload), state: row.state,
      createdAt: row.created_at, updatedAt: row.updated_at,
    },
  });
});

app.get('/api/cases/:caseId/observation', auth, (req, res) => {
  ownedCase(req);
  const planRow = db.prepare('SELECT payload FROM case_plans WHERE case_id=?').get(req.params.caseId);
  if (!planRow) {
    throw new ApiError(409, 'Save an experimental plan before comparing phantom coordinates.');
  }
  const observation = db.prepare(
    'SELECT payload,metrics,source,measured_at FROM case_observations WHERE case_id=?',
  ).get(req.params.caseId);
  res.json({
    observation: observation ? {
      coordinates: JSON.parse(observation.payload),
      metrics: JSON.parse(observation.metrics),
      source: observation.source,
      measuredAt: observation.measured_at,
    } : null,
  });
});

app.post('/api/cases/:caseId/observation', auth, (req, res) => {
  ownedCase(req);
  const planRow = db.prepare('SELECT payload,state FROM case_plans WHERE case_id=?').get(req.params.caseId);
  if (!planRow) {
    throw new ApiError(409, 'Save an experimental plan before comparing phantom coordinates.');
  }
  const plan = JSON.parse(planRow.payload);
  const { coordinates, metrics } = observationPayload(req.body || {}, plan);
  const measuredAt = nowIso();
  const run = db.prepare(
    'SELECT id FROM case_runs WHERE case_id=? AND ended_at IS NULL',
  ).get(req.params.caseId);
  const source = 'manually entered external phantom coordinates';
  const transaction = db.transaction(() => {
    db.prepare(
      "INSERT INTO case_observations (case_id,payload,metrics,source,entered_by,measured_at) " +
      "VALUES (?,?,?,'manually entered external phantom coordinates',?,?) " +
      'ON CONFLICT(case_id) DO UPDATE SET payload=excluded.payload,' +
      'metrics=excluded.metrics,source=excluded.source,entered_by=excluded.entered_by,' +
      'measured_at=excluded.measured_at',
    ).run(
      req.params.caseId, JSON.stringify(coordinates), JSON.stringify(metrics),
      req.doctor.id, measuredAt,
    );
    db.prepare(
      'INSERT INTO case_observation_history ' +
      '(id,case_id,run_id,plan_snapshot,payload,metrics,source,entered_by,measured_at) ' +
      'VALUES (?,?,?,?,?,?,?,?,?)',
    ).run(
      'obs-' + crypto.randomUUID().replaceAll('-', ''), req.params.caseId,
      run ? run.id : null, JSON.stringify(plan),
      JSON.stringify(coordinates), JSON.stringify(metrics),
      source, req.doctor.id, measuredAt,
    );
  });
  transaction();
  res.json({
    observation: { coordinates, metrics, source, measuredAt },
  });
});

app.get('/api/cases/:caseId/runs', auth, (req, res) => {
  ownedCase(req);
  const runs = db.prepare(
    'SELECT id,started_at,ended_at FROM case_runs WHERE case_id=? ORDER BY started_at DESC',
  ).all(req.params.caseId);
  res.json({
    runs: runs.map(row => ({
      id: row.id,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      status: row.ended_at === null ? 'open' : 'ended',
    })),
  });
});

app.post('/api/cases/:caseId/runs', auth, (req, res) => {
  ownedCase(req);
  const planRow = db.prepare('SELECT state FROM case_plans WHERE case_id=?').get(req.params.caseId);
  if (!planRow || planRow.state !== 'approved_for_phantom_testing') {
    throw new ApiError(409, 'Mark an experimental plan approved for phantom testing before starting a run.');
  }
  const activeRun = db.prepare(
    'SELECT id FROM case_runs WHERE case_id=? AND ended_at IS NULL',
  ).get(req.params.caseId);
  if (activeRun) {
    throw new ApiError(409, 'A phantom-test session is already open for this case.');
  }
  const runId = 'run-' + crypto.randomUUID().replaceAll('-', '');
  const startedAt = nowIso();
  db.prepare(
    'INSERT INTO case_runs (id,case_id,started_by,started_at) VALUES (?,?,?,?)',
  ).run(runId, req.params.caseId, req.doctor.id, startedAt);
  res.status(201).json({
    run: { id: runId, startedAt, endedAt: null, status: 'open' },
  });
});

app.post('/api/cases/:caseId/runs/:runId/stop', auth, (req, res) => {
  ownedCase(req);
  const endedAt = nowIso();
  const updated = db.prepare(
    'UPDATE case_runs SET ended_at=? WHERE id=? AND case_id=? AND ended_at IS NULL',
  ).run(endedAt, req.params.runId, req.params.caseId).changes;
  if (!updated) throw new ApiError(404, 'Open phantom-test session was not found.');
  res.json({ run: { id: req.params.runId, endedAt, status: 'ended' } });
});

app.get('/api/cases/:caseId/research-report.pdf', auth, async (req, res, next) => {
  try {
    ownedCase(req);
    const caseRow = db.prepare('SELECT payload FROM surgical_cases WHERE id=?').get(req.params.caseId);
    const patientRow = db.prepare(
      'SELECT p.patient_code FROM patients p JOIN surgical_cases c ON c.patient_id=p.id WHERE c.id=?',
    ).get(req.params.caseId);
    const planRow = db.prepare(
      'SELECT payload,state,created_at,updated_at FROM case_plans WHERE case_id=?',
    ).get(req.params.caseId);
    const runRows = db.prepare(
      'SELECT id,started_at,ended_at FROM case_runs WHERE case_id=? ORDER BY started_at',
    ).all(req.params.caseId);
    const observationRows = db.prepare(
      'SELECT payload,metrics,source,measured_at FROM case_observation_history ' +
      'WHERE case_id=? ORDER BY measured_at',
    ).all(req.params.caseId);
    const plan = planRow
      ? { ...JSON.parse(planRow.payload), state: planRow.state, createdAt: planRow.created_at, updatedAt: planRow.updated_at }
      : null;
    const pdf = await sidecarRequest('/report', {
      method: 'POST',
      expect: 'bytes',
      body: {
        case: JSON.parse(caseRow.payload),
        patient: patientRow || {},
        plan,
        runs: runRows,
        observations: observationRows,
      },
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="dentalnav-research-report.pdf"');
    res.send(pdf);
  } catch (error) {
    next(error);
  }
});

// --- CBCT imaging (Python sidecar) --------------------------------------------
function latestCbctUpload(patientId) {
  return db.prepare(
    "SELECT stored_name,sha256 FROM media_uploads WHERE patient_id=? AND kind='cbct' " +
    'ORDER BY created_at DESC LIMIT 1',
  ).get(patientId);
}

function patientExists(patientId) {
  return db.prepare('SELECT 1 FROM patients WHERE id=?').get(patientId);
}

app.get('/api/patients/:patientId/cbct/series', auth, async (req, res, next) => {
  try {
    if (!patientExists(req.params.patientId)) throw new ApiError(404, 'Patient not found.');
    const upload = latestCbctUpload(req.params.patientId);
    if (!upload) throw new ApiError(404, 'No CBCT upload is attached to this patient.');
    const { series } = await sidecarRequest('/series', {
      method: 'POST',
      body: { path: path.join(UPLOAD_DIR, upload.stored_name) },
    });
    res.json({
      viewerStatus: 'research_slice_viewer',
      clinicalOutputsAvailable: false,
      series,
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/patients/:patientId/cbct/slices/:index', auth, async (req, res, next) => {
  try {
    if (!patientExists(req.params.patientId)) throw new ApiError(404, 'Patient not found.');
    const upload = latestCbctUpload(req.params.patientId);
    if (!upload) throw new ApiError(404, 'No CBCT upload is attached to this patient.');
    const index = Number(req.params.index);
    const image = await sidecarRequest(
      `/slice?path=${encodeURIComponent(path.join(UPLOAD_DIR, upload.stored_name))}&index=${index}`,
      { expect: 'bytes' },
    );
    res.setHeader('Content-Type', 'image/png');
    res.send(image);
  } catch (error) {
    next(error);
  }
});

app.get('/api/patients/:patientId/cbct/volume', auth, async (req, res, next) => {
  try {
    if (!patientExists(req.params.patientId)) throw new ApiError(404, 'Patient not found.');
    const upload = latestCbctUpload(req.params.patientId);
    if (!upload) throw new ApiError(404, 'No CBCT upload is attached to this patient.');
    const { metadata } = await sidecarRequest(
      `/volume?path=${encodeURIComponent(path.join(UPLOAD_DIR, upload.stored_name))}`,
    );
    res.json({
      viewerStatus: 'research_multiplanar_volume',
      clinicalOutputsAvailable: false,
      metadata,
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/patients/:patientId/cbct/volume/:plane/:index', auth, async (req, res, next) => {
  try {
    if (!patientExists(req.params.patientId)) throw new ApiError(404, 'Patient not found.');
    const upload = latestCbctUpload(req.params.patientId);
    if (!upload) throw new ApiError(404, 'No CBCT upload is attached to this patient.');
    const plane = req.params.plane;
    if (!['axial', 'coronal', 'sagittal'].includes(plane)) {
      throw new ApiError(400, 'Choose axial, coronal, or sagittal for the image plane.');
    }
    const index = Number(req.params.index);
    const image = await sidecarRequest(
      `/volume-slice?path=${encodeURIComponent(path.join(UPLOAD_DIR, upload.stored_name))}` +
      `&plane=${plane}&index=${index}`,
      { expect: 'bytes' },
    );
    res.setHeader('Content-Type', 'image/png');
    res.send(image);
  } catch (error) {
    next(error);
  }
});

app.get('/api/patients/:patientId/cbct/reconstruction', auth, (req, res) => {
  if (!patientExists(req.params.patientId)) throw new ApiError(404, 'Patient not found.');
  const upload = latestCbctUpload(req.params.patientId);
  if (!upload) throw new ApiError(404, 'No CBCT upload is attached to this patient.');
  const row = db.prepare(
    'SELECT * FROM patient_reconstructions WHERE patient_id=? AND source_sha256=? ' +
    'ORDER BY created_at DESC LIMIT 1',
  ).get(req.params.patientId, upload.sha256);
  res.json({
    reconstruction: row ? {
      id: row.id,
      threshold: row.threshold,
      metadata: JSON.parse(row.metadata),
      createdAt: row.created_at,
      meshUrl: `/api/patients/${req.params.patientId}/cbct/reconstruction/mesh`,
    } : null,
  });
});

app.get('/api/patients/:patientId/cbct/reconstruction/mesh', auth, (req, res) => {
  if (!patientExists(req.params.patientId)) throw new ApiError(404, 'Patient not found.');
  const upload = latestCbctUpload(req.params.patientId);
  if (!upload) throw new ApiError(404, 'No CBCT upload is attached to this patient.');
  const row = db.prepare(
    'SELECT * FROM patient_reconstructions WHERE patient_id=? AND source_sha256=? ' +
    'ORDER BY created_at DESC LIMIT 1',
  ).get(req.params.patientId, upload.sha256);
  if (!row) throw new ApiError(404, 'No saved surface exists for this upload.');
  const artifactPath = path.join(RECONSTRUCTION_DIR, row.artifact_name);
  if (!fs.existsSync(artifactPath)) {
    throw new ApiError(410, 'The saved surface artifact is missing; regenerate it.');
  }
  res.setHeader('Content-Type', 'application/vnd.ply');
  res.setHeader('Content-Disposition', 'attachment; filename="research-surface.ply"');
  fs.createReadStream(artifactPath).pipe(res);
});

app.post('/api/patients/:patientId/cbct/reconstruction', auth, async (req, res, next) => {
  try {
    if (!patientExists(req.params.patientId)) throw new ApiError(404, 'Patient not found.');
    const upload = latestCbctUpload(req.params.patientId);
    if (!upload) throw new ApiError(404, 'No CBCT upload is attached to this patient.');
    const threshold = req.body?.threshold;
    if (typeof threshold !== 'number' || !Number.isFinite(threshold)) {
      throw new ApiError(400, 'Surface threshold must be a finite numeric pixel value.');
    }
    const reconstructionId = 'recon-' + crypto.randomUUID().replaceAll('-', '');
    const artifactName = reconstructionId + '.ply';
    const { metadata } = await sidecarRequest('/surface', {
      method: 'POST',
      body: {
        path: path.join(UPLOAD_DIR, upload.stored_name),
        threshold,
        artifactName,
      },
    });
    const createdAt = nowIso();
    try {
      db.prepare(
        'INSERT INTO patient_reconstructions ' +
        '(id,patient_id,source_sha256,threshold,artifact_name,metadata,created_by,created_at) ' +
        'VALUES (?,?,?,?,?,?,?,?)',
      ).run(
        reconstructionId, req.params.patientId, upload.sha256, threshold,
        artifactName, JSON.stringify(metadata), req.doctor.id, createdAt,
      );
    } catch (error) {
      fs.rmSync(path.join(RECONSTRUCTION_DIR, artifactName), { force: true });
      throw error;
    }
    res.status(201).json({
      reconstruction: {
        id: reconstructionId,
        threshold,
        metadata,
        createdAt,
        meshUrl: `/api/patients/${req.params.patientId}/cbct/reconstruction/mesh`,
      },
    });
  } catch (error) {
    next(error);
  }
});

// --- Uploads -------------------------------------------------------------------
app.post('/api/patients/:patientId/cbct', auth, async (req, res, next) => {
  try {
    if (!patientExists(req.params.patientId)) throw new ApiError(404, 'Patient not found.');
    await storeUpload(req, res, req.doctor, req.params.patientId, null, 'cbct');
  } catch (error) {
    next(error);
  }
});

app.post('/api/cases/:caseId/video', auth, async (req, res, next) => {
  try {
    const caseRow = db.prepare('SELECT patient_id FROM surgical_cases WHERE id=?').get(req.params.caseId);
    if (!caseRow) throw new ApiError(404, 'Surgical case not found.');
    await storeUpload(req, res, req.doctor, caseRow.patient_id, req.params.caseId, 'video');
  } catch (error) {
    next(error);
  }
});

app.get('/api/patients/:patientId/cbct', auth, (req, res) => {
  if (!patientExists(req.params.patientId)) throw new ApiError(404, 'Patient not found.');
  const media = db.prepare(
    "SELECT original_name,content_type,byte_length,sha256,processing_status,created_at " +
    "FROM media_uploads WHERE patient_id=? AND kind='cbct' ORDER BY created_at DESC",
  ).all(req.params.patientId);
  res.json({ uploads: media });
});

app.delete('/api/auth/sessions', auth, (req, res) => {
  db.prepare('DELETE FROM auth_sessions WHERE expires_at<=?')
    .run(Math.floor(Date.now() / 1000));
  res.json({ ok: true });
});

// --- Built frontend (production) ---------------------------------------------
const distDir = path.resolve(__dirname, '..', '..', 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api\/).*/, (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// --- Errors / 404 ---------------------------------------------------------------
app.use((req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  if (error instanceof ApiError) {
    return res.status(error.status).json({ error: error.message });
  }
  if (error?.type === 'entity.too.large' || error?.status === 413) {
    return res.status(413).json({ error: 'Request body is too large.' });
  }
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      (error?.message || '').toLowerCase().includes('unique')) {
    return res.status(409).json({ error: 'Email, license number, patient code, or case number already exists.' });
  }
  if (error?.code?.startsWith('SQLITE_CONSTRAINT')) {
    return res.status(400).json({ error: 'A database validation constraint rejected this record.' });
  }
  console.error('Unhandled API error:', error);
  res.status(500).json({ error: 'Internal server error.' });
});

const server = app.listen(PORT, HOST, () => {
  ensureSidecar().catch(error => {
    console.error(`Imaging sidecar unavailable: ${error.message}`);
  });
  console.log(`Dental navigation API listening on http://${HOST}:${PORT}`);
});

function shutdown() {
  shutdownSidecar();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

export { app, db };
