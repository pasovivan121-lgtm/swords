import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];

/**
 * Classic Chinese jian silhouette oriented along +Y (tip up).
 * Attributes:
 *  - aPart: 0 = blade, 1 = crossguard/pommel (bright gold), 2 = hilt grip (deep gold)
 *  - aV:    0..1 along the blade (base → tip), used for the glow gradient
 *  - aEdge: 1 on the central spine, 0 on the cutting edges
 */
export const SWORD_TIP = 1.0;
export const SWORD_HILT_END = -0.52;

export function createJianGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const part: number[] = [];
  const vArr: number[] = [];
  const edge: number[] = [];

  const BLADE_BASE = -0.18;
  const bladeV = (y: number) => Math.max(0, (y - BLADE_BASE) / (SWORD_TIP - BLADE_BASE));

  const tri = (a: V3, b: V3, c: V3, p: number, e: [number, number, number]) => {
    pos.push(...a, ...b, ...c);
    part.push(p, p, p);
    vArr.push(p === 0 ? bladeV(a[1]) : 0, p === 0 ? bladeV(b[1]) : 0, p === 0 ? bladeV(c[1]) : 0);
    edge.push(...e);
  };
  const quad = (a: V3, b: V3, c: V3, d: V3, p: number, e: [number, number, number, number]) => {
    tri(a, b, c, p, [e[0], e[1], e[2]]);
    tri(a, c, d, p, [e[0], e[2], e[3]]);
  };

  // Blade: long, slender, diamond cross-section with a pointed tip.
  const yShoulder = 0.82;
  const w = 0.045;
  const d = 0.018;
  const tip: V3 = [0, SWORD_TIP, 0];
  const sL: V3 = [-w, yShoulder, 0], sR: V3 = [w, yShoulder, 0], sF: V3 = [0, yShoulder, d], sB: V3 = [0, yShoulder, -d];
  const bL: V3 = [-w * 1.12, BLADE_BASE, 0], bR: V3 = [w * 1.12, BLADE_BASE, 0], bF: V3 = [0, BLADE_BASE, d * 1.2], bB: V3 = [0, BLADE_BASE, -d * 1.2];

  tri(sF, sR, tip, 0, [1, 0, 1]);
  tri(sL, sF, tip, 0, [0, 1, 1]);
  tri(sR, sB, tip, 0, [0, 1, 1]);
  tri(sB, sL, tip, 0, [1, 0, 1]);
  quad(bF, bR, sR, sF, 0, [1, 0, 0, 1]);
  quad(bL, bF, sF, sL, 0, [0, 1, 1, 0]);
  quad(bR, bB, sB, sR, 0, [0, 1, 1, 0]);
  quad(bB, bL, sL, sB, 0, [1, 0, 0, 1]);

  // Crossguard: wide, slightly upswept golden bar.
  const gTop = -0.17, gMid = -0.225, gBot = -0.28, gw = 0.19, gd = 0.05;
  const gT: V3 = [0, gTop, 0], gB2: V3 = [0, gBot, 0];
  const gL: V3 = [-gw, gMid + 0.03, 0], gR: V3 = [gw, gMid + 0.03, 0];
  const gF: V3 = [0, gMid, gd], gK: V3 = [0, gMid, -gd];
  const one: [number, number, number] = [1, 1, 1];
  tri(gF, gR, gT, 1, one); tri(gL, gF, gT, 1, one); tri(gR, gK, gT, 1, one); tri(gK, gL, gT, 1, one);
  tri(gR, gF, gB2, 1, one); tri(gF, gL, gB2, 1, one); tri(gK, gR, gB2, 1, one); tri(gL, gK, gB2, 1, one);

  // Short hilt grip.
  const hT = -0.27, hB = -0.46, hw = 0.024;
  const q1: [number, number, number, number] = [1, 1, 1, 1];
  const htL: V3 = [-hw, hT, 0], htR: V3 = [hw, hT, 0], htF: V3 = [0, hT, hw], htB: V3 = [0, hT, -hw];
  const hbL: V3 = [-hw * 0.85, hB, 0], hbR: V3 = [hw * 0.85, hB, 0], hbF: V3 = [0, hB, hw * 0.85], hbB: V3 = [0, hB, -hw * 0.85];
  quad(hbF, hbR, htR, htF, 2, q1); quad(hbL, hbF, htF, htL, 2, q1);
  quad(hbR, hbB, htB, htR, 2, q1); quad(hbB, hbL, htL, htB, 2, q1);

  // Pommel.
  const pT: V3 = [0, -0.45, 0], pBt: V3 = [0, SWORD_HILT_END, 0];
  const pm = -0.485, pw = 0.04;
  const pL: V3 = [-pw, pm, 0], pR: V3 = [pw, pm, 0], pF: V3 = [0, pm, pw], pK: V3 = [0, pm, -pw];
  tri(pF, pR, pT, 1, one); tri(pL, pF, pT, 1, one); tri(pR, pK, pT, 1, one); tri(pK, pL, pT, 1, one);
  tri(pR, pF, pBt, 1, one); tri(pF, pL, pBt, 1, one); tri(pK, pR, pBt, 1, one); tri(pL, pK, pBt, 1, one);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setAttribute('aV', new THREE.Float32BufferAttribute(vArr, 1));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  return g;
}

/** Two crossed unit quads hanging from y = 0 down to y = -1 (scaled per instance into a light trail). */
export function createTrailGeometry(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 1);
  a.translate(0, -0.5, 0);
  const b = a.clone();
  b.rotateY(Math.PI / 2);
  return mergeGeometries([a, b])!;
}
