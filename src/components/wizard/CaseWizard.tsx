import React, { useState } from 'react';
import { 
  Check, 
  ArrowRight, 
  ArrowLeft, 
  Wrench, 
  Sparkles,
  CheckCircle2
} from 'lucide-react';
import { 
  SurgicalCaseConfig, 
  SurgeryType, 
  SurgicalStage, 
  AnatomicalRegion, 
  BoneDensityType, 
  BoneShapeType, 
  InstrumentType, 
  RiskStructureType,
  PatientProfile,
  DoctorProfile,
  RiskZoneConfig
} from '../../types';
import { SummaryCard } from './SummaryCard';

interface CaseWizardProps {
  initialConfig?: Partial<SurgicalCaseConfig>;
  patient: PatientProfile;
  doctor: DoctorProfile;
  onSaveCase: (config: SurgicalCaseConfig) => Promise<SurgicalCaseConfig>;
  onLaunchNavigation: (config: SurgicalCaseConfig) => void;
  onCancel: () => void;
}

const surgeryTypes: { type: SurgeryType; desc: string; icon: string }[] = [
  { type: 'Implant Placement', desc: 'Record implant site and planned instrument parameters; no automated depth control is connected.', icon: '🔩' },
  { type: 'Tooth Extraction', desc: 'Minimally invasive atraumatic extraction preserving cortical bone envelope', icon: '🦷' },
  { type: 'Endodontic Surgery', desc: 'Navigated apicoectomy & retrograde root-end resection with microscopic precision', icon: '🔬' },
  { type: 'Bone Grafting', desc: 'Guided sinus elevation, ridge augmentation & autologous/allograft positioning', icon: '🧱' },
  { type: 'Periodontal Surgery', desc: 'Micro-surgical crown lengthening, osseous recontouring & soft tissue mucogingival flaps', icon: '🌿' },
];

const surgicalStages: { stage: SurgicalStage; desc: string; order: number }[] = [
  { stage: 'Initial Positioning', desc: 'Procedure stage label; no registration system is connected.', order: 1 },
  { stage: 'Incision / Access', desc: 'Procedure stage label; no real-time anatomical guidance is available.', order: 2 },
  { stage: 'Drilling / Osteotomy', desc: 'Procedure stage label; no depth sensing or stop automation is connected.', order: 3 },
  { stage: 'Tissue Manipulation', desc: 'Procedure stage label; no instrument tracking is connected.', order: 4 },
  { stage: 'Implant Placement', desc: 'Procedure stage label; motor torque telemetry is not connected.', order: 5 },
  { stage: 'Verification / Completion', desc: 'Procedure stage label; no post-operative registration audit is available.', order: 6 },
];

const anatomicalRegions: { region: AnatomicalRegion; defaultQuadrant: string; desc: string }[] = [
  { region: 'Maxilla (Upper Jaw)', defaultQuadrant: 'Upper Right (Q1)', desc: 'Sinus floor, nasopalatine canal, zygomatic buttress' },
  { region: 'Mandible (Lower Jaw)', defaultQuadrant: 'Lower Left (Q3)', desc: 'Inferior alveolar canal, mental foramen, lingual concavity' },
  { region: 'Anterior Region', defaultQuadrant: 'Upper Front', desc: 'Incisive canal, facial cortical plate thinness' },
  { region: 'Premolar Region', defaultQuadrant: 'Lower Left (Q3)', desc: 'Proximity to mental foramen loop, bicuspid root divergence' },
  { region: 'Molar Region', defaultQuadrant: 'Lower Left (Q3)', desc: 'Deep mandibular canal, maxillary sinus pneumatization' },
];

const instruments: { type: InstrumentType; defaultModel: string; defaultDia: number; defaultLen: number; rpm: number; torque: number }[] = [
  { type: 'Surgical Drill', defaultModel: 'NaviDrill Pro Optical 2.8x11.5mm', defaultDia: 2.8, defaultLen: 11.5, rpm: 800, torque: 35 },
  { type: 'Implant Driver', defaultModel: 'HexDrive Smart-Torque 3.5/4.3', defaultDia: 3.5, defaultLen: 10.0, rpm: 25, torque: 45 },
  { type: 'Surgical Bur', defaultModel: 'Lindemann Side-Cutting Bur Ø2.0', defaultDia: 2.0, defaultLen: 14.0, rpm: 1200, torque: 20 },
  { type: 'Forceps', defaultModel: 'Atraumatic Luxating Forceps Q3', defaultDia: 4.0, defaultLen: 22.0, rpm: 0, torque: 0 },
  { type: 'Scaler / Curette', defaultModel: 'PiezoMicro Surgical Curette Tip', defaultDia: 1.5, defaultLen: 12.0, rpm: 0, torque: 0 },
];

export const CaseWizard: React.FC<CaseWizardProps> = ({
  patient,
  doctor,
  onSaveCase,
  onLaunchNavigation,
  onCancel,
}) => {
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);

  // Wizard state: Step 1
  const [surgeryType, setSurgeryType] = useState<SurgeryType | ''>('');

  // Step 2
  const [surgicalStage, setSurgicalStage] = useState<SurgicalStage | ''>('');

  // Step 3
  const [anatomicalRegion, setAnatomicalRegion] = useState<AnatomicalRegion | ''>('');
  const [selectedTooth, setSelectedTooth] = useState<number | null>(null);
  const [quadrant, setQuadrant] = useState<SurgicalCaseConfig['quadrant']>('Lower Left (Q3)');

  // Step 4
  const [boneDensity, setBoneDensity] = useState<BoneDensityType>('Not assessed');
  const [boneShape, setBoneShape] = useState<BoneShapeType>('Not assessed');
  const [nerveLocation, setNerveLocation] = useState<string>('');
  const [rootStructure, setRootStructure] = useState<string>('');
  const [sinusPosition, setSinusPosition] = useState<string>('');
  const [selectedConditions, setSelectedConditions] = useState<string[]>([]);
  const [toothDimensions, setToothDimensions] = useState({
    mesiodistalWidthMm: '' as number | '',
    buccolingualWidthMm: '' as number | '',
    crownHeightMm: '' as number | '',
    rootLengthMm: '' as number | '',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedConfig, setSavedConfig] = useState<SurgicalCaseConfig | null>(null);

  // Step 5
  const [instrumentType, setInstrumentType] = useState<InstrumentType>('Surgical Drill');
  const [drillDiameter, setDrillDiameter] = useState<number>(2.8);
  const [drillLength, setDrillLength] = useState<number>(11.5);
  const [rpmLimit, setRpmLimit] = useState<number>(800);
  const [torqueLimit, setTorqueLimit] = useState<number>(35);

  // Step 6
  const [riskZones, setRiskZones] = useState<RiskZoneConfig[]>([
    {
      structure: 'Inferior Alveolar Nerve',
      enabled: false,
      description: 'Selected for review only. No CBCT segmentation or proximity measurement is available.'
    },
    {
      structure: 'Mental Nerve',
      enabled: false,
      description: 'Selected for review only. No CBCT segmentation or proximity measurement is available.'
    },
    {
      structure: 'Maxillary Sinus',
      enabled: false,
      description: 'Selected for review only. No CBCT segmentation or proximity measurement is available.'
    },
    {
      structure: 'Adjacent Tooth Roots',
      enabled: false,
      description: 'Selected for review only. No CBCT segmentation or proximity measurement is available.'
    },
    {
      structure: 'Bone Boundaries',
      enabled: false,
      description: 'Selected for review only. No CBCT segmentation or proximity measurement is available.'
    },
    {
      structure: 'Blood Vessels',
      enabled: false,
      description: 'Selected for review only. No CBCT segmentation or proximity measurement is available.'
    }
  ]);

  const toggleRiskStructure = (structure: RiskStructureType) => {
    setRiskZones(riskZones.map(r => r.structure === structure ? { ...r, enabled: !r.enabled } : r));
  };

  // Compile final surgical case configuration
  const buildConfig = (): SurgicalCaseConfig => {
    if (!surgeryType || !surgicalStage || !anatomicalRegion || selectedTooth === null) {
      throw new Error('Choose a surgery type, stage, anatomical region, and target tooth before saving.');
    }

    // Generate dynamic navigation mode name based on inputs
    return {
      id: `case-${crypto.randomUUID()}`,
      caseNumber: `CASE-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      patientId: patient.id,
      doctorId: doctor.id,
      createdAt: new Date().toISOString(),
      scheduledDate: '',
      status: 'Planned',
      surgeryType,
      surgicalStage,
      anatomicalRegion,
      targetTeeth: [selectedTooth],
      quadrant,
      anatomy: {
        boneDensity,
        boneShape,
        nerveLocation,
        rootStructure,
        sinusPosition,
        ...(Object.values(toothDimensions).some(value => value !== '')
          ? {
            toothDimensions: {
              toothNumber: selectedTooth,
              ...Object.fromEntries(Object.entries(toothDimensions).filter(([, value]) => value !== '')),
              source: 'Clinician-entered from CBCT report' as const,
            },
          }
          : {}),
        existingConditions: selectedConditions
      },
      instrument: {
        type: instrumentType,
        model: instrumentType,
        diameterMm: drillDiameter,
        lengthMm: drillLength,
        rpmLimit,
        torqueLimitNcm: torqueLimit,
        opticalTrackerCalibrated: false,
        irrigationRateMlMin: 45
      },
      riskStructures: riskZones,
      navigationMode: 'Planning only — no CBCT segmentation or live tracking configured',
    };
  };

  const handleFinishWizard = async () => {
    setIsSaving(true);
    setSaveError('');
    try {
      const config = buildConfig();
      const saved = await onSaveCase(config);
      setSavedConfig(saved);
      setIsCompleted(true);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save this case.');
    } finally {
      setIsSaving(false);
    }
  };

  // Steps breadcrumb
  const stepsList = [
    { number: 1, title: 'Surgery Type' },
    { number: 2, title: 'Surgical Stage' },
    { number: 3, title: 'Anatomical Region' },
    { number: 4, title: 'Patient Anatomy' },
    { number: 5, title: 'Instrument' },
    { number: 6, title: 'Safety Zones' },
  ];

  if (isCompleted) {
    if (!savedConfig) return null;
    return (
      <SummaryCard
        config={savedConfig}
        patient={patient}
        doctor={doctor}
        onEditStep={(step) => {
          setIsCompleted(false);
          setSavedConfig(null);
          setCurrentStep(step);
        }}
        onLaunchNavigation={() => onLaunchNavigation(savedConfig)}
      />
    );
  }

  return (
    <div style={{ maxWidth: '960px', margin: '0 auto' }}>
      {/* Wizard Header */}
      <div style={{ marginBottom: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span className="badge-status badge-cyan">Hierarchy Level 4</span>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>• Case Planning Wizard</span>
          </div>

          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Patient: <strong style={{ color: 'var(--text-primary)' }}>{patient.name}</strong> • Surgeon: <strong style={{ color: 'var(--text-primary)' }}>{doctor.name}</strong>
          </span>
        </div>

        <h2 style={{ fontSize: '1.75rem', fontWeight: 800 }}>New Surgical Case Configuration</h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '2px' }}>
          Configure a saved case record. Imaging segmentation, calibrated instrument guidance, and live safety monitoring are not available.
        </p>
      </div>

      {/* Step Progress Indicators */}
      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: 'repeat(6, 1fr)', 
        gap: '8px', 
        marginBottom: '28px',
        padding: '12px 14px',
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '12px'
      }}>
        {stepsList.map(step => {
          const isCurrent = currentStep === step.number;
          const isDone = currentStep > step.number;
          return (
            <div
              key={step.number}
              onClick={() => setCurrentStep(step.number)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer',
                opacity: isCurrent || isDone ? 1 : 0.45,
                transition: 'opacity 0.2s'
              }}
            >
              <div style={{
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                background: isCurrent 
                  ? 'var(--accent-cyan)' 
                  : isDone 
                  ? 'rgba(5, 150, 105, 0.25)' 
                  : 'var(--bg-surface)',
                color: isCurrent 
                  ? 'var(--text-inverse)' 
                  : isDone 
                  ? 'var(--accent-emerald)' 
                  : 'var(--text-secondary)',
                border: isDone ? '1px solid var(--accent-emerald)' : isCurrent ? '1px solid var(--accent-cyan)' : '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '0.75rem',
                flexShrink: 0
              }}>
                {isDone ? <Check size={14} strokeWidth={3} /> : step.number}
              </div>

              <div style={{ minWidth: 0, overflow: 'hidden' }}>
                <span style={{ 
                  display: 'block', 
                  fontSize: '0.625rem', 
                  color: isCurrent ? 'var(--accent-cyan)' : 'var(--text-muted)', 
                  fontWeight: 700, 
                  textTransform: 'uppercase' 
                }}>
                  STEP {step.number}
                </span>
                <span style={{ 
                  display: 'block', 
                  fontSize: '0.75rem', 
                  fontWeight: 600, 
                  color: isCurrent ? 'var(--text-primary)' : 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}>
                  {step.title}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* STEP CONTENT CONTAINER */}
      <div className="medical-card" style={{ padding: '28px', marginBottom: '24px' }}>
        {/* STEP 1: Surgery / Procedure Type */}
        {currentStep === 1 && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
              <span className="badge-status badge-cyan">Step 1 of 6</span>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Surgery / Procedure Type</h3>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '20px' }}>
              Select a procedure type to save with this case. No AI protocol, tracking tolerance, or coordinate frame is initialized.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
              {surgeryTypes.map(item => {
                const isSelected = surgeryType === item.type;
                return (
                  <div
                    key={item.type}
                    onClick={() => setSurgeryType(item.type)}
                    className={`medical-card-interactive ${isSelected ? 'medical-card-selected' : ''}`}
                    style={{ padding: '18px' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '1.5rem' }}>{item.icon}</span>
                        <h4 style={{ fontSize: '1rem', fontWeight: 700, color: isSelected ? 'var(--accent-cyan)' : 'var(--text-primary)' }}>
                          {item.type}
                        </h4>
                      </div>
                      {isSelected && <CheckCircle2 size={18} color="var(--accent-cyan)" />}
                    </div>
                    <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                      {item.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 2: Surgical Stage */}
        {currentStep === 2 && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
              <span className="badge-status badge-cyan">Step 2 of 6</span>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Surgical Stage</h3>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '20px' }}>
              Select a procedure-stage label for this case record. It does not activate instrument tracking, depth sensing, or alerts.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
              {surgicalStages.map(stageItem => {
                const isSelected = surgicalStage === stageItem.stage;
                return (
                  <div
                    key={stageItem.stage}
                    onClick={() => setSurgicalStage(stageItem.stage)}
                    className={`medical-card-interactive ${isSelected ? 'medical-card-selected' : ''}`}
                    style={{ padding: '16px' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span className="font-mono-telemetry" style={{ 
                        fontSize: '0.7rem', 
                        color: isSelected ? 'var(--accent-cyan)' : 'var(--text-muted)', 
                        fontWeight: 700 
                      }}>
                        STAGE 0{stageItem.order}
                      </span>
                      {isSelected && <CheckCircle2 size={18} color="var(--accent-cyan)" />}
                    </div>
                    <h4 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '4px', color: isSelected ? 'var(--accent-cyan)' : 'var(--text-primary)' }}>
                      {stageItem.stage}
                    </h4>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.35 }}>
                      {stageItem.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 3: Anatomical Region */}
        {currentStep === 3 && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
              <span className="badge-status badge-cyan">Step 3 of 6</span>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Anatomical Region & Target Site</h3>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '20px' }}>
              Specify the jaw arch, anatomical sector, and target tooth for the case record. This does not register or align imaging.
            </p>

            {/* Region Selector */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px', marginBottom: '24px' }}>
              {anatomicalRegions.map(reg => {
                const isSelected = anatomicalRegion === reg.region;
                return (
                  <div
                    key={reg.region}
                    onClick={() => {
                      setAnatomicalRegion(reg.region);
                      if (reg.region === 'Maxilla (Upper Jaw)') {
                        setSelectedTooth(14);
                        setQuadrant('Upper Left (Q2)');
                      } else {
                        setSelectedTooth(19);
                        setQuadrant('Lower Left (Q3)');
                      }
                    }}
                    className={`medical-card-interactive ${isSelected ? 'medical-card-selected' : ''}`}
                    style={{ padding: '14px' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.85rem', color: isSelected ? 'var(--accent-cyan)' : 'var(--text-primary)' }}>
                        {reg.region}
                      </span>
                      {isSelected && <Check size={16} color="var(--accent-cyan)" />}
                    </div>
                    <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {reg.desc}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Interactive Dental Tooth Chart */}
            <div style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '12px',
              padding: '20px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <div>
                  <h4 style={{ fontSize: '0.95rem', fontWeight: 700 }}>Interactive FDI Dental Tooth Chart</h4>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Select a tooth number to add it to this case record</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Selected Tooth:</span>
                  <span className="font-mono-telemetry" style={{ 
                    fontSize: '0.9rem', 
                    background: 'rgba(2, 132, 199, 0.15)', 
                    color: 'var(--accent-cyan)', 
                    padding: '2px 10px', 
                    borderRadius: '6px', 
                    fontWeight: 700 
                  }}>
                    #{selectedTooth} ({quadrant})
                  </span>
                </div>
              </div>

              {/* Upper Arch (Maxilla) */}
              <div style={{ marginBottom: '12px' }}>
                <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', display: 'block', textAlign: 'center', marginBottom: '6px' }}>
                  MAXILLARY ARCH (UPPER)
                </span>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '4px', flexWrap: 'wrap' }}>
                  {[18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28].map(toothNum => (
                    <button
                      key={toothNum}
                      type="button"
                      onClick={() => {
                        setSelectedTooth(toothNum);
                        setAnatomicalRegion('Maxilla (Upper Jaw)');
                        setQuadrant(toothNum <= 18 ? 'Upper Right (Q1)' : 'Upper Left (Q2)');
                      }}
                      style={{
                        width: '36px',
                        height: '42px',
                        borderRadius: '6px',
                        background: selectedTooth === toothNum ? 'var(--accent-cyan)' : 'var(--bg-secondary)',
                        color: selectedTooth === toothNum ? 'var(--text-inverse)' : 'var(--text-secondary)',
                        border: selectedTooth === toothNum ? '2px solid var(--accent-cyan)' : '1px solid var(--border-subtle)',
                        fontWeight: 700,
                        fontSize: '0.75rem',
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                    >
                      {toothNum}
                    </button>
                  ))}
                </div>
              </div>

              {/* Lower Arch (Mandible) */}
              <div>
                <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', display: 'block', textAlign: 'center', marginBottom: '6px' }}>
                  MANDIBULAR ARCH (LOWER)
                </span>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '4px', flexWrap: 'wrap' }}>
                  {[48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38].map(toothNum => (
                    <button
                      key={toothNum}
                      type="button"
                      onClick={() => {
                        setSelectedTooth(toothNum);
                        setAnatomicalRegion(toothNum >= 31 ? 'Mandible (Lower Jaw)' : 'Maxilla (Upper Jaw)');
                        setQuadrant(Math.floor(toothNum / 10) === 3 ? 'Lower Left (Q3)' : 'Lower Right (Q4)');
                      }}
                      style={{
                        width: '36px',
                        height: '42px',
                        borderRadius: '6px',
                        background: selectedTooth === toothNum ? 'var(--accent-cyan)' : 'var(--bg-secondary)',
                        color: selectedTooth === toothNum ? 'var(--text-inverse)' : 'var(--text-secondary)',
                        border: selectedTooth === toothNum ? '2px solid var(--accent-cyan)' : '1px solid var(--border-subtle)',
                        fontWeight: 700,
                        fontSize: '0.75rem',
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                    >
                      {toothNum}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: Patient-Specific Anatomy */}
        {currentStep === 4 && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
              <span className="badge-status badge-cyan">Step 4 of 6</span>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Patient-Specific Anatomy</h3>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '20px' }}>
              Enter values transcribed from a clinician-reviewed CBCT report. Uploaded CBCT files are stored, but this application does not segment or interpret them.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '18px', marginBottom: '18px' }}>
              {/* Bone Density (Misch Classification) */}
              <div>
                <label className="form-label">Bone Density (Misch Classification) *</label>
                <select
                  className="form-input"
                  value={boneDensity}
                  onChange={e => setBoneDensity(e.target.value as BoneDensityType)}
                >
                  <option value="Not assessed">Not assessed from imaging</option>
                  <option value="D1 (Dense Cortical)">D1 (Dense Cortical &gt;1250 HU - Anterior Mandible)</option>
                  <option value="D2 (Thick Porous Cortical)">D2 (Thick Porous Cortical 850-1250 HU - Mandible/Maxilla)</option>
                  <option value="D3 (Thin Porous Cortical)">D3 (Thin Porous Cortical 350-850 HU - Posterior Maxilla)</option>
                  <option value="D4 (Fine Trabecular)">D4 (Fine Trabecular 150-350 HU - Soft Tuberosity)</option>
                </select>
              </div>

              <div className="medical-card" style={{ padding: '14px', marginBottom: '18px' }}>
                <strong style={{ display: 'block', marginBottom: '5px', fontSize: '0.82rem' }}>Target-tooth dimensions from CBCT report (optional)</strong>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.72rem', margin: '0 0 12px' }}>
                  Enter clinician-measured values for tooth #{selectedTooth ?? '—'}. These are saved as user-provided report inputs; the app does not extract, verify, or build a 3D tooth model from them.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                  {([
                    ['mesiodistalWidthMm', 'Mesiodistal width (mm)'],
                    ['buccolingualWidthMm', 'Buccolingual width (mm)'],
                    ['crownHeightMm', 'Crown height (mm)'],
                    ['rootLengthMm', 'Root length (mm)'],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="form-label">
                      {label}
                      <input
                        type="number"
                        className="form-input"
                        min="0.1"
                        max="100"
                        step="0.1"
                        value={toothDimensions[field]}
                        onChange={event => setToothDimensions(previous => ({
                          ...previous,
                          [field]: event.target.value === '' ? '' : Number(event.target.value),
                        }))}
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Bone Shape / Ridge Width */}
              <div>
                <label className="form-label">Bone Morphology / Ridge Envelope *</label>
                <select
                  className="form-input"
                  value={boneShape}
                  onChange={e => setBoneShape(e.target.value as BoneShapeType)}
                >
                  <option value="Not assessed">Not assessed from imaging</option>
                  <option value="Type A (Abundant)">Type A: Abundant bone (&gt;6mm width, &gt;12mm height)</option>
                  <option value="Type B (Barely Sufficient)">Type B: Barely sufficient (5-6mm width, 10-12mm height)</option>
                  <option value="Type C (Compromised)">Type C: Compromised ridge (&lt;5mm width, graft recommended)</option>
                  <option value="Type D (Deficient)">Type D: Severe basal atrophy (severe deficiency)</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '18px', marginBottom: '18px' }}>
              <div>
                <label className="form-label">Nerve Location & Canal Offset</label>
                <input
                  type="text"
                  className="form-input"
                  value={nerveLocation}
                  onChange={e => setNerveLocation(e.target.value)}
                  placeholder="e.g. Inferior alveolar canal 3.8mm below apex"
                />
              </div>

              <div>
                <label className="form-label">Maxillary Sinus Position</label>
                <input
                  type="text"
                  className="form-input"
                  value={sinusPosition}
                  onChange={e => setSinusPosition(e.target.value)}
                  placeholder="e.g. Pneumatized sinus floor, 4.2mm residual ridge"
                />
              </div>
            </div>

            <div>
              <label className="form-label">Root Structure (Adjacent Teeth)</label>
              <input
                type="text"
                className="form-input"
                style={{ marginBottom: '18px' }}
                value={rootStructure}
                onChange={e => setRootStructure(e.target.value)}
                placeholder="e.g. Dilacerated mesial root on #18"
              />
            </div>

            {/* Existing Anatomical Conditions checkboxes */}
            <div>
              <label className="form-label">Existing Anatomical Conditions</label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                {[
                  'Healed socket with trabeculated bone',
                  'Immediate post-extraction socket',
                  'Mild buccal plate resorption',
                  'Knife-edge alveolar crest',
                  'Schneiderian membrane septa',
                  'Periapical osteolytic lesion'
                ].map((condition) => {
                  const checked = selectedConditions.includes(condition);
                  return (
                    <div
                      key={condition}
                      onClick={() => {
                        if (checked) {
                          setSelectedConditions(selectedConditions.filter(c => c !== condition));
                        } else {
                          setSelectedConditions([...selectedConditions, condition]);
                        }
                      }}
                      style={{
                        padding: '10px 12px',
                        background: checked ? 'rgba(2, 132, 199, 0.1)' : 'var(--bg-surface)',
                        border: checked ? '1px solid var(--accent-cyan)' : '1px solid var(--border-subtle)',
                        borderRadius: '8px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        cursor: 'pointer',
                        fontSize: '0.8rem',
                        color: checked ? 'var(--accent-cyan)' : 'var(--text-secondary)'
                      }}
                    >
                      <div style={{
                        width: '16px',
                        height: '16px',
                        borderRadius: '4px',
                        border: checked ? '1px solid var(--accent-cyan)' : '1px solid var(--text-muted)',
                        background: checked ? 'var(--accent-cyan)' : 'transparent',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--text-inverse)',
                        fontSize: '0.7rem',
                        fontWeight: 800
                      }}>
                        {checked && '✓'}
                      </div>
                      <span>{condition}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* STEP 5: Instrument Selection */}
        {currentStep === 5 && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
              <span className="badge-status badge-cyan">Step 5 of 6</span>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Instrument Selection</h3>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '20px' }}>
              Enter the planned instrument configuration. No calibration, tracking, or motor telemetry is connected.
            </p>

            {/* Instrument Type Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px', marginBottom: '24px' }}>
              {instruments.map(inst => {
                const isSelected = instrumentType === inst.type;
                return (
                  <div
                    key={inst.type}
                    onClick={() => {
                      setInstrumentType(inst.type);
                      setDrillDiameter(inst.defaultDia);
                      setDrillLength(inst.defaultLen);
                      setRpmLimit(inst.rpm);
                      setTorqueLimit(inst.torque);
                    }}
                    className={`medical-card-interactive ${isSelected ? 'medical-card-selected' : ''}`}
                    style={{ padding: '14px' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.875rem', color: isSelected ? 'var(--accent-cyan)' : 'var(--text-primary)' }}>
                        {inst.type}
                      </span>
                      {isSelected && <Check size={16} color="var(--accent-cyan)" />}
                    </div>
                    <p style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {inst.defaultModel}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Handpiece Caliber & Telemetry Controls */}
            <div style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '12px',
              padding: '20px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Wrench size={18} color="var(--accent-cyan)" />
                  <h4 style={{ fontSize: '0.95rem', fontWeight: 700 }}>Instrument plan specifications</h4>
                </div>
                <span style={{ 
                  fontSize: '0.72rem', 
                  color: 'var(--text-muted)',
                  fontWeight: 700, 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: '4px' 
                }}>
                  <CheckCircle2 size={14} /> NO TRACKING DEVICE CONNECTED
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px' }}>
                <div>
                  <label className="form-label">Drill / Bur Caliber (Ø mm)</label>
                  <select
                    className="form-input font-mono-telemetry"
                    value={drillDiameter}
                    onChange={e => setDrillDiameter(parseFloat(e.target.value))}
                  >
                    <option value="2.0">Ø 2.0 mm (Pilot Drill)</option>
                    <option value="2.8">Ø 2.8 mm (Twist Drill)</option>
                    <option value="3.2">Ø 3.2 mm (Osteotomy Former)</option>
                    <option value="3.65">Ø 3.65 mm (Dense Bone Shaper)</option>
                    <option value="4.2">Ø 4.2 mm (Final Profile Drill)</option>
                  </select>
                </div>

                <div>
                  <label className="form-label">Planned Stopper Length (mm)</label>
                  <select
                    className="form-input font-mono-telemetry"
                    value={drillLength}
                    onChange={e => setDrillLength(parseFloat(e.target.value))}
                  >
                    <option value="8.0">8.0 mm</option>
                    <option value="10.0">10.0 mm</option>
                    <option value="11.5">11.5 mm (Standard Mandible)</option>
                    <option value="13.0">13.0 mm</option>
                    <option value="16.0">16.0 mm (Zygomatic)</option>
                  </select>
                </div>

                <div>
                  <label className="form-label">Handpiece RPM Threshold</label>
                  <input
                    type="number"
                    className="form-input font-mono-telemetry"
                    value={rpmLimit}
                    onChange={e => setRpmLimit(parseInt(e.target.value) || 0)}
                  />
                </div>

                <div>
                  <label className="form-label">Max Torque Limit (N·cm)</label>
                  <input
                    type="number"
                    className="form-input font-mono-telemetry"
                    value={torqueLimit}
                    onChange={e => setTorqueLimit(parseInt(e.target.value) || 0)}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 6: Risk Structures / Safety Zones */}
        {currentStep === 6 && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
              <span className="badge-status badge-cyan">Step 6 of 6</span>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Risk Structures / Safety Zones</h3>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '20px' }}>
              Select structures for case review only. Selections do not indicate detection, tracking, proximity, or a safety assessment.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: '14px' }}>
              {riskZones.map(risk => {
                return (
                  <div
                    key={risk.structure}
                    style={{
                      background: risk.enabled ? 'var(--bg-surface-elevated)' : 'var(--bg-surface)',
                      border: risk.enabled ? '1px solid var(--accent-amber)' : '1px solid var(--border-subtle)',
                      borderRadius: '10px',
                      padding: '16px',
                      transition: 'all 0.2s'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <input
                          type="checkbox"
                          checked={risk.enabled}
                          onChange={() => toggleRiskStructure(risk.structure)}
                          style={{ width: '17px', height: '17px', cursor: 'pointer', accentColor: 'var(--accent-cyan)' }}
                        />
                        <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: risk.enabled ? 'var(--accent-amber)' : 'var(--text-secondary)' }}>
                          {risk.structure}
                        </h4>
                      </div>

                      {risk.enabled && (
                        <span className="badge-status badge-amber" style={{ fontSize: '0.65rem' }}>
                          SELECTED
                        </span>
                      )}
                    </div>

                    <p style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '12px', lineHeight: 1.3 }}>
                      {risk.description}
                    </p>

                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Navigation Wizard Footer Buttons */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          {currentStep > 1 ? (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setCurrentStep(currentStep - 1)}
            >
              <ArrowLeft size={16} />
              <span>Previous Step</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary"
              onClick={onCancel}
            >
              <span>Back to Patients</span>
            </button>
          )}
        </div>

        <div>
          {currentStep < 6 ? (
            <button
              type="button"
              className="btn-primary"
              onClick={() => setCurrentStep(currentStep + 1)}
              style={{ padding: '12px 26px' }}
            >
              <span>Continue to Step {currentStep + 1}</span>
              <ArrowRight size={16} />
            </button>
          ) : (
            <>
              {saveError && <p role="alert" style={{ color: 'var(--accent-rose)', marginRight: '12px' }}>{saveError}</p>}
              <button
                type="button"
                className="btn-primary"
                onClick={handleFinishWizard}
                disabled={isSaving}
                style={{
                  padding: '12px 28px',
                  fontSize: '0.95rem',
                  background: 'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-cyan) 100%)',
                  color: 'var(--text-inverse)',
                  boxShadow: '0 4px 14px rgba(2, 132, 199, 0.3)'
                }}
              >
                <Sparkles size={18} />
                <span>{isSaving ? 'Saving case…' : 'Save case configuration'}</span>
                <ArrowRight size={18} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
