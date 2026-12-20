import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { Gesture } from '../store/handStore';

const d2 = (a: NormalizedLandmark, b: NormalizedLandmark) => Math.hypot(a.x - b.x, a.y - b.y);

function extended(l: NormalizedLandmark[], tip: number, pip: number, mcp: number) {
  const w = l[0];
  const t = d2(l[tip], w);
  return t > d2(l[pip], w) * 1.08 && t > d2(l[mcp], w) * 1.25;
}

function curled(l: NormalizedLandmark[], tip: number, pip: number, mcp: number) {
  const w = l[0];
  const t = d2(l[tip], w);
  return t < d2(l[pip], w) * 1.05 || t < d2(l[mcp], w) * 1.15;
}

function thumbOut(l: NormalizedLandmark[]) {
  const palmW = Math.max(d2(l[5], l[17]), 0.04);
  return d2(l[4], l[5]) > palmW * 0.6 && d2(l[4], l[17]) > d2(l[3], l[17]) * 1.04;
}

export interface HandReading {
  gesture: Gesture | null;
  /** Mirrored normalized anchor (0..1, y down). */
  nx: number;
  ny: number;
  /** 2D palm length (wrist → middle MCP) used as a depth proxy. */
  palmSize: number;
}

export function readHand(l: NormalizedLandmark[]): HandReading {
  const thumb = thumbOut(l);
  const iE = extended(l, 8, 6, 5);
  const mE = extended(l, 12, 10, 9);
  const rE = extended(l, 16, 14, 13);
  const pE = extended(l, 20, 18, 17);
  const iC = curled(l, 8, 6, 5);
  const mC = curled(l, 12, 10, 9);
  const rC = curled(l, 16, 14, 13);
  const pC = curled(l, 20, 18, 17);

  let gesture: Gesture | null = null;
  if (iE && pE && mC && rC) gesture = 'ascension'; // Rock / ILY (thumb optional for robustness)
  else if (iE && mE && rC && pC) gesture = 'flight'; // Two-finger sword sign
  else if (iE && mE && rE && pE && thumb) gesture = 'lotus'; // Open palm
  else if (iE && mE && rE && pE) gesture = 'lotus';
  else if (iC && mC && rC && pC) gesture = 'sphere'; // Fist

  let x: number;
  let y: number;
  if (gesture === 'flight') {
    x = (l[8].x + l[12].x) * 0.5;
    y = (l[8].y + l[12].y) * 0.5;
  } else {
    x = (l[0].x + l[5].x + l[9].x + l[13].x + l[17].x) / 5;
    y = (l[0].y + l[5].y + l[9].y + l[13].y + l[17].y) / 5;
  }

  return { gesture, nx: 1 - x, ny: y, palmSize: d2(l[0], l[9]) };
}
