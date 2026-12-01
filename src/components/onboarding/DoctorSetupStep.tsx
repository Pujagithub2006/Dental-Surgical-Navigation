import React, { useState } from 'react';
import { 
  Plus, 
  ArrowRight, 
  ArrowLeft, 
  Check, 
  Award, 
  Sparkles,
} from 'lucide-react';
import { DoctorProfile, Specialization } from '../../types';

interface DoctorSetupStepProps {
  doctors: DoctorProfile[];
  onRegisterDoctor: (doctor: DoctorProfile, password: string) => Promise<DoctorProfile>;
  onContinue: () => void;
  onBack: () => void;
}

const specializations: { value: Specialization; description: string; iconColor: string }[] = [
  { value: 'Implantologist', description: 'Immediate & delayed dental implantology, sinus elevations, guided bone regeneration', iconColor: 'var(--accent-cyan)' },
  { value: 'Oral Surgeon', description: 'Maxillofacial trauma, orthognathic osteotomies, complex impactions & pathology', iconColor: 'var(--accent-blue)' },
  { value: 'Periodontist', description: 'Soft tissue mucogingival grafting, osseous recontouring & peri-implantitis management', iconColor: 'var(--accent-emerald)' },
  { value: 'Endodontist', description: 'Surgical apicoectomies, retrograde root fillings, microscopic navigation', iconColor: 'var(--accent-amber)' },
  { value: 'General Dentist', description: 'Comprehensive prosthetics, single-unit implants, surgical tooth extractions', iconColor: 'var(--accent-violet)' },
];

export const DoctorSetupStep: React.FC<DoctorSetupStepProps> = ({
  doctors,
  onRegisterDoctor,
  onContinue,
  onBack,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>(doctors[0]?.id || '');

  // Form fields for adding new doctor
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [specialization, setSpecialization] = useState<Specialization | ''>('');
  const [yearsExperience, setYearsExperience] = useState<number>(0);
  const [licenseNumber, setLicenseNumber] = useState('');
  const [assignedRoom, setAssignedRoom] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAddDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !email || !licenseNumber || !specialization || !assignedRoom || password.length < 12) return;

    const newDoc: DoctorProfile = {
      id: `doc-${crypto.randomUUID()}`,
      name,
      email,
      avatarUrl,
      specialization,
      yearsExperience: Number(yearsExperience),
      licenseNumber,
      surgicalCasesCompleted: 0,
      trackerCertified: false,
      assignedRoom,
    };

    setSaving(true);
    setFormError('');
    try {
      const registeredDoctor = await onRegisterDoctor(newDoc, password);
      setSelectedDoctorId(registeredDoctor.id);
      setShowAddForm(false);
      setName('');
      setEmail('');
      setLicenseNumber('');
      setPassword('');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not register doctor.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: '960px', margin: '0 auto' }}>
      <div style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <span className="badge-status badge-cyan">Hierarchy Level 2</span>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>• Surgical Team & Credentialing</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2 style={{ fontSize: '1.75rem', fontWeight: 800 }}>Doctor Profile Management</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginTop: '4px' }}>
              Register doctor accounts and their self-reported profile details. This app does not verify licenses or tracker calibration.
            </p>
          </div>

          <button
            onClick={() => setShowAddForm(!showAddForm)}
            className="btn-primary"
            style={{ fontSize: '0.85rem' }}
          >
            <Plus size={16} />
            <span>{showAddForm ? 'Cancel Registration' : 'Register New Doctor'}</span>
          </button>
        </div>
      </div>

      {/* Add New Doctor Inline Form */}
      {showAddForm && (
        <div className="medical-card" style={{ padding: '24px', marginBottom: '24px', border: '2px solid var(--accent-cyan)', background: 'rgba(255, 255, 255, 0.95)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
            <Sparkles size={18} color="var(--accent-cyan)" />
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Add Doctor Profile</h3>
          </div>

          <form onSubmit={handleAddDoctor}>
            <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr', gap: '16px', marginBottom: '16px' }}>
              <div>
                <label className="form-label">Doctor Full Name *</label>
                <input
                  type="text"
                  className="form-input"
                  required
                  placeholder="e.g. Dr. Alex Mercer, DDS"
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
              </div>

              <div>
                <label className="form-label">Doctor Work Email *</label>
                <input
                  type="email"
                  className="form-input"
                  required
                  placeholder="doctor@example.org"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                />
              </div>

              <div>
                <label className="form-label">Years of Experience *</label>
                <input
                  type="number"
                  min="1"
                  max="50"
                  className="form-input font-mono-telemetry"
                  required
                  value={yearsExperience}
                  onChange={e => setYearsExperience(parseInt(e.target.value) || 1)}
                />
              </div>
            </div>

            {/* Specialization Selection Cards */}
            <div style={{ marginBottom: '16px' }}>
              <label className="form-label" style={{ marginBottom: '8px' }}>
                Specialization Selection *
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                {specializations.map(spec => (
                  <div
                    key={spec.value}
                    onClick={() => setSpecialization(spec.value)}
                    className={`medical-card-interactive ${specialization === spec.value ? 'medical-card-selected' : ''}`}
                    style={{ padding: '12px' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.85rem', color: specialization === spec.value ? 'var(--accent-cyan)' : 'var(--text-primary)' }}>
                        {spec.value}
                      </span>
                      {specialization === spec.value && <Check size={16} color="var(--accent-cyan)" />}
                    </div>
                    <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', lineHeight: 1.3 }}>
                      {spec.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr 1fr', gap: '16px', marginBottom: '16px' }}>
              <div>
                <label className="form-label">Profile Avatar Image URL</label>
                <input
                  type="text"
                  className="form-input"
                  value={avatarUrl}
                  onChange={e => setAvatarUrl(e.target.value)}
                  placeholder="Image URL..."
                />
              </div>

              <div>
                <label className="form-label">License Number *</label>
                <input
                  type="text"
                  className="form-input font-mono-telemetry"
                  value={licenseNumber}
                  onChange={e => setLicenseNumber(e.target.value)}
                  placeholder="Clinician license number"
                  required
                />
              </div>

              <div>
                <label className="form-label">Account password (12+ characters) *</label>
                <input
                  type="password"
                  className="form-input"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  minLength={12}
                  maxLength={256}
                  required
                  autoComplete="new-password"
                />
              </div>

              <div>
                <label className="form-label">Primary Assigned Suite</label>
                <select
                  className="form-input"
                  value={assignedRoom}
                  required
                  onChange={e => setAssignedRoom(e.target.value)}
                >
                  <option value="">Select a room…</option>
                  <option value="OR Suite 1">OR Suite 1</option>
                  <option value="OR Suite 2">OR Suite 2 (Trauma)</option>
                  <option value="OR Suite 3">OR Suite 3 (Microsurgical)</option>
                  <option value="OR Suite 4">OR Suite 4</option>
                </select>
              </div>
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
                Save Doctor Profile
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Existing Doctor Profiles Directory Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '16px', marginBottom: '32px' }}>
        {doctors.map(doctor => {
          const isSelected = selectedDoctorId === doctor.id;
          return (
            <div
              key={doctor.id}
              onClick={() => setSelectedDoctorId(doctor.id)}
              className={`medical-card ${isSelected ? 'medical-card-selected' : ''}`}
              style={{ padding: '18px', cursor: 'pointer', position: 'relative' }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', marginBottom: '12px' }}>
                <img
                  src={doctor.avatarUrl}
                  alt={doctor.name}
                  style={{
                    width: '54px',
                    height: '54px',
                    borderRadius: '12px',
                    objectFit: 'cover',
                    border: isSelected ? '2px solid var(--accent-cyan)' : '1px solid var(--border-subtle)',
                    boxShadow: isSelected ? '0 0 0 3px rgba(2, 132, 199, 0.2)' : 'none'
                  }}
                />

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <h4 style={{ fontSize: '0.95rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {doctor.name}
                    </h4>
                  </div>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {doctor.email}
                  </p>
                  <div style={{ marginTop: '6px' }}>
                    <span className="badge-status badge-cyan" style={{ fontSize: '0.65rem' }}>
                      {doctor.specialization}
                    </span>
                  </div>
                </div>
              </div>

              {/* Metrics & Badges */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '8px',
                paddingTop: '10px',
                borderTop: '1px solid var(--border-subtle)',
                fontSize: '0.75rem'
              }}>
                <div>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.65rem' }}>EXPERIENCE</span>
                  <span className="font-mono-telemetry" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    {doctor.yearsExperience} Years Active
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.65rem' }}>CASE COUNT</span>
                  <span className="font-mono-telemetry" style={{ fontWeight: 600, color: 'var(--accent-emerald)' }}>
                    {doctor.surgicalCasesCompleted}
                  </span>
                </div>
              </div>

              <div style={{ 
                marginTop: '10px', 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'space-between',
                fontSize: '0.7rem',
                color: 'var(--text-muted)'
              }}>
                <span className="font-mono-telemetry" style={{ color: 'var(--text-muted)' }}>{doctor.licenseNumber}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--accent-blue)' }}>
                  <Award size={12} /> {doctor.trackerCertified ? 'Tracker status listed' : 'Not verified'}
                </span>
              </div>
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
          <span>Back to Clinic Setup</span>
        </button>

        <button
          type="button"
          className="btn-primary"
          onClick={onContinue}
          style={{ padding: '12px 28px', fontSize: '0.95rem' }}
        >
          <span>Continue to Patient Profile Management</span>
          <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
};
