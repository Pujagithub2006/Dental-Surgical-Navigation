import React from 'react';
import { Info } from 'lucide-react';
import { DoctorProfile, PatientProfile, SurgicalCaseConfig } from '../../types';

interface ReportsViewProps {
  cases: SurgicalCaseConfig[];
  patients: PatientProfile[];
  doctors: DoctorProfile[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({ cases, patients, doctors }) => (
  <div style={{ padding: '24px', maxWidth: '1000px', margin: '0 auto' }}>
    <h1 style={{ fontSize: '1.6rem' }}>Case records</h1>
    <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
      This application does not create certified surgical, accuracy, or safety reports.
    </p>
    <div className="video-navigation__unavailable" style={{ margin: '18px 0' }}>
      <strong><Info size={15} style={{ verticalAlign: 'middle' }} /> Analysis reports unavailable</strong>
      <span>No validated CBCT segmentation, video-analysis model, calibrated tracking stream, or clinical validation service is configured. No measured accuracy or safety results are available.</span>
    </div>
    <div style={{ display: 'grid', gap: '10px' }}>
      {cases.map(caseConfig => {
        const patient = patients.find(item => item.id === caseConfig.patientId);
        const doctor = doctors.find(item => item.id === caseConfig.doctorId);
        return (
          <article key={caseConfig.id} className="medical-card" style={{ padding: '14px' }}>
            <strong>{caseConfig.caseNumber} · {caseConfig.surgeryType}</strong>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>
              Patient {patient?.patientCode || 'unknown'} · Doctor {doctor?.name || 'unknown'} · Tooth #{caseConfig.targetTeeth.join(', #')}
            </p>
            <span className="badge-status badge-amber">Planning record only</span>
          </article>
        );
      })}
      {cases.length === 0 && <p style={{ color: 'var(--text-muted)' }}>No saved case records.</p>}
    </div>
  </div>
);
