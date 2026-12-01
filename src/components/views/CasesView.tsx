import React, { useState } from 'react';
import { 
  Play, 
  PlusCircle
} from 'lucide-react';
import { SurgicalCaseConfig, PatientProfile, DoctorProfile } from '../../types';

interface CasesViewProps {
  cases: SurgicalCaseConfig[];
  patients: PatientProfile[];
  doctors: DoctorProfile[];
  onOpenCase: (caseItem: SurgicalCaseConfig) => void;
  onLaunchNewCaseWizard: () => void;
}

export const CasesView: React.FC<CasesViewProps> = ({
  cases,
  patients,
  doctors,
  onOpenCase,
  onLaunchNewCaseWizard,
}) => {
  const [filterStatus, setFilterStatus] = useState<string>('All');

  const filtered = cases.filter(c => filterStatus === 'All' || c.status === filterStatus);

  return (
    <div style={{ padding: '24px', maxWidth: '1200px', margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '14px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <span className="badge-status badge-cyan">Saved case records</span>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>• Planning inputs and case-linked video review</span>
          </div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 800 }}>Surgical Cases</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
            Review saved procedure inputs. Live surgical tracking and stereotactic guidance are unavailable.
          </p>
        </div>

        <button
          onClick={onLaunchNewCaseWizard}
          className="btn-primary"
        >
          <PlusCircle size={16} />
          <span>New Surgical Case</span>
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="medical-card" style={{ padding: '12px 16px', marginBottom: '24px', display: 'flex', gap: '10px' }}>
        {['All', 'Planned', 'Navigation Active', 'Completed'].map(status => (
          <button
            key={status}
            onClick={() => setFilterStatus(status)}
            style={{
              background: filterStatus === status ? 'var(--accent-cyan)' : 'var(--bg-surface)',
              color: filterStatus === status ? 'var(--text-inverse)' : 'var(--text-secondary)',
              border: filterStatus === status ? '1px solid var(--accent-cyan)' : '1px solid var(--border-subtle)',
              borderRadius: '6px',
              padding: '6px 14px',
              fontSize: '0.8rem',
              fontWeight: 700,
              cursor: 'pointer',
              transition: 'all 0.15s'
            }}
          >
            {status === 'Navigation Active' ? 'Saved "Navigation Active" status (not live)' : status}
          </button>
        ))}
      </div>

      {/* Cases List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {filtered.map(caseItem => {
          const patient = patients.find(p => p.id === caseItem.patientId) || patients[0];
          const doctor = doctors.find(d => d.id === caseItem.doctorId) || doctors[0];
          return (
            <div
              key={caseItem.id}
              className="medical-card"
              style={{
                padding: '20px',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px', marginBottom: '14px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                    <span className="font-mono-telemetry" style={{ 
                      fontSize: '0.85rem', 
                      fontWeight: 800, 
                      color: 'var(--accent-cyan)', 
                      background: 'rgba(2, 132, 199, 0.1)', 
                      padding: '2px 8px', 
                      borderRadius: '4px' 
                    }}>
                      {caseItem.caseNumber}
                    </span>
                    <span className="badge-status badge-cyan">
                      {caseItem.status === 'Navigation Active' ? 'Saved status: Navigation Active (not live)' : caseItem.status}
                    </span>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Created: {caseItem.createdAt}
                    </span>
                  </div>

                  <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>
                    {caseItem.surgeryType} • Tooth #{caseItem.targetTeeth[0]} ({caseItem.anatomicalRegion})
                  </h3>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    Patient: <strong style={{ color: 'var(--text-primary)' }}>{patient.name}</strong> ({patient.patientCode}) • Surgeon: <strong style={{ color: 'var(--text-primary)' }}>{doctor.name}</strong> ({doctor.specialization})
                  </p>
                </div>

                <button
                  onClick={() => onOpenCase(caseItem)}
                  className="btn-primary"
                  style={{ padding: '10px 22px', fontSize: '0.875rem' }}
                >
                  <Play size={16} />
                  <span>Open case review</span>
                </button>
              </div>

              {/* Details Row */}
              <div style={{
                background: 'var(--bg-surface)',
                borderRadius: '8px',
                padding: '12px 16px',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '12px',
                fontSize: '0.78rem'
              }}>
                <div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.68rem', display: 'block' }}>STAGE</span>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{caseItem.surgicalStage}</span>
                </div>

                <div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.68rem', display: 'block' }}>INSTRUMENT</span>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{caseItem.instrument.type} (Ø {caseItem.instrument.diameterMm}mm)</span>
                </div>

                <div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.68rem', display: 'block' }}>ENTERED INSTRUMENT LENGTH</span>
                  <span className="font-mono-telemetry" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{caseItem.instrument.lengthMm} mm · clinician input</span>
                </div>

                <div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.68rem', display: 'block' }}>NAVIGATION PROTOCOL</span>
                  <span className="font-mono-telemetry" style={{ fontWeight: 700, color: 'var(--accent-blue)', fontSize: '0.72rem' }}>
                    {caseItem.navigationMode}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
