import type { ClinicSetup, DoctorProfile, NavigationCapabilities, PatientProfile, SurgicalCaseConfig } from './types';

const TOKEN_KEY = 'dental-navigation-session';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export const getSessionToken = () => window.localStorage.getItem(TOKEN_KEY);

export const setSessionToken = (token: string | null) => {
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
};

async function requestBlob(path: string): Promise<Blob> {
  const headers = new Headers();
  const token = getSessionToken();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const response = await fetch(path, { headers });
  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { error?: string };
    throw new ApiError(result.error || `Request failed (${response.status}).`, response.status);
  }
  return response.blob();
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const token = getSessionToken();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  if (options.body && !(options.body instanceof Blob) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, { ...options, headers });
  const result = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new ApiError(result.error || `Request failed (${response.status}).`, response.status);
  return result;
}

export const api = {
  status: () => request<{ setupRequired: boolean }>('/api/status'),
  setup: (data: DoctorRegistration) => request<AuthResponse>('/api/auth/setup', { method: 'POST', body: JSON.stringify(data) }),
  login: (email: string, password: string) => request<AuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<{ doctor: DoctorProfile }>('/api/auth/me'),
  clinic: () => request<{ clinic: ClinicSetup | null }>('/api/clinic'),
  saveClinic: (clinic: ClinicSetup) => request<{ clinic: ClinicSetup }>('/api/clinic', {
    method: 'POST',
    body: JSON.stringify(clinic),
  }),
  navigationCapabilities: () => request<{
    clinicalNavigationAvailable: false;
    capabilities: NavigationCapabilities;
  }>('/api/navigation/capabilities'),
  cbctSeries: (patientId: string) => request<{
    viewerStatus: 'research_slice_viewer';
    clinicalOutputsAvailable: false;
    series: {
      sliceCount: number;
      rows: number;
      columns: number;
      pixelSpacingMm: number[] | null;
      sliceSpacingMm: number | null;
      modality: string;
      seriesOf: string;
    };
  }>(`/api/patients/${encodeURIComponent(patientId)}/cbct/series`),
  cbctVolume: (patientId: string) => request<{
    viewerStatus: 'research_multiplanar_volume';
    clinicalOutputsAvailable: false;
    metadata: {
      shape: [number, number, number];
      spacingMm: [number, number, number];
      originPatientMm: [number, number, number];
      directionPatient: number[][];
      valueRange: [number, number];
      valueUnits: string;
    };
  }>(`/api/patients/${encodeURIComponent(patientId)}/cbct/volume`),
  cbctVolumeSlice: (patientId: string, plane: 'axial' | 'coronal' | 'sagittal', index: number) =>
    requestBlob(`/api/patients/${encodeURIComponent(patientId)}/cbct/volume/${plane}/${index}`),
  createCbctSurface: (patientId: string, threshold: number) =>
    request<{
      reconstruction: {
        id: string;
        threshold: number;
        metadata: Record<string, unknown> & {
          vertexCount: number;
          triangleCount: number;
          surfaceMeaning: string;
        };
        createdAt: string;
        meshUrl: string;
      };
    }>(`/api/patients/${encodeURIComponent(patientId)}/cbct/reconstruction`, {
      method: 'POST',
      body: JSON.stringify({ threshold }),
    }),
  cbctSurfaceInfo: (patientId: string) => request<{
    reconstruction: {
      id: string;
      threshold: number;
      metadata: Record<string, unknown> & {
        vertexCount: number;
        triangleCount: number;
        surfaceMeaning: string;
      };
      createdAt: string;
      meshUrl: string;
    } | null;
  }>(`/api/patients/${encodeURIComponent(patientId)}/cbct/reconstruction`),
  cbctSurfaceMesh: (patientId: string) =>
    requestBlob(`/api/patients/${encodeURIComponent(patientId)}/cbct/reconstruction/mesh`),
  cameraCalibration: () => request<{ calibration: CameraCalibration | null }>('/api/cameras/calibration'),
  calibrateCamera: (calibration: CameraCalibrationInput) =>
    request<{ calibration: CameraCalibration; clinicalOutputsAvailable: false }>('/api/cameras/calibration', {
      method: 'POST',
      body: JSON.stringify(calibration),
    }),
  observeCameraMarkers: (observation: CameraMarkerInput) =>
    request<{ observation: CameraMarkerObservation }>('/api/cameras/marker-observations', {
      method: 'POST',
      body: JSON.stringify(observation),
    }),
  cbctSlice: (patientId: string, index: number) =>
    requestBlob(`/api/patients/${encodeURIComponent(patientId)}/cbct/slices/${index}`),
  doctors: () => request<{ doctors: DoctorProfile[] }>('/api/doctors'),
  addDoctor: (data: DoctorRegistration) => request<{ doctor: DoctorProfile }>('/api/doctors', { method: 'POST', body: JSON.stringify(data) }),
  patients: () => request<{ patients: PatientProfile[] }>('/api/patients'),
  addPatient: (patient: PatientProfile) => request<{ patient: PatientProfile }>('/api/patients', { method: 'POST', body: JSON.stringify(patient) }),
  cases: () => request<{ cases: SurgicalCaseConfig[] }>('/api/cases'),
  addCase: (caseConfig: SurgicalCaseConfig) => request<{ case: SurgicalCaseConfig }>('/api/cases', { method: 'POST', body: JSON.stringify(caseConfig) }),
  casePlan: (caseId: string) => request<{ plan: ResearchPlan | null }>(`/api/cases/${encodeURIComponent(caseId)}/plan`),
  saveCasePlan: (caseId: string, plan: ResearchPlanInput) =>
    request<{ plan: ResearchPlan }>(`/api/cases/${encodeURIComponent(caseId)}/plan`, {
      method: 'POST',
      body: JSON.stringify(plan),
    }),
  approveCasePlan: (caseId: string) =>
    request<{ plan: ResearchPlan }>(`/api/cases/${encodeURIComponent(caseId)}/plan/approve`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  caseObservation: (caseId: string) =>
    request<{ observation: ResearchObservation | null }>(`/api/cases/${encodeURIComponent(caseId)}/observation`),
  saveCaseObservation: (caseId: string, coordinates: PhantomObservationInput) =>
    request<{ observation: ResearchObservation }>(`/api/cases/${encodeURIComponent(caseId)}/observation`, {
      method: 'POST',
      body: JSON.stringify(coordinates),
    }),
  caseRuns: (caseId: string) =>
    request<{ runs: CaseRun[] }>(`/api/cases/${encodeURIComponent(caseId)}/runs`),
  startCaseRun: (caseId: string) =>
    request<{ run: CaseRun }>(`/api/cases/${encodeURIComponent(caseId)}/runs`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  stopCaseRun: (caseId: string, runId: string) =>
    request<{ run: CaseRun }>(`/api/cases/${encodeURIComponent(caseId)}/runs/${encodeURIComponent(runId)}/stop`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  caseResearchReport: (caseId: string) =>
    requestBlob(`/api/cases/${encodeURIComponent(caseId)}/research-report.pdf`),
  uploadCbct: (patientId: string, file: File) => upload(`/api/patients/${encodeURIComponent(patientId)}/cbct`, file),
  uploadVideo: (caseId: string, file: File) => upload(`/api/cases/${encodeURIComponent(caseId)}/video`, file),
};

async function upload(path: string, file: File) {
  const token = getSessionToken();
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  });
  const result = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new ApiError(result.error || `Upload failed (${response.status}).`, response.status);
  return result;
}

export interface DoctorRegistration {
  name: string;
  email: string;
  password: string;
  licenseNumber: string;
  specialization: DoctorProfile['specialization'];
  yearsExperience: number;
  assignedRoom: string;
  avatarUrl?: string;
}

export interface AuthResponse {
  token: string;
  doctor: DoctorProfile;
}

export interface ResearchPlanInput {
  entryPointMm: [number, number, number];
  targetPointMm: [number, number, number];
  implantDiameterMm: number;
  configuredToleranceMm: number;
  checkpointCount: number;
}

export interface ResearchPlan extends ResearchPlanInput {
  coordinateFrame: string;
  axisUnitVectorLps: [number, number, number];
  plannedLengthMm: number;
  checkpoints: Array<{
    index: number;
    fraction: number;
    pointMm: [number, number, number];
  }>;
  provenance: string;
  state: 'draft' | 'approved_for_phantom_testing';
  createdAt: string;
  updatedAt: string;
}

export interface PhantomObservationInput {
  observedEntryPointMm: [number, number, number];
  observedTipPointMm: [number, number, number];
}

export interface ResearchObservation {
  coordinates: PhantomObservationInput;
  metrics: {
    observedAxisLengthMm: number;
    entryPointDifferenceMm: number;
    angularDeviationDeg: number;
    terminalLateralDifferenceAtPlannedLengthMm: number;
    observedLengthMinusPlannedLengthMm: number;
    projectedPathFraction: number;
    checkpointsProjectedPast: number;
    configuredToleranceMm: number;
    comparisonStatus: 'within_user_configured_tolerance' | 'exceeds_user_configured_tolerance';
    measurementSource: string;
    limitation: string;
  };
  source: string;
  measuredAt: string;
}

export interface CameraCalibrationInput {
  frames: string[];
  checkerboardColumns: number;
  checkerboardRows: number;
  squareSizeMm: number;
}

export interface CameraCalibration {
  id: string;
  checkerboardInnerCorners: [number, number];
  checkerboardSquareSizeMm: number;
  imageWidth: number;
  imageHeight: number;
  cameraMatrix: number[][];
  distortionCoefficients: number[];
  rmsReprojectionErrorPx: number;
  validViewCount: number;
  rejectedViewCount: number;
  method: string;
  limitations: string;
  createdAt: string;
}

export interface CameraMarkerInput {
  frame: string;
  markerA: { lower: number[]; upper: number[] };
  markerB: { lower: number[]; upper: number[] };
  minimumAreaPx: number;
}

export interface CameraMarkerObservation {
  status: 'both_markers_found' | 'marker_missing';
  imageSizePx: [number, number];
  markers: Array<{
    name: string;
    found: boolean;
    centroidPx?: [number, number];
    boundingBoxPx?: [number, number, number, number];
    contourAreaPx?: number;
    candidateCount?: number;
  }>;
  markerAxis?: {
    angleDegInImagePlane: number;
    separationPx: number;
    midpointPx: [number, number];
  };
  measurementType: string;
  clinicalOutputsAvailable: false;
  depthMm: null;
  registeredPatientPointMm: null;
  limitation: string;
  lensDistortionCorrected: boolean;
  calibrationId: string | null;
}

export interface CaseRun {
  id: string;
  startedAt?: string;
  endedAt: string | null;
  status: 'open' | 'ended';
}
