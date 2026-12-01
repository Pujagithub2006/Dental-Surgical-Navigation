import React, { useMemo } from 'react';
import { PauseCircle } from 'lucide-react';
import type { SurgicalCaseConfig } from '../../types';
import {
  buildPhaseSpans,
  phaseAtFraction,
  phasesForCase,
  totalRecommendedSec,
} from '../../lib/surgicalPhases';

interface SurgicalPhaseTimelineProps {
  caseConfig: SurgicalCaseConfig;
  /** Procedure progress 0..1 derived from video playback time. */
  progress: number;
}

const formatSec = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return minutes > 0 ? `${minutes}m ${rest}s` : `${rest}s`;
};

export const SurgicalPhaseTimeline: React.FC<SurgicalPhaseTimelineProps> = ({
  caseConfig,
  progress,
}) => {
  const phases = useMemo(() => phasesForCase(caseConfig), [caseConfig]);
  const spans = useMemo(() => buildPhaseSpans(phases), [phases]);
  const totalSec = totalRecommendedSec(phases);
  const { span: active, inHold } = phaseAtFraction(spans, progress);

  return (
    <section className="video-navigation__panel surgical-timeline" aria-label="Surgical phase timeline">
      <div className="video-navigation__panel-heading">
        <div>
          <h2>Surgical phase guide</h2>
          <span>
            {caseConfig.surgeryType} · recommended total ~{formatSec(totalSec)}
          </span>
        </div>
        {inHold && (
          <span className="surgical-timeline__hold-badge">
            <PauseCircle size={13} aria-hidden="true" /> HOLD
          </span>
        )}
      </div>

      <div
        className="surgical-timeline__track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        aria-label="Surgical phase progress"
      >
        {spans.map(({ phase, startFraction, endFraction, holdStartFraction, holdEndFraction }) => {
          const isActive = phase.id === active.phase.id;
          return (
            <div
              key={phase.id}
              className={[
                'surgical-timeline__segment',
                isActive ? 'surgical-timeline__segment--active' : '',
              ].join(' ')}
              style={{
                left: `${startFraction * 100}%`,
                width: `${(endFraction - startFraction) * 100}%`,
              }}
              title={`${phase.name} · ~${formatSec(phase.typicalDurationSec)}`}
            >
              {holdStartFraction !== null && holdEndFraction !== null && (
                <div
                  className="surgical-timeline__hold"
                  style={{
                    left: `${((holdStartFraction - startFraction) / (endFraction - startFraction)) * 100}%`,
                    width: `${((holdEndFraction - holdStartFraction) / (endFraction - startFraction)) * 100}%`,
                  }}
                />
              )}
            </div>
          );
        })}
        <div
          className="surgical-timeline__playhead"
          style={{ left: `${progress * 100}%` }}
        />
      </div>

      <div className="surgical-timeline__phase-labels">
        {spans.map(({ phase }) => (
          <span
            key={phase.id}
            className={phase.id === active.phase.id ? 'surgical-timeline__label--active' : ''}
          >
            {phase.name}
          </span>
        ))}
      </div>

      <div className="surgical-timeline__current">
        <strong>{active.phase.name}</strong>
        <p>{active.phase.guidance}</p>
        <p className="surgical-timeline__cue">
          {inHold && active.phase.holdReason
            ? `STOP — ${active.phase.holdReason}`
            : active.phase.directionCue}
        </p>
        {active.phase.holdSec && !inHold && (
          <p className="surgical-timeline__hold-note">
            Includes a planned ~{formatSec(active.phase.holdSec)} hold for verification.
          </p>
        )}
      </div>
    </section>
  );
};
