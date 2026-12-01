import React, { useState } from 'react';
import { 
  Building2, 
  UserCheck, 
  Users, 
  Crosshair, 
  Check
} from 'lucide-react';
import { 
  ClinicSetup, 
  DoctorProfile, 
  PatientProfile, 
  SurgicalCaseConfig 
} from '../../types';
import { ClinicSetupStep } from './ClinicSetupStep';
import { DoctorSetupStep } from './DoctorSetupStep';
import { PatientSetupStep } from './PatientSetupStep';
import { CaseWizard } from '../wizard/CaseWizard';

interface OnboardingMasterProps {
  clinic: ClinicSetup;
  onUpdateClinic: (c: ClinicSetup) => Promise<ClinicSetup>;
  doctors: DoctorProfile[];
  onRegisterDoctor: (doctor: DoctorProfile, password: string) => Promise<DoctorProfile>;
  patients: PatientProfile[];
  onCreatePatient: (patient: PatientProfile, cbctFile?: File) => Promise<PatientProfile>;
  onUploadCbct: (patientId: string, file: File) => Promise<PatientProfile>;
  onSaveCase: (caseConfig: SurgicalCaseConfig) => Promise<SurgicalCaseConfig>;
  onLaunchNavigation: (caseConfig: SurgicalCaseConfig) => void;
  initialPatient: PatientProfile | null;
  currentDoctor: DoctorProfile;
}

export const OnboardingMaster: React.FC<OnboardingMasterProps> = ({
  clinic,
  onUpdateClinic,
  doctors,
  onRegisterDoctor,
  patients,
  onCreatePatient,
  onUploadCbct,
  onSaveCase,
  onLaunchNavigation,
  initialPatient,
  currentDoctor,
}) => {
  const [currentLevel, setCurrentLevel] = useState<number>(1);
  const [selectedPatient, setSelectedPatient] = useState<PatientProfile | null>(initialPatient || patients[0] || null);

  const levels = [
    { num: 1, title: '1. Clinic Setup', icon: Building2, desc: 'Institution & OR Suites' },
    { num: 2, title: '2. Doctor Profiles', icon: UserCheck, desc: 'Surgeons & Credentials' },
    { num: 3, title: '3. Patient Profiles', icon: Users, desc: 'Patient CBCT & Records' },
    { num: 4, title: '4. Surgical Case Wizard', icon: Crosshair, desc: '6-Step Navigation Setup' },
  ];

  return (
    <div style={{ padding: '24px', maxWidth: '1200px', margin: '0 auto' }}>
      {/* Master Hierarchy Navigation Stepper Header */}
      <div className="medical-card" style={{ padding: '16px 20px', marginBottom: '28px', background: 'var(--bg-secondary)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div>
            <span style={{ fontSize: '0.72rem', color: 'var(--accent-cyan)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              CLINIC ONBOARDING & SURGICAL CASE LIFECYCLE
            </span>
            <h1 style={{ fontSize: '1.3rem', fontWeight: 800, marginTop: '2px' }}>
              Dental Surgical Navigation Onboarding Flow
            </h1>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ 
              fontSize: '0.75rem', 
              color: 'var(--accent-emerald)', 
              background: 'rgba(5, 150, 105, 0.12)', 
              border: '1px solid rgba(5, 150, 105, 0.3)',
              padding: '4px 10px', 
              borderRadius: '6px',
              fontWeight: 700 
            }}>
              AUTHENTICATED DATABASE
            </span>
          </div>
        </div>

        {/* 4 Levels Hierarchy Bar */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
          {levels.map(lvl => {
            const isCurrent = currentLevel === lvl.num;
            const isDone = currentLevel > lvl.num;
            const Icon = lvl.icon;
            return (
              <div
                key={lvl.num}
                onClick={() => setCurrentLevel(lvl.num)}
                style={{
                  background: isCurrent 
                    ? 'rgba(2, 132, 199, 0.12)' 
                    : isDone 
                    ? 'rgba(5, 150, 105, 0.08)' 
                    : 'var(--bg-surface)',
                  border: isCurrent 
                    ? '2px solid var(--accent-cyan)' 
                    : isDone 
                    ? '1px solid var(--accent-emerald)' 
                    : '1px solid var(--border-subtle)',
                  borderRadius: '10px',
                  padding: '12px 14px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  transition: 'all 0.2s'
                }}
              >
                <div style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  background: isCurrent ? 'var(--accent-cyan)' : isDone ? 'var(--accent-emerald)' : 'var(--bg-secondary)',
                  color: isCurrent || isDone ? 'var(--text-inverse)' : 'var(--text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 800,
                  fontSize: '0.85rem',
                  flexShrink: 0
                }}>
                  {isDone ? <Check size={18} strokeWidth={3} /> : <Icon size={18} />}
                </div>

                <div style={{ minWidth: 0, overflow: 'hidden' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ 
                      fontSize: '0.8rem', 
                      fontWeight: 700, 
                      color: isCurrent ? 'var(--accent-cyan)' : isDone ? 'var(--accent-emerald)' : 'var(--text-primary)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis'
                    }}>
                      {lvl.title}
                    </span>
                  </div>
                  <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {lvl.desc}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Hierarchy Workspace */}
      <div>
        {currentLevel === 1 && (
          <ClinicSetupStep
            clinicData={clinic}
            onSaveAndContinue={async (updated) => {
              await onUpdateClinic(updated);
              setCurrentLevel(2);
            }}
          />
        )}

        {currentLevel === 2 && (
          <DoctorSetupStep
            doctors={doctors}
            onRegisterDoctor={onRegisterDoctor}
            onContinue={() => setCurrentLevel(3)}
            onBack={() => setCurrentLevel(1)}
          />
        )}

        {currentLevel === 3 && (
          <PatientSetupStep
            patients={patients}
            onCreatePatient={onCreatePatient}
            onUploadCbct={onUploadCbct}
            selectedPatientId={selectedPatient?.id || ''}
            onSelectPatient={(p) => setSelectedPatient(p)}
            onCreateNewCase={(p) => {
              setSelectedPatient(p);
              setCurrentLevel(4);
            }}
            onBack={() => setCurrentLevel(2)}
          />
        )}

        {currentLevel === 4 && (
          selectedPatient
            ? <CaseWizard
              patient={selectedPatient}
              doctor={currentDoctor}
              onSaveCase={onSaveCase}
              onLaunchNavigation={onLaunchNavigation}
              onCancel={() => setCurrentLevel(3)}
            />
            : <div className="medical-card" style={{ padding: '24px' }}>
              <p>Register and select a patient before creating a surgical case.</p>
              <button className="btn-secondary" onClick={() => setCurrentLevel(3)}>Go to patient profiles</button>
            </div>
        )}
      </div>
    </div>
  );
};
