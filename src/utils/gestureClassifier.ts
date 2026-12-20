import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { Gesture } from '../store/handStore';

const d2 = (a: NormalizedLandmark, b: NormalizedLandmark) => Math.hypot(a.x - b.x, a.y - b.y);
const d3 = (a: NormalizedLandmark, b: NormalizedLandmark) =>
  Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

/**
 * Angle-invariant joint straightness check at `mid` (cosine of angle between prev->mid and mid->next).
 * Returns ~1.0 when straight, < 0.35 when curled/bent. Works regardless of hand rotation!
 */
function jointStraightness(a: NormalizedLandmark, b: NormalizedLandmark, c: NormalizedLandmark): number {
  const v1x = b.x - a.x;
  const v1y = b.y - a.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const l1 = Math.hypot(v1x, v1y);
  const l2 = Math.hypot(v2x, v2y);
  if (l1 < 1e-4 || l2 < 1e-4) return 0;
  return (v1x * v2x + v1y * v2y) / (l1 * l2);
}

function isFingerExtended(
  l: NormalizedLandmark[],
  mcp: number,
  pip: number,
  dip: number,
  tip: number
): boolean {
  const wrist = l[0];
  const tipToWrist = d3(l[tip], wrist);
  const mcpToWrist = d3(l[mcp], wrist);
  const pipAngle = jointStraightness(l[mcp], l[pip], l[dip]);
  const dipAngle = jointStraightness(l[pip], l[dip], l[tip]);
  return tipToWrist > mcpToWrist * 1.28 && pipAngle > 0.35 && dipAngle > 0.25;
}

function isFingerCurled(
  l: NormalizedLandmark[],
  mcp: number,
  pip: number,
  dip: number,
  tip: number
): boolean {
  const wrist = l[0];
  const tipToWrist = d3(l[tip], wrist);
  const pipToWrist = d3(l[pip], wrist);
  const mcpToWrist = d3(l[mcp], wrist);
  const pipAngle = jointStraightness(l[mcp], l[pip], l[dip]);
  return tipToWrist < mcpToWrist * 1.22 || tipToWrist < pipToWrist * 1.06 || pipAngle < 0.22;
}

function getPalmScale(l: NormalizedLandmark[]): number {
  return Math.max(d3(l[0], l[9]) * 0.7, d3(l[5], l[17]), 0.015);
}

function isThumbExtended(l: NormalizedLandmark[]): boolean {
  const palmW = getPalmScale(l);
  const tipToIndexMcp = d2(l[4], l[5]);
  const tipToPinkyMcp = d2(l[4], l[17]);
  const ipToPinkyMcp = d2(l[3], l[17]);
  const thumbStraight = jointStraightness(l[2], l[3], l[4]);
  return tipToIndexMcp > palmW * 0.56 && tipToPinkyMcp > ipToPinkyMcp * 1.03 && thumbStraight > 0.45;
}

function isThumbTucked(l: NormalizedLandmark[]): boolean {
  const palmW = getPalmScale(l);
  const tipToIndexMcp = d2(l[4], l[5]);
  const tipToMiddleMcp = d2(l[4], l[9]);
  return tipToIndexMcp < palmW * 0.52 || tipToMiddleMcp < palmW * 0.58;
}

export interface HandReading {
  gesture: Gesture | null;
  action: 'elementShift' | null;
  /** Mirrored normalized anchor (0..1, y down). */
  nx: number;
  ny: number;
  /** 2D palm length (wrist → middle MCP) used as a depth proxy. */
  palmSize: number;
  /** Palm tilt for directional formations (wall / drill / colossus). */
  roll: number;
  pitch: number;
  isOpenPalm: boolean;
  isFist: boolean;
}

export function readHand(l: NormalizedLandmark[]): HandReading {
  const thumbExt = isThumbExtended(l);
  const thumbTuck = isThumbTucked(l);

  const iE = isFingerExtended(l, 5, 6, 7, 8);
  const mE = isFingerExtended(l, 9, 10, 11, 12);
  const rE = isFingerExtended(l, 13, 14, 15, 16);
  const pE = isFingerExtended(l, 17, 18, 19, 20);

  const iC = isFingerCurled(l, 5, 6, 7, 8);
  const mC = isFingerCurled(l, 9, 10, 11, 12);
  const rC = isFingerCurled(l, 13, 14, 15, 16);
  const pC = isFingerCurled(l, 17, 18, 19, 20);

  const palmW = getPalmScale(l);
  const okDist = d2(l[4], l[8]);

  // Thumb direction in screen space (y increases downward)
  const thumbDx = l[4].x - l[2].x;
  const thumbDy = l[4].y - l[2].y;
  const thumbLen = Math.max(Math.hypot(thumbDx, thumbDy), 1e-4);
  const thumbPointingDown = thumbDy / thumbLen > 0.48;
  const thumbPointingUp = thumbDy / thumbLen < -0.45;

  let gesture: Gesture | null = null;
  let action: 'elementShift' | null = null;

  // 1. OK Sign (Thumb + Index circle, Middle + Ring + Pinky extended) -> Element Shift
  if (okDist < palmW * 0.44 && mE && rE && pE) {
    action = 'elementShift';
  }
  // 2. Pinch Sign (Thumb + Index pinched together, Middle + Ring + Pinky curled) -> Void Singularity Black Hole
  else if (okDist < palmW * 0.46 && mC && rC && pC) {
    gesture = 'blackhole';
  }
  // 3. Shaka / Call-Me Sign (Thumb + Pinky extended, Index + Middle + Ring curled) -> Yin-Yang Twin Dragons
  else if (thumbExt && pE && iC && mC && rC) {
    gesture = 'twindragon';
  }
  // 4. Rock / "I Love You" Sign (Index + Pinky extended, Middle + Ring curled) -> Myriad Ascension
  else if (iE && pE && mC && rC) {
    gesture = 'ascension';
  }
  // 5. Lone Pinky (Pinky only extended) -> Celestial Seraph Sword Wings
  else if (!thumbExt && pE && iC && mC && rC) {
    gesture = 'wings';
  }
  // 6. Thumbs Down (Thumb extended downward, all 4 fingers curled) -> Meteor Rain
  else if (thumbExt && thumbPointingDown && iC && mC && rC && pC) {
    gesture = 'meteor';
  }
  // 7. Thumbs Up (Thumb extended upward, all 4 fingers curled) -> Colossal Heaven-Cleaver
  else if (thumbExt && thumbPointingUp && iC && mC && rC && pC) {
    gesture = 'colossus';
  }
  // 8. Finger Gun (Thumb + Index extended, Middle + Ring + Pinky curled) -> Rapid-Fire Barrage
  else if (thumbExt && iE && mC && rC && pC) {
    gesture = 'barrage';
  }
  // 9. Index Finger Only (Index extended, Thumb + Middle + Ring + Pinky curled) -> Piercing Drill
  else if (!thumbExt && iE && mC && rC && pC) {
    gesture = 'drill';
  }
  // 10. Two-Finger Sword Sign (Index + Middle extended, Ring + Pinky curled) -> Sword Flight
  else if (iE && mE && rC && pC) {
    gesture = 'flight';
  }
  // 11. Three Fingers (Index + Middle + Ring extended, Pinky curled) -> Triple Vortex
  else if (iE && mE && rE && pC) {
    gesture = 'vortex';
  }
  // 12. Four Fingers (4 fingers up, thumb tucked) -> Great Sword Wall
  else if (iE && mE && rE && pE && thumbTuck) {
    gesture = 'wall';
  }
  // 13. Open Palm (all 5 fingers spread) -> Lotus Shield
  else if (iE && mE && rE && pE) {
    gesture = 'lotus';
  }
  // 14. Closed Fist (all 4 main fingers curled) -> Sword Sphere
  else if (iC && mC && rC && pC) {
    gesture = 'sphere';
  }

  let x: number;
  let y: number;
  if (gesture === 'flight' || gesture === 'drill' || gesture === 'barrage') {
    x = l[8].x;
    y = l[8].y;
  } else if (gesture === 'blackhole') {
    x = (l[4].x + l[8].x) * 0.5;
    y = (l[4].y + l[8].y) * 0.5;
  } else {
    x = (l[0].x + l[5].x + l[9].x + l[13].x + l[17].x) / 5;
    y = (l[0].y + l[5].y + l[9].y + l[13].y + l[17].y) / 5;
  }

  // Palm roll & pitch (mirrored X)
  const acrossX = (1 - l[5].x) - (1 - l[17].x);
  const acrossY = -(l[5].y - l[17].y);
  let roll = Math.atan2(acrossY, Math.abs(acrossX) > 0.001 ? acrossX : 0.001);
  if (roll > Math.PI * 0.5) roll -= Math.PI;
  if (roll < -Math.PI * 0.5) roll += Math.PI;
  roll = Math.max(-1.0, Math.min(1.0, roll));

  const midKx = ((1 - l[5].x) + (1 - l[17].x)) * 0.5;
  const midKy = (l[5].y + l[17].y) * 0.5;
  const midKz = ((l[5].z ?? 0) + (l[17].z ?? 0)) * 0.5;
  const upLen = Math.max(Math.hypot(midKx - (1 - l[0].x), -(midKy - l[0].y)), 0.02);
  const pitch = Math.max(-1.0, Math.min(1.0, Math.atan2(-(midKz - (l[0].z ?? 0)), upLen) * 1.3));

  const isFist = iC && mC && rC && pC && !thumbPointingUp && !thumbPointingDown;

  return {
    gesture,
    action,
    nx: 1 - x,
    ny: y,
    palmSize: d2(l[0], l[9]),
    roll,
    pitch,
    isOpenPalm: iE && mE && rE && pE,
    isFist,
  };
}

export interface TwoHandReading {
  twoGesture: Gesture | null;
  scaleFactor: number | null;
  midNx: number;
  midNy: number;
  midPalmSize: number;
}

/**
 * Evaluates two-hand immortal techniques:
 * - Prayer / Clap Seal (Both palms close together): Ultimate Domain Burst
 * - Dual Fists (Two fists apart): Eight-Trigram Sword Prison
 * - Dual Sword Signs (Two 2-finger sword signs): Cross-Slash Annihilation
 * - Two Open Palms Apart: Scale Control
 */
export function readTwoHands(h1: NormalizedLandmark[], h2: NormalizedLandmark[]): TwoHandReading {
  const r1 = readHand(h1);
  const r2 = readHand(h2);
  const dist = Math.hypot(r1.nx - r2.nx, r1.ny - r2.ny);
  const midNx = (r1.nx + r2.nx) * 0.5;
  const midNy = (r1.ny + r2.ny) * 0.5;
  const midPalmSize = (r1.palmSize + r2.palmSize) * 0.5;

  if (dist < 0.2) {
    return { twoGesture: 'burst', scaleFactor: null, midNx, midNy, midPalmSize };
  }

  if (r1.gesture === 'flight' && r2.gesture === 'flight') {
    return { twoGesture: 'crossslash', scaleFactor: null, midNx, midNy, midPalmSize };
  }

  if (r1.isFist && r2.isFist && dist >= 0.18) {
    return { twoGesture: 'prison', scaleFactor: null, midNx, midNy, midPalmSize };
  }

  const scaleFactor =
    r1.isOpenPalm && r2.isOpenPalm ? Math.max(0.55, Math.min(2.15, dist * 2.4)) : null;

  return { twoGesture: null, scaleFactor, midNx, midNy, midPalmSize };
}
