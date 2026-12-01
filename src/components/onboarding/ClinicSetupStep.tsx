import React, { useState } from 'react';
import { 
  Building2, 
  MapPin, 
  Phone, 
  Shield, 
  ArrowRight,
  ShieldCheck
} from 'lucide-react';
import { ClinicSetup } from '../../types';

interface ClinicSetupStepProps {
  clinicData: ClinicSetup;
  onSaveAndContinue: (data: ClinicSetup) => Promise<void>;
}

export const ClinicSetupStep: React.FC<ClinicSetupStepProps> = ({
  clinicData,
  onSaveAndContinue
}) => {
  const [formData, setFormData] = useState<ClinicSetup>(clinicData);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveError('');
    try {
      await onSaveAndContinue({ ...formData, setupCompleted: true });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Clinic profile could not be saved.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: '900px', margin: '0 auto' }}>
      <div style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <span className="badge-status badge-cyan">Clinic profile</span>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>• Saved to the local application database</span>
        </div>
        <h2 style={{ fontSize: '1.75rem', fontWeight: 800 }}>Clinic profile</h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginTop: '4px' }}>
          Store clinic contact and facility information. These profile fields do not configure authentication, authorization, or surgical integrations.
        </p>
      </div>

      <form onSubmit={handleSubmit}>
        {/* Section 1: Clinic Identification */}
        <div className="medical-card" style={{ padding: '24px', marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '18px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
            <Building2 size={20} color="var(--accent-cyan)" />
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Clinic Name & Registration Details</h3>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '16px', marginBottom: '16px' }}>
            <div>
              <label className="form-label">Dental Institute / Clinic Name *</label>
              <input
                type="text"
                className="form-input"
                required
                value={formData.clinicName}
                onChange={e => setFormData({ ...formData, clinicName: e.target.value })}
                placeholder="Clinic name"
              />
            </div>

            <div>
              <label className="form-label">Clinic Registration Number *</label>
              <input
                type="text"
                className="form-input font-mono-telemetry"
                required
                value={formData.registrationNumber}
                onChange={e => setFormData({ ...formData, registrationNumber: e.target.value })}
                placeholder="Registration number"
              />
            </div>
          </div>

          <div>
            <label className="form-label">Accreditation & Regulatory Body</label>
            <input
              type="text"
              className="form-input"
              value={formData.regulatoryBody}
              onChange={e => setFormData({ ...formData, regulatoryBody: e.target.value })}
              placeholder="Regulatory body (optional)"
            />
          </div>
        </div>

        {/* Section 2: Location & OR Infrastructure */}
        <div className="medical-card" style={{ padding: '24px', marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '18px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
            <MapPin size={20} color="var(--accent-blue)" />
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Location & Surgical Facilities</h3>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '16px', marginBottom: '16px' }}>
            <div>
              <label className="form-label">Street Address *</label>
              <input
                type="text"
                className="form-input"
                required
                value={formData.location.address}
                onChange={e => setFormData({ 
                  ...formData, 
                  location: { ...formData.location, address: e.target.value } 
                })}
                placeholder="Street address"
              />
            </div>

            <div>
              <label className="form-label">Procedure room count *</label>
              <input
                type="number"
                min="1"
                max="20"
                className="form-input font-mono-telemetry"
                required
                value={formData.location.orSuitesCount}
                onChange={e => setFormData({ 
                  ...formData, 
                  location: { ...formData.location, orSuitesCount: parseInt(e.target.value) || 1 } 
                })}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr 1fr', gap: '12px' }}>
            <div>
              <label className="form-label">City *</label>
              <input
                type="text"
                className="form-input"
                required
                value={formData.location.city}
                onChange={e => setFormData({ 
                  ...formData, 
                  location: { ...formData.location, city: e.target.value } 
                })}
              />
            </div>
            <div>
              <label className="form-label">State / Province *</label>
              <input
                type="text"
                className="form-input"
                required
                value={formData.location.state}
                onChange={e => setFormData({ 
                  ...formData, 
                  location: { ...formData.location, state: e.target.value } 
                })}
              />
            </div>
            <div>
              <label className="form-label">Postal Code *</label>
              <input
                type="text"
                className="form-input font-mono-telemetry"
                required
                value={formData.location.postalCode}
                onChange={e => setFormData({ 
                  ...formData, 
                  location: { ...formData.location, postalCode: e.target.value } 
                })}
              />
            </div>
            <div>
              <label className="form-label">Country *</label>
              <input
                type="text"
                className="form-input"
                required
                value={formData.location.country}
                onChange={e => setFormData({ 
                  ...formData, 
                  location: { ...formData.location, country: e.target.value } 
                })}
              />
            </div>
          </div>
        </div>

        {/* Section 3: Contact Information */}
        <div className="medical-card" style={{ padding: '24px', marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '18px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
            <Phone size={20} color="var(--accent-emerald)" />
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Contact Information</h3>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
            <div>
              <label className="form-label">Primary Surgical Desk Phone *</label>
              <input
                type="text"
                className="form-input font-mono-telemetry"
                required
                value={formData.contact.phone}
                onChange={e => setFormData({ 
                  ...formData, 
                  contact: { ...formData.contact, phone: e.target.value } 
                })}
                placeholder="Clinic phone"
              />
            </div>

            <div>
              <label className="form-label">24/7 Emergency Surgical Line *</label>
              <input
                type="text"
                className="form-input font-mono-telemetry"
                required
                value={formData.contact.emergencyLine}
                onChange={e => setFormData({ 
                  ...formData, 
                  contact: { ...formData.contact, emergencyLine: e.target.value } 
                })}
                placeholder="Emergency contact number"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <div>
              <label className="form-label">Clinic Official Email *</label>
              <input
                type="email"
                className="form-input"
                required
                value={formData.contact.email}
                onChange={e => setFormData({ 
                  ...formData, 
                  contact: { ...formData.contact, email: e.target.value } 
                })}
                placeholder="clinic@example.org"
              />
            </div>

            <div>
              <label className="form-label">Web / DICOM Portal Link</label>
              <input
                type="text"
                className="form-input"
                value={formData.contact.website}
                onChange={e => setFormData({ 
                  ...formData, 
                  contact: { ...formData.contact, website: e.target.value } 
                })}
                placeholder="https://example.org (optional)"
              />
            </div>
          </div>
        </div>

        {/* Section 4: Clinic Administrator Account */}
        <div className="medical-card" style={{ padding: '24px', marginBottom: '28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '18px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '12px' }}>
            <ShieldCheck size={20} color="var(--accent-violet)" />
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Profile contact</h3>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '16px', marginBottom: '16px' }}>
            <div>
              <label className="form-label">Administrator Full Name & Credentials *</label>
              <input
                type="text"
                className="form-input"
                required
                value={formData.adminAccount.adminName}
                onChange={e => setFormData({ 
                  ...formData, 
                  adminAccount: { ...formData.adminAccount, adminName: e.target.value } 
                })}
                placeholder="Administrator name"
              />
            </div>

            <div>
              <label className="form-label">Administrator Work Email *</label>
              <input
                type="email"
                className="form-input"
                required
                value={formData.adminAccount.workEmail}
                onChange={e => setFormData({ 
                  ...formData, 
                  adminAccount: { ...formData.adminAccount, workEmail: e.target.value } 
                })}
                placeholder="admin@example.org"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '16px', alignItems: 'center' }}>
            <div>
              <label className="form-label">Profile label (not an access permission)</label>
              <select
                className="form-input"
                value={formData.adminAccount.securityClearance}
                onChange={e => setFormData({ 
                  ...formData, 
                  adminAccount: { 
                    ...formData.adminAccount, 
                    securityClearance: e.target.value as ClinicSetup['adminAccount']['securityClearance'] 
                  } 
                })}
              >
                <option value="Level 4 (Chief Administrator)">Clinic administrator</option>
                <option value="Level 3 (Surgical Director)">Surgical director</option>
                <option value="Level 2 (Biomedical Staff)">Biomedical staff</option>
              </select>
            </div>

            <div style={{ 
              marginTop: '22px',
              display: 'flex', 
              alignItems: 'center', 
              gap: '10px',
              padding: '10px 14px',
              background: 'rgba(148, 163, 184, 0.08)',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              borderRadius: '8px'
            }}>
              <Shield size={18} color="var(--text-muted)" />
              <div>
                <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)', display: 'block' }}>
                  Two-factor authentication is not configured
                </span>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>This prototype supports password sign-in only; roles and hardware-key access are not enforced.</span>
              </div>
            </div>
          </div>
        </div>

        {/* Action Button */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '14px', alignItems: 'center' }}>
          {saveError && <p role="alert" style={{ color: 'var(--accent-rose)', margin: 0 }}>{saveError}</p>}
          <button
            type="submit"
            className="btn-primary"
            disabled={isSaving}
            style={{ padding: '12px 28px', fontSize: '0.95rem' }}
          >
            <span>{isSaving ? 'Saving clinic profile…' : 'Save clinic profile & continue'}</span>
            <ArrowRight size={18} />
          </button>
        </div>
      </form>
    </div>
  );
};
