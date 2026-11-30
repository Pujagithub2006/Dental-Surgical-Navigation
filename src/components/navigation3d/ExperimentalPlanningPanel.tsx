import React, { useEffect, useState } from 'react';
import { Check, Save } from 'lucide-react';
import { api, type CaseRun, type ResearchObservation, type ResearchPlan, type ResearchPlanInput } from '../../api';
import { SurgicalCaseConfig } from '../../types';

interface ExperimentalPlanningPanelProps {
  caseConfig: SurgicalCaseConfig;
  plan: ResearchPlan | null;
  onPlanChange: (plan: ResearchPlan | null) => void;
}

const emptyPoints = {
  entryPointMm: ['', '', ''],
  targetPointMm: ['', '', ''],
  observedEntryPointMm: ['', '', ''],
  observedTipPointMm: ['', '', ''],
};

const toNumbers = (values: string[]) => values.map(Number) as [number, number, number];

export const ExperimentalPlanningPanel: React.FC<ExperimentalPlanningPanelProps> = ({
  caseConfig,
  plan,
  onPlanChange,
}) => {
  const [values, setValues] = useState(() => plan ? {
    ...emptyPoints,
    entryPointMm: plan.entryPointMm.map(String),
    targetPointMm: plan.targetPointMm.map(String),
  } : emptyPoints);
  const [diameter, setDiameter] = useState(() => String(plan?.implantDiameterMm ?? 3.5));
  const [tolerance, setTolerance] = useState(() => String(plan?.configuredToleranceMm ?? 1));
  const [checkpointCount, setCheckpointCount] = useState(() => String(plan?.checkpointCount ?? 4));
  const [observation, setObservation] = useState<ResearchObservation | null>(null);
  const [runs, setRuns] = useState<CaseRun[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!plan) return;
    let active = true;
    void Promise.all([api.caseObservation(caseConfig.id), api.caseRuns(caseConfig.id)])
      .then(([observationResult, runResult]) => {
        if (!active) return;
        setObservation(observationResult.observation);
        setRuns(runResult.runs);
      })
      .catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : 'Phantom comparison could not be loaded.');
      });
    return () => { active = false; };
  }, [caseConfig.id, plan]);

  const savePlan = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const input: ResearchPlanInput = {
        entryPointMm: toNumbers(values.entryPointMm),
        targetPointMm: toNumbers(values.targetPointMm),
        implantDiameterMm: Number(diameter),
        configuredToleranceMm: Number(tolerance),
        checkpointCount: Number(checkpointCount),
      };
      const result = await api.saveCasePlan(caseConfig.id, input);
      onPlanChange(result.plan);
      setObservation(null);
      setNotice('Experimental plan saved. Editing cleared any prior phantom-test approval.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Experimental plan could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const approvePlan = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api.approveCasePlan(caseConfig.id);
      onPlanChange(result.plan);
      setNotice('Marked approved for controlled phantom testing only.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Plan state could not be updated.');
    } finally {
      setBusy(false);
    }
  };

  const saveObservation = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api.saveCaseObservation(caseConfig.id, {
        observedEntryPointMm: toNumbers(values.observedEntryPointMm),
        observedTipPointMm: toNumbers(values.observedTipPointMm),
      });
      setObservation(result.observation);
      setNotice('Manual phantom-coordinate comparison saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Phantom comparison could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const toggleRun = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const activeRun = runs.find(run => run.status === 'open');
      if (activeRun) {
        const result = await api.stopCaseRun(caseConfig.id, activeRun.id);
        setRuns(current => current.map(run => run.id === activeRun.id ? { ...run, ...result.run } : run));
        setNotice('Controlled phantom-test session ended and saved.');
      } else {
        const result = await api.startCaseRun(caseConfig.id);
        setRuns(current => [result.run, ...current]);
        setNotice('Controlled phantom-test session started; no camera tracking is recorded.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Phantom-test session could not be updated.');
    } finally {
      setBusy(false);
    }
  };

  const downloadReport = async () => {
    setBusy(true);
    setError('');
    try {
      const blob = await api.caseResearchReport(caseConfig.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${caseConfig.caseNumber}-research-report.pdf`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Research report could not be generated.');
    } finally {
      setBusy(false);
    }
  };

  const updatePoint = (
    key: keyof typeof emptyPoints,
    axis: number,
    value: string,
  ) => setValues(current => ({
    ...current,
    [key]: current[key].map((component, index) => index === axis ? value : component),
  }));

  return (
    <section className="video-navigation__panel" aria-label="Experimental surgical plan and phantom comparison">
      <div className="video-navigation__panel-heading">
        <div>
          <h2>Phantom planning & comparison</h2>
          <span>Case {caseConfig.caseNumber} · patient-coordinate values entered by user</span>
        </div>
        {plan && <span className="video-navigation__plan-state">{plan.state === 'draft' ? 'DRAFT' : 'PHANTOM ONLY'}</span>}
      </div>

      <p className="video-navigation__disclaimer">
        Enter endpoints in DICOM patient LPS millimetres. This geometric prototype does not derive points from anatomy, recommend implant parameters, or control a device.
      </p>

      <form className="research-plan__form" onSubmit={event => void savePlan(event)}>
        <CoordinateInputs
          title="Planned entry point (LPS mm)"
          values={values.entryPointMm}
          onChange={(axis, value) => updatePoint('entryPointMm', axis, value)}
        />
        <CoordinateInputs
          title="Planned target point (LPS mm)"
          values={values.targetPointMm}
          onChange={(axis, value) => updatePoint('targetPointMm', axis, value)}
        />
        <div className="research-plan__settings">
          <label>
            <span>Implant diameter mm</span>
            <input type="number" min="0.1" max="30" step="0.1" value={diameter} onChange={event => setDiameter(event.currentTarget.value)} />
          </label>
          <label>
            <span>User-set comparison tolerance mm</span>
            <input type="number" min="0" max="50" step="0.1" value={tolerance} onChange={event => setTolerance(event.currentTarget.value)} />
          </label>
          <label>
            <span>Checkpoints</span>
            <input type="number" min="1" max="50" step="1" value={checkpointCount} onChange={event => setCheckpointCount(event.currentTarget.value)} />
          </label>
        </div>
        <button className="video-navigation__button" type="submit" disabled={busy}>
          <Save size={15} aria-hidden="true" /> {busy ? 'Saving…' : 'Save experimental plan'}
        </button>
      </form>

      {plan && (
        <div className="research-plan__saved">
          <div className="research-plan__metrics">
            <span>Calculated plan-axis length: <strong>{plan.plannedLengthMm.toFixed(2)} mm</strong></span>
            <span>Checkpoints: <strong>{plan.checkpointCount}</strong></span>
            <span>Parameters: <strong>manual inputs; not clinically approved</strong></span>
          </div>
          <div className="research-plan__checkpoints">
            {plan.checkpoints.map(checkpoint => (
              <span key={checkpoint.index}>
                CP{checkpoint.index}: [{checkpoint.pointMm.map(value => value.toFixed(2)).join(', ')}] mm
              </span>
            ))}
          </div>
          {plan.state === 'draft' && (
            <button className="video-navigation__button" onClick={() => void approvePlan()} disabled={busy}>
              <Check size={15} aria-hidden="true" /> Mark approved for phantom testing
            </button>
          )}
          {plan.state === 'approved_for_phantom_testing' && (
            <div className="research-plan__run">
              <span>
                Phantom-test sessions recorded: <strong>{runs.length}</strong>
                {runs.some(run => run.status === 'open') ? ' · a session is open' : ''}
              </span>
              <button className="video-navigation__button" onClick={() => void toggleRun()} disabled={busy}>
                {runs.some(run => run.status === 'open') ? 'End phantom-test session' : 'Start phantom-test session'}
              </button>
            </div>
          )}
          <button className="video-navigation__button" onClick={() => void downloadReport()} disabled={busy}>
            Download research summary PDF
          </button>
        </div>
      )}

      {plan && (
        <form className="research-plan__observation" onSubmit={event => void saveObservation(event)}>
          <h3>Manual external phantom measurements</h3>
          <p>These are user-entered coordinates, not camera-derived or independently verified values.</p>
          <CoordinateInputs
            title="Observed phantom entry point (LPS mm)"
            values={values.observedEntryPointMm}
            onChange={(axis, value) => updatePoint('observedEntryPointMm', axis, value)}
          />
          <CoordinateInputs
            title="Observed phantom tip point (LPS mm)"
            values={values.observedTipPointMm}
            onChange={(axis, value) => updatePoint('observedTipPointMm', axis, value)}
          />
          <button className="video-navigation__button" type="submit" disabled={busy}>
            {busy ? 'Calculating…' : 'Calculate & save comparison'}
          </button>
          {observation && (
            <div className="research-plan__metrics">
              <span>Entry difference: <strong>{observation.metrics.entryPointDifferenceMm.toFixed(2)} mm</strong></span>
              <span>Axis angle difference: <strong>{observation.metrics.angularDeviationDeg.toFixed(2)}°</strong></span>
              <span>End-point lateral difference at planned length: <strong>{observation.metrics.terminalLateralDifferenceAtPlannedLengthMm.toFixed(2)} mm</strong></span>
              <span>Entered axis length minus plan: <strong>{observation.metrics.observedLengthMinusPlannedLengthMm.toFixed(2)} mm</strong></span>
              <span>Projected checkpoints: <strong>{observation.metrics.checkpointsProjectedPast} / {plan.checkpointCount}</strong></span>
              <span>Status: <strong>{observation.metrics.comparisonStatus.replaceAll('_', ' ')}</strong></span>
              <small>{observation.metrics.limitation}</small>
            </div>
          )}
        </form>
      )}

      {notice && <p className="video-navigation__status" role="status">{notice}</p>}
      {error && <p className="video-navigation__error" role="alert">{error}</p>}
    </section>
  );
};

const CoordinateInputs: React.FC<{
  title: string;
  values: string[];
  onChange: (axis: number, value: string) => void;
}> = ({ title, values, onChange }) => (
  <fieldset className="research-plan__coordinates">
    <legend>{title}</legend>
    {['X / L', 'Y / P', 'Z / S'].map((axis, index) => (
      <label key={axis}>
        <span>{axis}</span>
        <input
          type="number"
          min="-10000"
          max="10000"
          step="any"
          required
          value={values[index]}
          onChange={event => onChange(index, event.currentTarget.value)}
        />
      </label>
    ))}
  </fieldset>
);
