import type { SurgicalCaseConfig, SurgeryType } from '../types';
import type { ResearchPlan } from '../api';

export type PhaseAction =
  | 'position'
  | 'approach'
  | 'incise'
  | 'osteotomy'
  | 'manipulate'
  | 'place'
  | 'verify'
  | 'close';

export interface SurgicalPhase {
  id: string;
  name: string;
  action: PhaseAction;
  /** Short imperative shown to the surgeon for this phase. */
  guidance: string;
  /** Directional cue, e.g. which way to move or whether to hold. */
  directionCue: string;
  /** Recommended phase length in seconds for an uncomplicated procedure. */
  typicalDurationSec: number;
  /** Mandatory pause inside the phase (irrigation, verification, hemostasis). */
  holdSec?: number;
  holdReason?: string;
}

const PHASES: Record<SurgeryType, SurgicalPhase[]> = {
  'Implant Placement': [
    {
      id: 'positioning', name: 'Patient positioning & draping', action: 'position',
      guidance: 'Confirm head position, airway access, and sterile field before instrumentation.',
      directionCue: 'Hold — no instrument motion',
      typicalDurationSec: 300,
    },
    {
      id: 'flap', name: 'Flap design & incision', action: 'incise',
      guidance: 'Raise a full-thickness flap with releasing incisions remote from the site.',
      directionCue: 'Advance along planned entry axis',
      typicalDurationSec: 240,
    },
    {
      id: 'osteotomy', name: 'Osteotomy preparation', action: 'osteotomy',
      guidance: 'Prepare the site with graduated drills under continuous irrigation.',
      directionCue: 'Advance incrementally along planned axis',
      typicalDurationSec: 480,
      holdSec: 20,
      holdReason: 'Pause for irrigation and depth verification after each drill step.',
    },
    {
      id: 'implant', name: 'Implant insertion', action: 'place',
      guidance: 'Insert the implant to planned depth at controlled torque.',
      directionCue: 'Advance slowly along planned axis',
      typicalDurationSec: 180,
      holdSec: 15,
      holdReason: 'Hold at final depth for seating verification before torque check.',
    },
    {
      id: 'verify', name: 'Verification', action: 'verify',
      guidance: 'Confirm position, angulation, and stability against the saved plan.',
      directionCue: 'Hold — compare against plan checkpoints',
      typicalDurationSec: 120,
    },
    {
      id: 'closure', name: 'Closure', action: 'close',
      guidance: 'Approximate tissues and confirm hemostasis.',
      directionCue: 'Retract gently while closing',
      typicalDurationSec: 240,
    },
  ],
  'Tooth Extraction': [
    {
      id: 'positioning', name: 'Patient positioning & assessment', action: 'position',
      guidance: 'Confirm tooth mobility, root morphology, and adjacent anatomy.',
      directionCue: 'Hold — no instrument motion',
      typicalDurationSec: 240,
    },
    {
      id: 'luxation', name: 'Luxation', action: 'manipulate',
      guidance: 'Luxate the tooth within the periodontal ligament space.',
      directionCue: 'Rock gently — avoid axial force',
      typicalDurationSec: 300,
    },
    {
      id: 'elevation', name: 'Elevation & delivery', action: 'manipulate',
      guidance: 'Elevate and deliver the tooth along its long axis.',
      directionCue: 'Advance along extraction path',
      typicalDurationSec: 300,
      holdSec: 15,
      holdReason: 'Pause if resistance increases; reassess before continuing.',
    },
    {
      id: 'socket', name: 'Socket inspection', action: 'verify',
      guidance: 'Inspect the socket for retained roots and sharp bone edges.',
      directionCue: 'Hold — inspect before closure',
      typicalDurationSec: 120,
    },
    {
      id: 'closure', name: 'Hemostasis & closure', action: 'close',
      guidance: 'Achieve hemostasis and place closure if indicated.',
      directionCue: 'Retract gently while closing',
      typicalDurationSec: 180,
    },
  ],
  'Endodontic Surgery': [
    {
      id: 'positioning', name: 'Positioning & flap planning', action: 'position',
      guidance: 'Position the patient and plan the mucoperiosteal flap.',
      directionCue: 'Hold — no instrument motion',
      typicalDurationSec: 240,
    },
    {
      id: 'flap', name: 'Flap reflection', action: 'incise',
      guidance: 'Reflect a full-thickness flap to expose the surgical site.',
      directionCue: 'Advance along planned entry axis',
      typicalDurationSec: 240,
    },
    {
      id: 'osteotomy', name: 'Osteotomy window', action: 'osteotomy',
      guidance: 'Create the bony window with controlled removal of cortical bone.',
      directionCue: 'Advance incrementally; irrigate continuously',
      typicalDurationSec: 360,
      holdSec: 15,
      holdReason: 'Pause to confirm window position relative to the apex.',
    },
    {
      id: 'resection', name: 'Root-end resection & preparation', action: 'manipulate',
      guidance: 'Resect the root end and prepare the retrograde cavity.',
      directionCue: 'Hold steady at target depth',
      typicalDurationSec: 300,
    },
    {
      id: 'retrofill', name: 'Retrograde filling', action: 'place',
      guidance: 'Place and condense the retrograde filling material.',
      directionCue: 'Advance along resection axis',
      typicalDurationSec: 180,
    },
    {
      id: 'closure', name: 'Flap closure', action: 'close',
      guidance: 'Reposition and suture the flap.',
      directionCue: 'Retract gently while closing',
      typicalDurationSec: 240,
    },
  ],
  'Bone Grafting': [
    {
      id: 'positioning', name: 'Positioning & defect assessment', action: 'position',
      guidance: 'Confirm defect dimensions and adjacent anatomy before grafting.',
      directionCue: 'Hold — no instrument motion',
      typicalDurationSec: 300,
    },
    {
      id: 'access', name: 'Access & debridement', action: 'incise',
      guidance: 'Reflect tissues and debride the defect of granulation tissue.',
      directionCue: 'Advance along planned entry axis',
      typicalDurationSec: 300,
    },
    {
      id: 'space', name: 'Space maintenance', action: 'manipulate',
      guidance: 'Place membranes or tenting materials to maintain the graft space.',
      directionCue: 'Position at planned depth, then hold',
      typicalDurationSec: 240,
    },
    {
      id: 'graft', name: 'Graft placement', action: 'place',
      guidance: 'Fill the defect with graft material in incremental layers.',
      directionCue: 'Advance incrementally; do not overfill',
      typicalDurationSec: 300,
      holdSec: 15,
      holdReason: 'Pause between layers to verify graft distribution.',
    },
    {
      id: 'closure', name: 'Coverage & closure', action: 'close',
      guidance: 'Cover the graft and achieve tension-free closure.',
      directionCue: 'Retract gently while closing',
      typicalDurationSec: 240,
    },
  ],
  'Periodontal Surgery': [
    {
      id: 'positioning', name: 'Positioning & assessment', action: 'position',
      guidance: 'Confirm probing depths, furcation involvement, and flap design.',
      directionCue: 'Hold — no instrument motion',
      typicalDurationSec: 240,
    },
    {
      id: 'flap', name: 'Flap reflection', action: 'incise',
      guidance: 'Reflect a full-thickness flap for access to the defect.',
      directionCue: 'Advance along planned entry axis',
      typicalDurationSec: 240,
    },
    {
      id: 'debridement', name: 'Debridement', action: 'manipulate',
      guidance: 'Remove granulation tissue and perform root conditioning.',
      directionCue: 'Advance slowly along root surfaces',
      typicalDurationSec: 360,
      holdSec: 15,
      holdReason: 'Pause for irrigation and visualization of the defect.',
    },
    {
      id: 'regeneration', name: 'Regenerative materials', action: 'place',
      guidance: 'Place barrier membranes or regenerative graft materials as planned.',
      directionCue: 'Position at planned depth, then hold',
      typicalDurationSec: 240,
    },
    {
      id: 'closure', name: 'Flap repositioning & suturing', action: 'close',
      guidance: 'Reposition the flap and place sutures for primary closure.',
      directionCue: 'Retract gently while closing',
      typicalDurationSec: 300,
    },
  ],
};

export function phasesForCase(caseConfig: SurgicalCaseConfig): SurgicalPhase[] {
  return PHASES[caseConfig.surgeryType] ?? PHASES['Implant Placement'];
}

export function totalRecommendedSec(phases: SurgicalPhase[]): number {
  return phases.reduce((sum, phase) => sum + phase.typicalDurationSec, 0);
}

export interface PhaseSpan {
  phase: SurgicalPhase;
  /** Fraction of the normalized procedure timeline covered by this phase [0,1]. */
  startFraction: number;
  endFraction: number;
  /** Fraction at which the mandatory hold begins, or null. */
  holdStartFraction: number | null;
  holdEndFraction: number | null;
}

export function buildPhaseSpans(phases: SurgicalPhase[]): PhaseSpan[] {
  const total = totalRecommendedSec(phases);
  let cursor = 0;
  return phases.map(phase => {
    const start = cursor / total;
    const phaseEnd = (cursor + phase.typicalDurationSec) / total;
    let holdStart: number | null = null;
    let holdEnd: number | null = null;
    if (phase.holdSec) {
      holdStart = (cursor + phase.typicalDurationSec * 0.6) / total;
      holdEnd = Math.min(phaseEnd, holdStart + phase.holdSec / total);
    }
    cursor += phase.typicalDurationSec;
    return { phase, startFraction: start, endFraction: phaseEnd, holdStartFraction: holdStart, holdEndFraction: holdEnd };
  });
}

export function phaseAtFraction(spans: PhaseSpan[], fraction: number): { span: PhaseSpan; inHold: boolean } {
  const clamped = Math.min(1, Math.max(0, fraction));
  const span = spans.find(item => clamped >= item.startFraction && clamped < item.endFraction)
    ?? spans[spans.length - 1];
  const inHold = span.holdStartFraction !== null && span.holdEndFraction !== null
    && clamped >= span.holdStartFraction && clamped < span.holdEndFraction;
  return { span, inHold };
}

export interface AlignmentPoint {
  id: string;
  label: string;
  /** Normalized schematic coordinates on the frame map, 0..1. */
  x: number;
  y: number;
  kind: 'entry' | 'checkpoint' | 'target' | 'instrument';
  fraction: number;
}

/**
 * Builds the procedural alignment frame from the saved research plan and the
 * case teeth. Coordinates are schematic image-plane positions — they are NOT
 * registered to CBCT anatomy or the camera.
 */
export function buildAlignmentPoints(
  caseConfig: SurgicalCaseConfig,
  plan: ResearchPlan | null,
): AlignmentPoint[] {
  const points: AlignmentPoint[] = [];
  const teeth = caseConfig.targetTeeth ?? [];
  const toothIndex = Math.max(0, teeth.indexOf(teeth[0] ?? 0));

  // Anchor the schematic map on the target tooth arch position.
  const arch = toothArchPosition(caseConfig, toothIndex);

  if (plan) {
    const entry = projectPlanPoint(plan, plan.entryPointMm, arch);
    const target = projectPlanPoint(plan, plan.targetPointMm, arch);
    points.push({ id: 'entry', label: 'Entry', x: entry.x, y: entry.y, kind: 'entry', fraction: 0 });
    points.push({ id: 'target', label: 'Target', x: target.x, y: target.y, kind: 'target', fraction: 1 });
    plan.checkpoints.forEach((checkpoint, index) => {
      const point = projectPlanPoint(plan, checkpoint.pointMm, arch);
      points.push({
        id: `cp-${index + 1}`,
        label: `CP${index + 1}`,
        x: point.x,
        y: point.y,
        kind: 'checkpoint',
        fraction: checkpoint.fraction,
      });
    });
  } else {
    // Without a saved plan, place a single target waypoint on the arch.
    points.push({
      id: 'target', label: `Tooth #${teeth[0] ?? '—'}`, x: arch.x, y: arch.y,
      kind: 'target', fraction: 1,
    });
  }
  return points;
}

/** Interpolated instrument waypoint for a given procedure fraction (0..1). */
export function instrumentPositionAt(
  points: AlignmentPoint[],
  fraction: number,
): { x: number; y: number } {
  const ordered = [...points].sort((a, b) => a.fraction - b.fraction);
  if (ordered.length === 0) return { x: 0.5, y: 0.5 };
  const clamped = Math.min(1, Math.max(0, fraction));
  let previous = ordered[0];
  for (const point of ordered) {
    if (point.fraction > clamped) break;
    previous = point;
  }
  const next = ordered.find(point => point.fraction > clamped) ?? ordered[ordered.length - 1];
  const span = Math.max(1e-6, next.fraction - previous.fraction);
  const local = Math.min(1, Math.max(0, (clamped - previous.fraction) / span));
  // ease slightly for readability
  const eased = local * local * (3 - 2 * local);
  return {
    x: previous.x + (next.x - previous.x) * eased,
    y: previous.y + (next.y - previous.y) * eased,
  };
}

/**
 * Projects a patient-coordinate (LPS mm) plan point into the schematic frame.
 * The plan axis is rendered along the dominant LPS direction anchored at the
 * target tooth position. Schematic only — not registered anatomy.
 */
function projectPlanPoint(
  plan: ResearchPlan,
  pointMm: [number, number, number],
  arch: { x: number; y: number },
): { x: number; y: number } {
  const entry = plan.entryPointMm;
  const target = plan.targetPointMm;
  const delta = target.map((component, index) => component - entry[index]);
  const length = Math.hypot(...delta) || 1;
  const rel = pointMm.map((component, index) => component - entry[index]);
  // Distance along the planned axis, normalized to the plan length.
  const along = rel.reduce((sum, component, index) => sum + component * delta[index], 0) / (length * length);
  // Lateral offset magnitude for readability (perpendicular components).
  const lateral = Math.hypot(...rel.map((component, index) => component - delta[index] * along)) / length;
  const lateralSign = rel[0] - delta[0] * along >= 0 ? 1 : -1;

  // Map the axis onto the schematic: dominant LPS axis → screen direction.
  const dominant = Math.abs(delta[0]) >= Math.abs(delta[1]) && Math.abs(delta[0]) >= Math.abs(delta[2])
    ? 'x'
    : Math.abs(delta[1]) >= Math.abs(delta[2]) ? 'y' : 'z';
  const direction = delta[dominant === 'x' ? 0 : dominant === 'y' ? 1 : 2] >= 0 ? 1 : -1;

  const travel = clamp01(along) * 0.34; // use at most ~1/3 of the frame for the axis
  const spread = Math.min(0.08, lateral * 0.5) * lateralSign;
  const baseX = dominant === 'x' ? arch.x + travel * direction : arch.x + spread;
  const baseY = dominant === 'z' ? arch.y - travel * direction : arch.y + spread * 0.6;
  return { x: clamp01(baseX), y: clamp01(baseY) };
}

function clamp01(value: number): number {
  return Math.min(0.92, Math.max(0.08, value));
}

/**
 * Schematic position of the primary target tooth on a stylized arch.
 * FDI quadrant determines upper/lower and left/right layout.
 */
export function toothArchPosition(
  caseConfig: SurgicalCaseConfig,
  toothSlot = 0,
): { x: number; y: number } {
  const teeth = caseConfig.targetTeeth ?? [];
  const fdi = teeth[toothSlot] ?? teeth[0] ?? 11;
  const quadrant = Math.floor(fdi / 10);
  const position = fdi % 10; // 1 central incisor .. 8 third molar

  const isUpper = quadrant <= 2;
  const isRight = quadrant === 1 || quadrant === 4;

  // Mesiodistal spread across the arch; molars sit further out.
  const spread = (position - 4.5) * 0.085;
  const x = isRight ? 0.5 + spread : 0.5 - spread;

  // Anterior teeth sit toward the front (top of schematic for upper,
  // bottom for lower); posterior curve back toward the center line.
  const anteriority = Math.max(0, (7 - position) * 0.05);
  const baseY = isUpper ? 0.30 : 0.70;
  const y = isUpper ? baseY - anteriority : baseY + anteriority;

  return { x: clamp01(x), y: clamp01(y) };
}
