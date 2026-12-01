import React, { useState } from 'react';
import { 
  Users, 
  Plus, 
  ArrowLeft, 
  AlertTriangle, 
  CheckCircle2, 
  Clock, 
  HeartPulse, 
  FileBox, 
  PlusCircle,
  Scan,
  ShieldAlert,
  ArrowRight
} from 'lucide-react';
import { PatientProfile } from '../../types';

interface PatientSetupStepProps {
  patients: PatientProfile[];
  onCreatePatient: (patient: PatientProfile, cbctFile?: File) => Promise<PatientProfile>;
  onUploadCbct: (patientId: string, file: File) => Promise<PatientProfile>;
  selectedPatientId: string;
  onSelectPatient: (patient: PatientProfile) => void;
  onCreateNewCase: (patient: PatientProfile) => void;
  onBack: () => void;
}

export const PatientSetupStep: React.FC<PatientSetupStepProps> = ({
  patients,
  onCreatePatient,
  onUploadCbct,
  selectedPatientId,
  onSelectPatient,
  onCreateNewCase,
  onBack,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [cbctFile, setCbctFile] = useState<File>();
  const [cbctReportText, setCbctReportText] = useState('');
  const [uploadingPatientId, setUploadingPatientId] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploadErrorPatientId, setUploadErrorPatientId] = useState('');

  // New patient state
  const [name, setName] = useState('');
  const [age, setAge] = useState<number | ''>('');
  const [gender, setGender] = useState<PatientProfile['gender'] | ''>('');
  const [patientCode, setPatientCode] = useState('');
  const [medicalConditionInput, setMedicalConditionInput] = useState('');
  const [medicalHistory, setMedicalHistory] = useState<string[]>([]);
  const [allergyInput, setAllergyInput] = useState('');
  const [allergies, setAllergies] = useState<string[]>([]);
  const [previousProcedureInput, setPreviousProcedureInput] = useState('');
  const [previousProcedures, setPreviousProcedures] = useState<string[]>([]);

  const handleAddCondition = () => {
    if (medicalConditionInput.trim()) {
      setMedicalHistory([...medicalHistory, medicalConditionInput.trim()]);
      setMedicalConditionInput('');
    }
  };

  const handleRemoveCondition = (index: number) => {
    setMedicalHistory(medicalHistory.filter((_, i) => i !== index));
  };

  const handleAddProcedure = () => {
    if (previousProcedureInput.trim()) {
      setPreviousProcedures([...previousProcedures, previousProcedureInput.trim()]);
      setPreviousProcedureInput('');
    }
  };

  const handleRemoveProcedure = (index: number) => {
    setPreviousProcedures(previousProcedures.filter((_, i) => i !== index));
  };

  const handleSavePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !patientCode.trim() || age === '' || !gender) return;

    const newPatient: PatientProfile = {
      id: `pat-${crypto.randomUUID()}`,
      patientCode,
      name,
      age,
      gender,
      medicalHistory: [...medicalHistory],
      allergies: [...allergies],
      previousProcedures: [...previousProcedures],
      cbctReportText,
      cbctScanDate: '',
      cbctScanResolution: 'Not provided',
      cbctScanStatus: cbctFile ? 'Pending Segmentation' : 'Required',
      riskCategory: 'Not assessed',
    };

    setSaving(true);
    setFormError('');
    try {
      const savedPatient = await onCreatePatient(newPatient, cbctFile);
      onSelectPatient(savedPatient);
      setShowAddForm(false);
      setName('');
      setPatientCode('');
      setMedicalHistory([]);
      setAllergies([]);
      setPreviousProcedures([]);
      setCbctFile(undefined);
      setCbctReportText('');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not save patient.');
    } finally {
      setSaving(false);
    }
  };

  const currentSelectedPatient = patients.find(p => p.id === selectedPatientId) || patients[0];

  return (
    <div style={{ maxWidth: '960px', margin: '0 auto' }}>
      <div style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <span className="badge-status badge-cyan">Hierarchy Level 3</span>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>• Patient Demographics & CBCT Diagnostics</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ fontSize: '1.75rem', fontWeight: 800 }}>Patient Profile Management</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginTop: '4px' }}>
              Store patient details and CBCT files. This app does not segment imaging or derive anatomy measurements.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="btn-secondary"
              style={{ fontSize: '0.85rem' }}
            >
              <Plus size={16} />
              <span>{showAddForm ? 'Close Form' : 'Register New Patient'}</span>
            </button>

            {currentSelectedPatient && (
              <button
                onClick={() => onCreateNewCase(currentSelectedPatient)}
                className="btn-primary"
                style={{ fontSize: '0.875rem' }}
              >
                <PlusCircle size={17} />
                <span>Create New Surgical Case</span>
              </button>
            )}
          </div>
        </div>

      </div>

      {/* Add New Patient Form Modal / Accordion */}
      {showAddForm && (
        <div className="medical-card" style={{ padding: '24px', marginBottom: '24px', border: '2px solid var(--accent-cyan)', background: 'rgba(255, 255, 255, 0.95)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
            <Users size={20} color="var(--accent-cyan)" />
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Register Patient Profile</h3>
          </div>

          <form onSubmit={handleSavePatient}>
            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr 1fr', gap: '16px', marginBottom: '16px' }}>
              <div>
                <label className="form-label">Patient ID *</label>
                <input
                  type="text"
                  className="form-input font-mono-telemetry"
                  required
                  value={patientCode}
                  onChange={e => setPatientCode(e.target.value)}
                />
              </div>

              <div>
                <label className="form-label">Patient Full Name *</label>
                <input
                  type="text"
                  className="form-input"
                  required
                  placeholder="e.g. Robert Hastings"
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
              </div>

              <div>
                <label className="form-label">Age *</label>
                <input
                  type="number"
                  min="0"
                  max="120"
                  className="form-input font-mono-telemetry"
                  required
                  value={age}
                  onChange={e => setAge(e.target.value === '' ? '' : parseInt(e.target.value))}
                />
              </div>

              <div>
                <label className="form-label">Gender *</label>
                <select
                  className="form-input"
                  value={gender}
                  required
                  onChange={e => setGender(e.target.value as PatientProfile['gender'] | '')}
                >
                  <option value="">Select…</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            {/* Medical History Tags */}
            <div style={{ marginBottom: '16px' }}>
              <label className="form-label">Medical History / Systemic Conditions</label>
              <div style={{ display: 'flex', gap: '10px', marginBottom: '8px' }}>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Type II Diabetes, Hypertension, Bisphosphonates, Anticoagulants"
                  value={medicalConditionInput}
                  onChange={e => setMedicalConditionInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddCondition(); } }}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleAddCondition}
                >
                  Add Condition
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {medicalHistory.map((cond, idx) => (
                  <span
                    key={idx}
                    className="badge-status badge-amber"
                    style={{ cursor: 'pointer' }}
                    onClick={() => handleRemoveCondition(idx)}
                    title="Click to remove"
                  >
                    <AlertTriangle size={12} /> {cond} ✕
                  </span>
                ))}
              </div>
            </div>

            {/* Previous Procedures */}
            <div style={{ marginBottom: '20px' }}>
              <label className="form-label">Previous Dental / Surgical Procedures</label>
              <div style={{ display: 'flex', gap: '10px', marginBottom: '8px' }}>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Ridge Augmentation #19, Sinus Lift, Apicoectomy"
                  value={previousProcedureInput}
                  onChange={e => setPreviousProcedureInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddProcedure(); } }}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleAddProcedure}
                >
                  Add Procedure
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {previousProcedures.map((proc, idx) => (
                  <span
                    key={idx}
                    className="badge-status badge-cyan"
                    style={{ cursor: 'pointer' }}
                    onClick={() => handleRemoveProcedure(idx)}
                    title="Click to remove"
                  >
                    <Clock size={12} /> {proc} ✕
                  </span>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label className="form-label">Allergies / Adverse Reactions</label>
              <div style={{ display: 'flex', gap: '10px', marginBottom: '8px' }}>
                <input
                  type="text"
                  className="form-input"
                  placeholder="Enter reported allergy or reaction"
                  value={allergyInput}
                  onChange={e => setAllergyInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && allergyInput.trim()) {
                      e.preventDefault();
                      setAllergies([...allergies, allergyInput.trim()]);
                      setAllergyInput('');
                    }
                  }}
                />
                <button type="button" className="btn-secondary" onClick={() => {
                  if (allergyInput.trim()) {
                    setAllergies([...allergies, allergyInput.trim()]);
                    setAllergyInput('');
                  }
                }}>Add Allergy</button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {allergies.map((allergy, index) => (
                  <span key={index} className="badge-status badge-rose" onClick={() => setAllergies(allergies.filter((_, itemIndex) => itemIndex !== index))} title="Click to remove">
                    {allergy} ✕
                  </span>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label className="form-label">CBCT scan or radiology report (DICOM, ZIP, PDF, NIfTI, or text)</label>
              <input
                type="file"
                className="form-input"
                accept=".dcm,.dicom,.zip,.pdf,.txt,.nii,.nii.gz"
                onChange={event => setCbctFile(event.currentTarget.files?.[0])}
              />
              {cbctFile && <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{cbctFile.name} · a single DICOM image or one-series DICOM ZIP can be reviewed as source slices; segmentation and anatomy analysis are unavailable.</p>}
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label className="form-label">CBCT report text / clinician-entered findings</label>
              <textarea
                className="form-input"
                rows={4}
                maxLength={100000}
                value={cbctReportText}
                onChange={event => setCbctReportText(event.target.value)}
                placeholder="Paste report text or enter findings. The app stores this text; it does not interpret it or derive measurements."
              />
            </div>

            {formError && <p role="alert" style={{ color: 'var(--accent-rose)' }}>{formError}</p>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowAddForm(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={saving}
              >
                {saving ? 'Saving patient…' : 'Register Patient & Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Patient Cards Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(440px, 1fr))', gap: '16px', marginBottom: '32px' }}>
        {patients.map(patient => {
          const isSelected = selectedPatientId === patient.id;
          return (
            <div
              key={patient.id}
              onClick={() => onSelectPatient(patient)}
              className={`medical-card ${isSelected ? 'medical-card-selected' : ''}`}
              style={{ padding: '20px', cursor: 'pointer', position: 'relative' }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '12px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="font-mono-telemetry" style={{ 
                      fontSize: '0.75rem', 
                      background: 'rgba(2, 132, 199, 0.1)', 
                      color: 'var(--accent-cyan)', 
                      padding: '2px 8px', 
                      borderRadius: '4px',
                      fontWeight: 700 
                    }}>
                      {patient.patientCode}
                    </span>
                    <span className={`badge-status ${patient.riskCategory === 'High Risk' ? 'badge-rose' : patient.riskCategory === 'Moderate Risk' ? 'badge-amber' : patient.riskCategory === 'Not assessed' ? 'badge-cyan' : 'badge-emerald'}`}>
                      {patient.riskCategory}
                    </span>
                  </div>

                  <h3 style={{ fontSize: '1.15rem', fontWeight: 800, marginTop: '6px' }}>
                    {patient.name}
                  </h3>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {patient.age} years old • {patient.gender}
                  </p>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <span style={{ 
                    fontSize: '0.7rem', 
                    color: patient.cbctScanStatus === 'Required' ? 'var(--accent-amber)' : 'var(--text-muted)',
                    fontWeight: 700, 
                    display: 'flex', 
                    alignItems: 'center', 
                    gap: '4px', 
                    justifyContent: 'flex-end' 
                  }}>
                    <Scan size={14} />
                    {patient.cbctScanStatus}
                  </span>
                  <span className="font-mono-telemetry" style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block', marginTop: '2px' }}>
                    {patient.cbctScanResolution}
                  </span>
                </div>
              </div>

              {/* Medical History */}
              <div style={{ marginBottom: '12px' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: '4px' }}>
                  Medical History
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {patient.medicalHistory.map((item, i) => (
                    <span key={i} style={{ 
                      fontSize: '0.72rem', 
                      background: 'rgba(217, 119, 6, 0.12)', 
                      color: 'var(--accent-amber)', 
                      padding: '2px 8px', 
                      borderRadius: '4px',
                      border: '1px solid rgba(217, 119, 6, 0.25)'
                    }}>
                      {item}
                    </span>
                  ))}
                </div>
              </div>

              {/* Previous Procedures */}
              <div style={{ marginBottom: '16px' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: '4px' }}>
                  Previous Procedures
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {patient.previousProcedures.map((proc, i) => (
                    <span key={i} style={{ 
                      fontSize: '0.72rem', 
                      background: 'rgba(37, 99, 235, 0.1)', 
                      color: 'var(--accent-blue)', 
                      padding: '2px 8px', 
                      borderRadius: '4px',
                      border: '1px solid rgba(37, 99, 235, 0.2)'
                    }}>
                      {proc}
                    </span>
                  ))}
                </div>
              </div>

              {/* Action Button: Create New Surgical Case */}
              <div style={{ 
                borderTop: '1px solid var(--border-subtle)', 
                paddingTop: '12px', 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'space-between' 
              }}>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  CBCT Date: {patient.cbctScanDate}
                </span>

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onCreateNewCase(patient);
                  }}
                  className="btn-primary"
                  style={{ padding: '6px 14px', fontSize: '0.8rem' }}
                >
                  <PlusCircle size={15} />
                  <span>Create New Surgical Case</span>
                </button>
                <label className="btn-secondary" style={{ padding: '6px 10px', fontSize: '0.72rem', position: 'relative', overflow: 'hidden' }}>
                  {uploadingPatientId === patient.id ? 'Uploading…' : 'Attach CBCT'}
                  <input
                    type="file"
                    accept=".dcm,.dicom,.zip,.pdf,.txt,.nii,.nii.gz"
                    disabled={Boolean(uploadingPatientId)}
                    onChange={event => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = '';
                      if (!file) return;
                      setUploadingPatientId(patient.id);
                      setUploadError('');
                      setUploadErrorPatientId(patient.id);
                      void onUploadCbct(patient.id, file)
                        .catch(error => setUploadError(error instanceof Error ? error.message : 'CBCT upload failed.'))
                        .finally(() => setUploadingPatientId(''));
                    }}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}
                  />
                </label>
              </div>
              {uploadError && uploadErrorPatientId === patient.id && <p role="alert" style={{ color: 'var(--accent-rose)' }}>{uploadError}</p>}
            </div>
          );
        })}
      </div>

      {/* Navigation Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button
          type="button"
          className="btn-secondary"
          onClick={onBack}
        >
          <ArrowLeft size={16} />
          <span>Back to Doctor Profiles</span>
        </button>

        {currentSelectedPatient && (
          <button
            type="button"
            className="btn-primary"
            onClick={() => onCreateNewCase(currentSelectedPatient)}
            style={{ padding: '12px 28px', fontSize: '0.95rem' }}
          >
            <span>Proceed to Step 4: Configure Surgical Case Wizard</span>
            <ArrowRight size={18} />
          </button>
        )}
      </div>
    </div>
  );
};
