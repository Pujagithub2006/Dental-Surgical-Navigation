import React from 'react';
import { 
  CheckCircle2, 
  Crosshair, 
  ShieldAlert, 
  Cpu, 
  ArrowRight, 
  Edit3, 
  Layers
} from 'lucide-react';
import { SurgicalCaseConfig, PatientProfile, DoctorProfile } from '../../types';

interface SummaryCardProps {
  config: SurgicalCaseConfig;
  patient: PatientProfile;
  doctor: DoctorProfile;
  onEditStep: (stepNumber: number) => void;
  onLaunchNavigation: () => void;
}

export const SummaryCard: React.FC<SummaryCardProps> = ({
  config,
  patient,
  doctor,
  onEditStep,
  onLaunchNavigation,
}) => {
  const activeRisks = config.riskStructures.filter(r => r.enabled);

  return (
    <div style={{ maxWidth: '960px', margin: '0 auto' }}>
      {/* Banner */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(2, 132, 199, 0.2) 0%, rgba(2, 132, 199, 0.05) 100%)',
        border: '1px solid var(--accent-cyan)',
        borderRadius: '16px',
        padding: '24px',
        marginBottom: '24px',
        position: 'relative',
        overflow: 'hidden',
        boxShadow: '0 8px 24px -8px rgba(15, 23, 42, 0.15)'
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <span className="badge-status badge-cyan">Navigation Configuration Card</span>
              <span style={{ fontSize: '0.75rem', color: 'var(--accent-amber)', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
                <CheckCircle2 size={14} /> PLANNING RECORD ONLY
              </span>
            </div>

            <h2 style={{ fontSize: '1.85rem', fontWeight: 800 }}>
              Surgical Case Configuration Summary
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginTop: '4px' }}>
              Case <span className="font-mono-telemetry" style={{ color: 'var(--accent-cyan)', fontWeight: 700 }}>{config.caseNumber}</span> • Patient: <strong style={{ color: 'var(--text-primary)' }}>{patient.name}</strong> ({patient.patientCode}) • Surgeon: <strong style={{ color: 'var(--text-primary)' }}>{doctor.name}</strong>
            </p>
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              onClick={onLaunchNavigation}
              className="btn-primary"
              style={{ 
                padding: '14px 26px', 
                fontSize: '0.95rem',
                boxShadow: '0 4px 14px rgba(2, 132, 199, 0.3)'
              }}
            >
              <Crosshair size={18} strokeWidth={2.5} />
              <span>Open Synchronized Video Review</span>
            </button>
          </div>
        </div>

        {/* Generated Navigation Mode Banner */}
        <div style={{
          marginTop: '20px',
          background: 'rgba(255, 255, 255, 0.8)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '10px',
          padding: '12px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Cpu size={20} color="var(--accent-cyan)" />
            <div>
              <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700, display: 'block' }}>
                CASE DATA STATUS
              </span>
              <span className="font-mono-telemetry" style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--accent-blue)' }}>
                {config.navigationMode}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '20px', alignItems: 'center' }}>
            <div>
              <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)', display: 'block' }}>AUTOMATIC NAVIGATION</span>
              <span className="font-mono-telemetry" style={{ color: 'var(--accent-amber)', fontWeight: 700, fontSize: '0.85rem' }}>Unavailable</span>
            </div>
          </div>
        </div>
      </div>

      {/* Grid of Key Configuration Summaries */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', marginBottom: '24px' }}>
        {/* Selected Surgery Type & Stage */}
        <div className="medical-card" style={{ padding: '18px', position: 'relative' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase' }}>
              Steps 1 & 2 • Procedure & Stage
            </span>
            <button
              onClick={() => onEditStep(1)}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
              title="Edit Procedure"
            >
              <Edit3 size={15} />
            </button>
          </div>
          <div style={{ marginBottom: '12px' }}>
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', display: 'block' }}>SELECTED SURGERY TYPE</span>
            <h4 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {config.surgeryType}
            </h4>
          </div>
          <div>
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', display: 'block' }}>SURGICAL STAGE</span>
            <span className="badge-status badge-cyan" style={{ marginTop: '2px' }}>
              {config.surgicalStage}
            </span>
          </div>
        </div>

        {/* Anatomical Region & Target Teeth */}
        <div className="medical-card" style={{ padding: '18px', position: 'relative' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--accent-blue)', textTransform: 'uppercase' }}>
              Step 3 • Anatomical Region
            </span>
            <button
              onClick={() => onEditStep(3)}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
              title="Edit Anatomy"
            >
              <Edit3 size={15} />
            </button>
          </div>
          <div style={{ marginBottom: '12px' }}>
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', display: 'block' }}>REGION & JAW</span>
            <h4 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {config.anatomicalRegion}
            </h4>
          </div>
          <div>
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', display: 'block' }}>TARGET SITES (FDI)</span>
            <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
              {config.targetTeeth.map(t => (
                <span key={t} className="font-mono-telemetry" style={{ 
                  background: 'rgba(2, 132, 199, 0.15)', 
                  color: 'var(--accent-cyan)', 
                  padding: '2px 8px', 
                  borderRadius: '4px',
                  fontWeight: 700,
                  fontSize: '0.85rem'
                }}>
                  Tooth #{t}
                </span>
              ))}
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', alignSelf: 'center', marginLeft: '4px' }}>
                {config.quadrant}
              </span>
            </div>
          </div>
        </div>

        {/* Instrument Selection */}
        <div className="medical-card" style={{ padding: '18px', position: 'relative' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--accent-emerald)', textTransform: 'uppercase' }}>
              Step 5 • Selected Instrument
            </span>
            <button
              onClick={() => onEditStep(5)}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
              title="Edit Instrument"
            >
              <Edit3 size={15} />
            </button>
          </div>
          <div style={{ marginBottom: '12px' }}>
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)', display: 'block' }}>INSTRUMENT TYPE</span>
            <h4 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {config.instrument.type}
            </h4>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '0.75rem' }}>
            <div>
              <span style={{ color: 'var(--text-muted)', fontSize: '0.65rem', display: 'block' }}>CALIBER</span>
              <span className="font-mono-telemetry" style={{ fontWeight: 700 }}>Ø {config.instrument.diameterMm} mm × {config.instrument.lengthMm} mm</span>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)', fontSize: '0.65rem', display: 'block' }}>LIMITS</span>
              <span className="font-mono-telemetry" style={{ color: 'var(--accent-blue)', fontWeight: 700 }}>{config.instrument.rpmLimit} RPM / {config.instrument.torqueLimitNcm} Ncm</span>
            </div>
          </div>
        </div>
      </div>

      {/* User-selected structures for review */}
      <div className="medical-card" style={{ padding: '22px', marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <ShieldAlert size={20} color="var(--accent-amber)" />
            <div>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Structures Selected for Review</h3>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Selection is not detection, tracking, proximity measurement, or safety monitoring.
              </p>
            </div>
          </div>

          <button
            onClick={() => onEditStep(6)}
            className="btn-secondary"
            style={{ fontSize: '0.8rem', padding: '6px 12px' }}
          >
            <Edit3 size={14} />
            <span>Configure Zones</span>
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
          {activeRisks.map((risk, index) => (
            <div
              key={index}
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '8px',
                padding: '12px',
                borderLeft: '3px solid var(--accent-amber)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--text-primary)' }}>
                  {risk.structure}
                </span>
                <span className="font-mono-telemetry" style={{ 
                  fontSize: '0.72rem', 
                  color: 'var(--accent-amber)', 
                  background: 'rgba(217, 119, 6, 0.15)',
                  padding: '1px 6px',
                  borderRadius: '4px',
                  fontWeight: 600
                }}>
                  Structure selected for review
                </span>
              </div>
              <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', lineHeight: 1.3 }}>
                {risk.description}
              </p>
            </div>
          ))}
          {activeRisks.length === 0 && (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>
              No structures selected. CBCT segmentation and proximity analysis are unavailable.
            </p>
          )}
        </div>
      </div>

      {/* Patient Specific Anatomy Summary */}
      <div className="medical-card" style={{ padding: '22px', marginBottom: '28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Layers size={18} color="var(--accent-violet)" />
            <h4 style={{ fontSize: '1rem', fontWeight: 700 }}>Clinician-entered CBCT report fields</h4>
          </div>
          <button
            onClick={() => onEditStep(4)}
            className="btn-secondary"
            style={{ fontSize: '0.8rem', padding: '4px 10px' }}
          >
            <Edit3 size={13} />
            <span>Modify</span>
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', fontSize: '0.8rem' }}>
          <div style={{ background: 'var(--bg-surface)', padding: '10px', borderRadius: '8px' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem', display: 'block' }}>BONE DENSITY (REPORT INPUT)</span>
            <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{config.anatomy.boneDensity}</span>
          </div>

          <div style={{ background: 'var(--bg-surface)', padding: '10px', borderRadius: '8px' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem', display: 'block' }}>BONE MORPHOLOGY (REPORT INPUT)</span>
            <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{config.anatomy.boneShape}</span>
          </div>

          <div style={{ background: 'var(--bg-surface)', padding: '10px', borderRadius: '8px' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem', display: 'block' }}>NERVE LOCATION</span>
            <span style={{ fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
              {config.anatomy.nerveLocation}
            </span>
          </div>

          <div style={{ background: 'var(--bg-surface)', padding: '10px', borderRadius: '8px' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem', display: 'block' }}>SINUS PROXIMITY</span>
            <span style={{ fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
              {config.anatomy.sinusPosition}
            </span>
          </div>
        </div>
        <div style={{ marginTop: '12px', padding: '10px', border: '1px solid var(--border-subtle)', borderRadius: '8px', color: 'var(--text-muted)', fontSize: '0.75rem' }}>
          {config.anatomy.toothDimensions
            ? <>
              Tooth #{config.anatomy.toothDimensions.toothNumber} dimensions entered from report:{' '}
              {[
                ['MD width', config.anatomy.toothDimensions.mesiodistalWidthMm],
                ['BL width', config.anatomy.toothDimensions.buccolingualWidthMm],
                ['Crown height', config.anatomy.toothDimensions.crownHeightMm],
                ['Root length', config.anatomy.toothDimensions.rootLengthMm],
              ].filter(([, value]) => value !== undefined).map(([label, value]) => `${label} ${value} mm`).join(' · ')}.
              {' '}These values are not extracted or verified by the application.
            </>
            : 'No tooth dimensions were entered. This application does not derive tooth size or 3D anatomy from uploaded CBCT files.'}
        </div>
      </div>

      {/* Action Footer */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button
          onClick={() => onEditStep(1)}
          className="btn-secondary"
          style={{ padding: '10px 18px' }}
        >
          <span>Modify Configuration Wizard</span>
        </button>

        <div style={{ display: 'flex', gap: '12px' }}>
          <button
            onClick={onLaunchNavigation}
            className="btn-primary"
            style={{ padding: '12px 28px', fontSize: '0.95rem' }}
          >
            <Crosshair size={18} />
            <span>Open Synchronized Video Review</span>
            <ArrowRight size={18} />
          </button>
        </div>
      </div>
    </div>
  );
};
