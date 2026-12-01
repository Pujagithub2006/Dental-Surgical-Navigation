import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = 8917;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dentalnav-test-'));

let serverProcess;
let token = '';
let doctor = null;
let patient = null;
let caseConfig = null;

async function api(route, { method = 'GET', body, headers = {}, raw = false } = {}) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (raw) return response;
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}

const doctorPayload = {
  name: 'Test Doctor',
  email: 'doctor@example.com',
  password: 'correct horse battery',
  licenseNumber: 'LIC-12345',
  specialization: 'Implantologist',
  yearsExperience: 7,
  assignedRoom: 'OR-1',
};

before(async () => {
  serverProcess = spawn('node', [path.join(ROOT, 'server', 'node', 'index.js')], {
    env: {
      ...process.env,
      NAVIGATION_DATA_DIR: dataDir,
      NAVIGATION_PORT: String(PORT),
      NAVIGATION_SIDECAR_PORT: '8918',
      NAVIGATION_SIDECAR_TOKEN: 'test-sidecar-token',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  serverProcess.stderr.on('data', chunk => process.stderr.write(`[server] ${chunk}`));

  const deadline = Date.now() + 15000;
  for (;;) {
    try {
      const response = await fetch(`${BASE}/api/status`);
      if (response.ok) break;
    } catch {
      // retry
    }
    if (Date.now() > deadline) throw new Error('Test server did not start.');
    await new Promise(resolve => setTimeout(resolve, 200));
  }
});

after(async () => {
  serverProcess?.kill();
  await new Promise(resolve => setTimeout(resolve, 800));
  try {
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    // Temp files may linger on Windows if a handle is still closing; harmless.
  }
});

test('status reports setup required on empty database', async () => {
  const { status, payload } = await api('/api/status');
  assert.equal(status, 200);
  assert.equal(payload.setupRequired, true);
});

test('first-run setup creates doctor and session', async () => {
  const { status, payload } = await api('/api/auth/setup', {
    method: 'POST', body: doctorPayload,
  });
  assert.equal(status, 201);
  assert.ok(payload.token);
  assert.equal(payload.doctor.email, 'doctor@example.com');
  token = payload.token;
  doctor = payload.doctor;
});

test('setup cannot run twice', async () => {
  const { status } = await api('/api/auth/setup', {
    method: 'POST',
    body: { ...doctorPayload, email: 'other@example.com' },
  });
  assert.equal(status, 409);
});

test('login succeeds with valid credentials and fails otherwise', async () => {
  const bad = await api('/api/auth/login', {
    method: 'POST', body: { email: 'doctor@example.com', password: 'wrong-password!' },
  });
  assert.equal(bad.status, 401);

  const good = await api('/api/auth/login', {
    method: 'POST', body: { email: 'DOCTOR@example.com', password: 'correct horse battery' },
  });
  assert.equal(good.status, 200);
  assert.ok(good.payload.token);
});

test('protected routes require a valid session', async () => {
  const { status } = await api('/api/auth/me', { headers: { Authorization: 'Bearer invalid' } });
  assert.equal(status, 401);
});

test('auth/me returns the signed-in doctor', async () => {
  const { status, payload } = await api('/api/auth/me');
  assert.equal(status, 200);
  assert.equal(payload.doctor.id, doctor.id);
});

test('clinic settings round-trip', async () => {
  const clinic = {
    clinicName: 'Test Clinic',
    registrationNumber: 'REG-1',
    regulatoryBody: 'Dental Board',
    location: {
      address: '1 Test St', city: 'Testville', state: 'TS', postalCode: '00000',
      country: 'Testland', orSuitesCount: 2,
    },
    contact: {
      phone: '555-0100', emergencyLine: '555-0111',
      email: 'clinic@example.com', website: 'https://example.com',
    },
    adminAccount: {
      adminName: 'Admin User', workEmail: 'admin@example.com',
      securityClearance: 'Level 3 (Surgical Director)', role: '', twoFactorEnabled: false,
    },
    setupCompleted: true,
  };
  const saved = await api('/api/clinic', { method: 'POST', body: clinic });
  assert.equal(saved.status, 200);
  const loaded = await api('/api/clinic');
  assert.equal(loaded.payload.clinic.clinicName, 'Test Clinic');
});

test('navigation capabilities report not configured', async () => {
  const { status, payload } = await api('/api/navigation/capabilities');
  assert.equal(status, 200);
  assert.equal(payload.clinicalNavigationAvailable, false);
  assert.equal(payload.capabilities.cbctSegmentation.status, 'not_configured');
});

test('patient creation validates and persists', async () => {
  const bad = await api('/api/patients', {
    method: 'POST',
    body: { id: 'p1', patientCode: 'PT-1', name: 'A', age: 30, gender: 'Male' },
  });
  assert.equal(bad.status, 400);

  const { status, payload } = await api('/api/patients', {
    method: 'POST',
    body: {
      id: 'patient-1',
      patientCode: 'PT-2026-0001',
      name: 'Jane Doe',
      age: 42,
      gender: 'Female',
      medicalHistory: ['Hypertension'],
      allergies: ['Penicillin'],
      previousProcedures: ['Cleaning'],
      cbctReportText: 'No acute findings.',
    },
  });
  assert.equal(status, 201);
  patient = payload.patient;
  assert.equal(patient.patientCode, 'PT-2026-0001');
});

test('case creation validates surgery type and teeth', async () => {
  const badTeeth = await api('/api/cases', {
    method: 'POST',
    body: {
      id: 'case-x', caseNumber: 'C-1', patientId: patient.id, doctorId: doctor.id,
      surgeryType: 'Implant Placement', targetTeeth: [99], anatomy: {},
    },
  });
  assert.equal(badTeeth.status, 400);

  const { status, payload } = await api('/api/cases', {
    method: 'POST',
    body: {
      id: 'case-1',
      caseNumber: 'CASE-2026-001',
      patientId: patient.id,
      doctorId: doctor.id,
      surgeryType: 'Implant Placement',
      surgicalStage: 'Drilling / Osteotomy',
      anatomicalRegion: 'Mandible (Lower Jaw)',
      targetTeeth: [36],
      quadrant: 'Lower Left (Q3)',
      anatomy: { boneDensity: 'D2 (Thick Porous Cortical)', boneShape: 'Type A (Abundant)', nerveLocation: '', rootStructure: '', sinusPosition: '', existingConditions: [] },
      instrument: { type: 'Surgical Drill', model: 'Test drill', diameterMm: 2, lengthMm: 30, rpmLimit: 800, torqueLimitNcm: 35, opticalTrackerCalibrated: false, irrigationRateMlMin: 50 },
      riskStructures: [],
      navigationMode: 'research',
    },
  });
  assert.equal(status, 201);
  caseConfig = payload.case;
  assert.equal(caseConfig.surgeryType, 'Implant Placement');
});

test('plan lifecycle: save, approve, run, observe', async () => {
  const planInput = {
    entryPointMm: [10, 20, 30],
    targetPointMm: [12, 22, 45],
    implantDiameterMm: 4.2,
    configuredToleranceMm: 1.5,
    checkpointCount: 3,
  };
  const saved = await api(`/api/cases/${caseConfig.id}/plan`, {
    method: 'POST', body: planInput,
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.payload.plan.state, 'draft');
  assert.equal(saved.payload.plan.checkpoints.length, 3);
  assert.ok(Math.abs(saved.payload.plan.plannedLengthMm - Math.hypot(2, 2, 15)) < 1e-6);

  const runBeforeApprove = await api(`/api/cases/${caseConfig.id}/runs`, { method: 'POST', body: {} });
  assert.equal(runBeforeApprove.status, 409);

  const approved = await api(`/api/cases/${caseConfig.id}/plan/approve`, { method: 'POST', body: {} });
  assert.equal(approved.status, 200);
  assert.equal(approved.payload.plan.state, 'approved_for_phantom_testing');

  const started = await api(`/api/cases/${caseConfig.id}/runs`, { method: 'POST', body: {} });
  assert.equal(started.status, 201);
  const runId = started.payload.run.id;

  const duplicate = await api(`/api/cases/${caseConfig.id}/runs`, { method: 'POST', body: {} });
  assert.equal(duplicate.status, 409);

  const observation = await api(`/api/cases/${caseConfig.id}/observation`, {
    method: 'POST',
    body: {
      observedEntryPointMm: [10.1, 20.1, 30],
      observedTipPointMm: [12.1, 22.1, 45],
    },
  });
  assert.equal(observation.status, 200);
  assert.equal(observation.payload.observation.metrics.comparisonStatus, 'within_user_configured_tolerance');
  assert.ok(observation.payload.observation.metrics.projectedPathFraction > 0.9);

  const stopped = await api(`/api/cases/${caseConfig.id}/runs/${runId}/stop`, { method: 'POST', body: {} });
  assert.equal(stopped.status, 200);
  assert.equal(stopped.payload.run.status, 'ended');

  const runs = await api(`/api/cases/${caseConfig.id}/runs`);
  assert.equal(runs.payload.runs.length, 1);
});

test('editing a plan resets approval and clears observation', async () => {
  const resaved = await api(`/api/cases/${caseConfig.id}/plan`, {
    method: 'POST',
    body: {
      entryPointMm: [10, 20, 30],
      targetPointMm: [12, 22, 45],
      implantDiameterMm: 4.2,
      configuredToleranceMm: 1.5,
      checkpointCount: 2,
    },
  });
  assert.equal(resaved.payload.plan.state, 'draft');
  const observation = await api(`/api/cases/${caseConfig.id}/observation`);
  assert.equal(observation.payload.observation, null);
});

test('document upload stores file and metadata', async () => {
  const response = await fetch(`${BASE}/api/patients/${patient.id}/cbct`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'text/plain',
      'X-File-Name': encodeURIComponent('notes.txt'),
    },
    body: 'cbct report notes',
  });
  assert.equal(response.status, 201);
  const { upload } = await response.json();
  assert.equal(upload.fileName, 'notes.txt');
  assert.equal(upload.kind, 'cbct');

  const list = await api(`/api/patients/${patient.id}/cbct`);
  assert.equal(list.status, 200);
  assert.ok(list.payload.uploads.length >= 1);
});

test('video upload accepts video content type', async () => {
  const response = await fetch(`${BASE}/api/cases/${caseConfig.id}/video`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'video/webm',
      'X-File-Name': encodeURIComponent('surgery.webm'),
    },
    body: Buffer.from('fake-webm-bytes'),
  });
  assert.equal(response.status, 201);
});

test('upload rejects disallowed extension', async () => {
  const response = await fetch(`${BASE}/api/patients/${patient.id}/cbct`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent('evil.exe'),
    },
    body: 'MZ',
  });
  assert.equal(response.status, 415);
});

test('CBCT DICOM upload flows through Node API to Python imaging sidecar', async () => {
  const zipPath = path.join(dataDir, 'synthetic-series.zip');
  const make = spawn('python', [path.join(ROOT, 'tests', 'make_cbct_zip.py'), zipPath], {
    stdio: 'inherit',
  });
  await new Promise((resolve, reject) => {
    make.on('exit', code => code === 0 ? resolve() : reject(new Error(`DICOM fixture failed (${code})`)));
  });

  const zipBytes = fs.readFileSync(zipPath);
  const upload = await fetch(`${BASE}/api/patients/${patient.id}/cbct`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/zip',
      'X-File-Name': encodeURIComponent('synthetic-series.zip'),
    },
    body: zipBytes,
  });
  assert.equal(upload.status, 201);

  const series = await api(`/api/patients/${patient.id}/cbct/series`);
  assert.equal(series.status, 200);
  assert.equal(series.payload.series.sliceCount, 3);

  const volume = await api(`/api/patients/${patient.id}/cbct/volume`);
  assert.equal(volume.status, 200);
  assert.deepEqual(volume.payload.metadata.shape, [3, 4, 5]);

  const slice = await fetch(`${BASE}/api/patients/${patient.id}/cbct/volume/axial/1`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(slice.status, 200);
  assert.equal(slice.headers.get('content-type'), 'image/png');
});

test('cross-origin requests are rejected', async () => {
  const response = await fetch(`${BASE}/api/status`, {
    headers: { Origin: 'https://evil.example.com' },
  });
  assert.equal(response.status, 403);
});

test('lists return persisted records', async () => {
  const doctors = await api('/api/doctors');
  assert.ok(doctors.payload.doctors.some(d => d.id === doctor.id));
  const patients = await api('/api/patients');
  assert.ok(patients.payload.patients.some(p => p.id === patient.id));
  const cases = await api('/api/cases');
  assert.ok(cases.payload.cases.some(c => c.id === caseConfig.id));
});

test('imaging sidecar requires its token and reports health', async () => {
  const deadline = Date.now() + 15000;
  let health;
  for (;;) {
    try {
      health = await fetch('http://127.0.0.1:8918/health', {
        headers: { 'X-Sidecar-Token': 'test-sidecar-token' },
      });
      if (health.ok) break;
    } catch {
      // sidecar still starting
    }
    if (Date.now() > deadline) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.equal(health?.status, 200);
  const denied = await fetch('http://127.0.0.1:8918/health', {
    headers: { 'X-Sidecar-Token': 'wrong' },
  });
  assert.equal(denied.status, 401);
});

test('logout invalidates the session', async () => {
  const out = await api('/api/auth/logout', { method: 'POST', body: {} });
  assert.equal(out.status, 200);
  const me = await api('/api/auth/me');
  assert.equal(me.status, 401);
});
