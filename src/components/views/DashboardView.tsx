import React from 'react';
import { ClipboardPlus, Play, Users } from 'lucide-react';
import { DoctorProfile, PatientProfile, SurgicalCaseConfig } from '../../types';

interface DashboardViewProps {
  doctors: DoctorProfile[];
  patients: PatientProfile[];
  cases: SurgicalCaseConfig[];
  onOpenCase: (caseConfig: SurgicalCaseConfig) => void;
  onLaunchNewCaseWizard: () => void;
  onNavigateToOnboarding: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  doctors,
  patients,
  cases,
  onOpenCase,
  onLaunchNewCaseWizard,
  onNavigateToOnboarding,
}) => (
  <div style={{ padding: '24px', maxWidth: '1100px', margin: '0 auto' }}>
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', marginBottom: '24px', flexWrap: 'wrap' }}>
      <div>
        <span className="badge-status badge-cyan">Persisted case workspace</span>
        <h1 style={{ margin: '10px 0 4px', fontSize: '1.7rem', fontWeight: 800 }}>Clinical records</h1>
        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
          Patient and case records are stored in the local SQLite database. CBCT segmentation and device tracking are not connected.
        </p>
      </div>
      <div style={{ display: 'flex', gap: '10px' }}>
        <button onClick={onNavigateToOnboarding} className="btn-secondary">Manage records</button>
        <button onClick={onLaunchNewCaseWizard} className="btn-primary">
          <ClipboardPlus size={16} /> New surgical case
        </button>
      </div>
    </header>

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '24px' }}>
      {[
        { label: 'Doctor accounts', value: doctors.length },
        { label: 'Patient records', value: patients.length },
        { label: 'Saved cases', value: cases.length },
      ].map(item => (
        <div key={item.label} className="medical-card" style={{ padding: '16px' }}>
          <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: '0.7rem', textTransform: 'uppercase' }}>{item.label}</span>
          <strong className="font-mono-telemetry" style={{ display: 'block', marginTop: '6px', fontSize: '1.7rem' }}>{item.value}</strong>
        </div>
      ))}
    </div>

    <section className="medical-card" style={{ padding: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
        <Users size={18} color="var(--accent-cyan)" />
        <h2 style={{ margin: 0, fontSize: '1rem' }}>Saved surgical cases</h2>
      </div>
      {cases.length === 0 ? (
        <p style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>No cases yet. Add a patient record, then configure a procedure.</p>
      ) : (
        <div style={{ display: 'grid', gap: '10px' }}>
          {cases.map(caseConfig => {
            const patient = patients.find(item => item.id === caseConfig.patientId);
            const doctor = doctors.find(item => item.id === caseConfig.doctorId);
            return (
              <article key={caseConfig.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', padding: '12px', border: '1px solid var(--border-subtle)', borderRadius: '8px' }}>
                <div>
                  <strong>{caseConfig.caseNumber} · {caseConfig.surgeryType}</strong>
                  <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '0.74rem' }}>
                    {patient?.patientCode || 'Patient unavailable'} · {doctor?.name || 'Doctor unavailable'} · Tooth #{caseConfig.targetTeeth.join(', #')}
                  </p>
                </div>
                <button onClick={() => onOpenCase(caseConfig)} className="btn-secondary">
                  <Play size={14} /> Video review
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  </div>
);
