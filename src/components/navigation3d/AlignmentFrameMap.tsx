import React, { useEffect, useMemo, useRef } from 'react';
import type { SurgicalCaseConfig } from '../../types';
import type { ResearchPlan } from '../../api';
import {
  buildAlignmentPoints,
  instrumentPositionAt,
  toothArchPosition,
  type AlignmentPoint,
} from '../../lib/surgicalPhases';

interface AlignmentFrameMapProps {
  caseConfig: SurgicalCaseConfig;
  plan: ResearchPlan | null;
  /** Procedure progress 0..1 derived from video playback time. */
  progress: number;
  /** Whether the mandatory hold for the current phase is active. */
  inHold: boolean;
}

const COLORS = {
  entry: '#d97706',
  checkpoint: '#0284c7',
  target: '#059669',
  instrument: '#dc2626',
  arch: '#94a3b8',
  axis: 'rgba(2, 132, 199, 0.5)',
};

export const AlignmentFrameMap: React.FC<AlignmentFrameMapProps> = ({
  caseConfig,
  plan,
  progress,
  inHold,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const points = useMemo(
    () => buildAlignmentPoints(caseConfig, plan),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [caseConfig.id, plan],
  );
  const arch = useMemo(() => toothArchPosition(caseConfig, 0), [caseConfig]);
  const instrument = useMemo(
    () => instrumentPositionAt(points, progress),
    [points, progress],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const draw = () => {
      const { width, height } = canvas;
      context.clearRect(0, 0, width, height);
      const px = (value: number) => value * width;
      const py = (value: number) => value * height;

      // Schematic arch curve through the target tooth area.
      context.beginPath();
      const isUpper = arch.y < 0.5;
      context.moveTo(px(0.08), py(isUpper ? 0.62 : 0.38));
      context.quadraticCurveTo(px(0.5), py(isUpper ? 0.18 : 0.82), px(0.92), py(isUpper ? 0.62 : 0.38));
      context.strokeStyle = COLORS.arch;
      context.lineWidth = 2;
      context.setLineDash([6, 5]);
      context.stroke();
      context.setLineDash([]);

      // Plan axis polyline through sorted points.
      const ordered = [...points].sort((a, b) => a.fraction - b.fraction);
      if (ordered.length > 1) {
        context.beginPath();
        ordered.forEach((point, index) => {
          if (index === 0) context.moveTo(px(point.x), py(point.y));
          else context.lineTo(px(point.x), py(point.y));
        });
        context.strokeStyle = COLORS.axis;
        context.lineWidth = 2;
        context.stroke();
      }

      // Waypoint markers: completed / active / upcoming states.
      points.forEach(point => drawPoint(context, point, px, py, progress));

      // Instrument waypoint interpolated along the plan.
      const ix = px(instrument.x);
      const iy = py(instrument.y);
      context.beginPath();
      context.arc(ix, iy, Math.max(7, width * 0.018), 0, Math.PI * 2);
      context.fillStyle = inHold ? '#d97706' : COLORS.instrument;
      context.fill();
      context.lineWidth = 2.5;
      context.strokeStyle = '#ffffff';
      context.stroke();
      if (inHold) {
        context.beginPath();
        context.arc(ix, iy, Math.max(11, width * 0.026), 0, Math.PI * 2);
        context.strokeStyle = 'rgba(217, 119, 6, 0.55)';
        context.lineWidth = 2;
        context.stroke();
      }
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(rect.width * ratio));
      canvas.height = Math.max(1, Math.round(rect.height * ratio));
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, instrument.x, instrument.y, progress, inHold]);

  return (
    <div className="alignment-map">
      <canvas ref={canvasRef} aria-label="Schematic alignment frame map synced to video playback" />
      <div className="alignment-map__legend">
        <span><i className="alignment-map__swatch alignment-map__swatch--entry" />Entry</span>
        <span><i className="alignment-map__swatch alignment-map__swatch--checkpoint" />Checkpoints</span>
        <span><i className="alignment-map__swatch alignment-map__swatch--target" />Target</span>
        <span><i className="alignment-map__swatch alignment-map__swatch--instrument" />Instrument</span>
      </div>
    </div>
  );
};

function drawPoint(
  context: CanvasRenderingContext2D,
  point: AlignmentPoint,
  px: (value: number) => number,
  py: (value: number) => number,
  progress: number,
) {
  const x = px(point.x);
  const y = py(point.y);
  const completed = progress >= point.fraction;
  const isActive = !completed && point.kind !== 'target' ||
    (point.kind === 'target' && Math.abs(progress - point.fraction) < 0.02);

  context.beginPath();
  context.arc(x, y, point.kind === 'target' ? 7 : 5.5, 0, Math.PI * 2);
  context.fillStyle = COLORS[point.kind];
  if (!completed && point.kind !== 'target') context.globalAlpha = 0.45;
  context.fill();
  context.globalAlpha = 1;
  context.lineWidth = 1.8;
  context.strokeStyle = '#ffffff';
  context.stroke();

  if (completed || isActive) {
    context.font = '600 10px system-ui, sans-serif';
    context.fillStyle = '#334155';
    context.textAlign = 'center';
    context.fillText(point.label, x, y - 10);
  }
}
