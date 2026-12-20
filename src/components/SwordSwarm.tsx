import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEMENT_PALETTES, useHandStore, type ElementType, type Gesture } from '../store/handStore';
import { createJianGeometry, createTrailGeometry } from './swordGeometry';
import { halfHeightAt } from '../config';

const COUNT = 480;
const HIST = 150;
const MAX_SPEED = 52;

const TRAIL_GOLD_WHITE = new THREE.Color(1.0, 0.86, 0.55);

// ---------- Shaders ----------
const swordVert = /* glsl */ `
  attribute float aPart;
  attribute float aV;
  attribute float aEdge;
  attribute vec3 aBlade;
  attribute vec3 aGuard;
  attribute float aGlow;
  attribute float aSeed;
  varying float vPart;
  varying float vV;
  varying float vEdge;
  varying vec3 vBlade;
  varying vec3 vGuard;
  varying float vGlow;
  varying float vSeed;
  void main() {
    vPart = aPart; vV = aV; vEdge = aEdge; vBlade = aBlade; vGuard = aGuard; vGlow = aGlow; vSeed = aSeed;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const swordFrag = /* glsl */ `
  uniform float uTime;
  varying float vPart;
  varying float vV;
  varying float vEdge;
  varying vec3 vBlade;
  varying vec3 vGuard;
  varying float vGlow;
  varying float vSeed;
  void main() {
    vec3 col;
    if (vPart < 0.5) {
      // Flowing Qi wave racing from hilt to sword tip
      float qiWave = 0.5 + 0.5 * sin(vV * 12.0 - uTime * 8.0 + vSeed);
      float spineCore = pow(max(vEdge, 1e-4), 2.4);
      col = vBlade * (0.52 + 0.62 * vEdge + 0.38 * vV + 0.28 * qiWave);
      // White-hot spirit fuller & razor tip flare
      col += vec3(0.85, 0.96, 1.0) * (spineCore * 0.28 + smoothstep(0.76, 1.0, vV) * 0.72);
    } else if (vPart < 1.5) {
      float glint = 0.85 + 0.35 * sin(uTime * 4.5 + vSeed * 2.0);
      col = vGuard * 1.42 * glint + vec3(1.0, 0.95, 0.8) * 0.18;
    } else {
      col = vGuard * 0.82;
    }
    gl_FragColor = vec4(col * vGlow, 1.0);
  }
`;

const trailVert = /* glsl */ `
  attribute vec3 aTrail;
  attribute float aSeed;
  varying vec2 vUv;
  varying vec3 vTrail;
  varying float vSeed;
  void main() {
    vUv = uv; vTrail = aTrail; vSeed = aSeed;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const trailFrag = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vTrail;
  varying float vSeed;
  void main() {
    float along = pow(max(vUv.y, 1e-4), 1.45);
    float edge = max(1.0 - abs(vUv.x - 0.5) * 2.0, 1e-4);
    // Flowing spirit-flame plasma shimmer along the trail
    float flame = 0.78 + 0.22 * sin(vUv.y * 16.0 + uTime * 15.0 + vSeed * 3.0);
    float across = pow(edge, 2.1) * flame;
    float hotCore = pow(edge, 11.0) * 1.05;
    vec3 col = vTrail * along * across + mix(vTrail, vec3(1.0), 0.65) * along * hotCore;
    gl_FragColor = vec4(col, 1.0);
  }
`;

// ---------- Per-sword constants ----------
interface Meta {
  ring: number;
  ringAngle: number;
  ringRadius: number;
  lat: number;
  lon: number;
  band: number;
  streamT: number;
  phase: number;
  rand: number;
  ascU: number;
  ascZ: number;
  ascOff: number;
  ascSpeed: number;
  ascScale: number;
  ascTrail: number;
  wallCol: number;
  wallRow: number;
  vortexGroup: number;
  vortexH: number;
  vortexAngle: number;
}

const rnd = (s: number) => {
  const x = Math.sin(s * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

function buildMetas(): Meta[] {
  const RINGS = 6;
  const radii = Array.from({ length: RINGS }, (_, k) => 0.78 + k * 0.64);
  const sumR = radii.reduce((a, b) => a + b, 0);
  const counts = radii.map((r) => Math.round((COUNT * r) / sumR));
  counts[RINGS - 1] += COUNT - counts.reduce((a, b) => a + b, 0);

  const ringOf: { ring: number; idx: number; n: number }[] = [];
  counts.forEach((n, ring) => {
    for (let idx = 0; idx < n; idx++) ringOf.push({ ring, idx, n });
  });

  const golden = Math.PI * (3 - Math.sqrt(5));
  const metas: Meta[] = [];
  for (let i = 0; i < COUNT; i++) {
    const { ring, idx, n } = ringOf[i];
    const yN = 1 - (i / (COUNT - 1)) * 2;
    const lat = Math.asin(yN);
    metas.push({
      ring,
      ringAngle: ((idx + (ring % 2) * 0.5) / n) * Math.PI * 2,
      ringRadius: radii[ring],
      lat,
      lon: golden * i,
      band: Math.floor(((lat + Math.PI / 2) / Math.PI) * 10),
      streamT: (i * 0.6180339887) % 1,
      phase: rnd(i * 3.1 + 1) * Math.PI * 2,
      rand: rnd(i * 5.7 + 2),
      ascU: rnd(i * 7.3 + 3),
      ascZ: -9 + rnd(i * 9.1 + 4) * 14,
      ascOff: rnd(i * 11.7 + 5),
      ascSpeed: 0.05 + rnd(i * 13.3 + 6) * 0.07,
      ascScale: 0.85 + rnd(i * 17.9 + 7) * 0.5,
      ascTrail: 2.4 + rnd(i * 19.1 + 8) * 3.2,
      wallCol: (i % 24) - 11.5,
      wallRow: Math.floor(i / 24) - 9.5,
      vortexGroup: i % 3,
      vortexH: ((Math.floor(i / 3) / (COUNT / 3)) - 0.5) * 5.5,
      vortexAngle: (i / (COUNT / 3)) * Math.PI * 8,
    });
  }
  return metas;
}

// ---------- Scratch ----------
const _target = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _p = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _tan2 = new THREE.Vector3();
const _side1 = new THREE.Vector3();
const _side2 = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0);
const _Z = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion();
const _qt = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _sphereQ = new THREE.Quaternion();
const _tiltQ = new THREE.Quaternion();
const _tiltEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _qx = new THREE.Quaternion();
const _qy = new THREE.Quaternion();
const _tilt = new THREE.Vector3(0.35, 1, 0.15).normalize();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _headGoal = new THREE.Vector3();
const _headDesired = new THREE.Vector3();
const _tint = new THREE.Color();
const _elPrimary = new THREE.Color();
const _elSecondary = new THREE.Color();
const _elAccent = new THREE.Color();

export function SwordSwarm() {
  const swordRef = useRef<THREE.InstancedMesh>(null);
  const trailRef = useRef<THREE.InstancedMesh>(null);
  const viewport = useThree((s) => s.size);

  const metas = useMemo(buildMetas, []);

  const { swordGeo, trailGeo, swordMat, trailMat, bladeAttr, guardAttr, glowAttr, trailAttr, timeUni } = useMemo(() => {
    const swordGeo = createJianGeometry();
    const trailGeo = createTrailGeometry();
    const bladeAttr = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3);
    const guardAttr = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3);
    const glowAttr = new THREE.InstancedBufferAttribute(new Float32Array(COUNT).fill(1), 1);
    const trailAttr = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3);
    const seedArr = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) seedArr[i] = metas[i].phase;
    const seedAttr = new THREE.InstancedBufferAttribute(seedArr, 1);

    bladeAttr.setUsage(THREE.DynamicDrawUsage);
    guardAttr.setUsage(THREE.DynamicDrawUsage);
    glowAttr.setUsage(THREE.DynamicDrawUsage);
    trailAttr.setUsage(THREE.DynamicDrawUsage);

    const pal = ELEMENT_PALETTES.jade;
    const pCol = new THREE.Color(pal.primary);
    const aCol = new THREE.Color(pal.accent);
    for (let i = 0; i < COUNT; i++) {
      pCol.toArray(bladeAttr.array as Float32Array, i * 3);
      aCol.toArray(guardAttr.array as Float32Array, i * 3);
    }
    swordGeo.setAttribute('aBlade', bladeAttr);
    swordGeo.setAttribute('aGuard', guardAttr);
    swordGeo.setAttribute('aGlow', glowAttr);
    swordGeo.setAttribute('aSeed', seedAttr);
    trailGeo.setAttribute('aTrail', trailAttr);
    trailGeo.setAttribute('aSeed', seedAttr);

    const timeUni = { value: 0 };
    const swordMat = new THREE.ShaderMaterial({
      vertexShader: swordVert,
      fragmentShader: swordFrag,
      uniforms: { uTime: timeUni },
    });
    const trailMat = new THREE.ShaderMaterial({
      vertexShader: trailVert,
      fragmentShader: trailFrag,
      uniforms: { uTime: timeUni },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    return { swordGeo, trailGeo, swordMat, trailMat, bladeAttr, guardAttr, glowAttr, trailAttr, timeUni };
  }, [metas]);

  useEffect(
    () => () => {
      swordGeo.dispose();
      trailGeo.dispose();
      swordMat.dispose();
      trailMat.dispose();
    },
    [swordGeo, trailGeo, swordMat, trailMat]
  );

  const sim = useMemo(() => {
    const pos = new Float32Array(COUNT * 3);
    const vel = new Float32Array(COUNT * 3);
    const quat = new Float32Array(COUNT * 4);
    const scale = new Float32Array(COUNT).fill(0.8);
    const trailLen = new Float32Array(COUNT);
    const bankArr = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      pos[i * 3] = (rnd(i * 1.3) - 0.5) * 30;
      pos[i * 3 + 1] = (rnd(i * 2.9) - 0.5) * 18;
      pos[i * 3 + 2] = -10 + rnd(i * 4.1) * 8;
      quat[i * 4 + 3] = 1;
    }
    return {
      pos,
      vel,
      quat,
      scale,
      trailLen,
      bankArr,
      hist: new Float32Array(HIST * 3),
      histReady: false,
      head: new THREE.Vector3(),
      headVel: new THREE.Vector3(),
      anchor: new THREE.Vector3(),
      scaleSmooth: 1.0,
      simTime: 0,
      mode: 'lotus' as Gesture,
      modeStart: 0,
      element: 'jade' as ElementType,
    };
  }, []);

  useFrame((state, delta) => {
    const swords = swordRef.current;
    const trails = trailRef.current;
    if (!swords || !trails) return;

    const dt = Math.min(delta, 1 / 30);
    const { gesture, element, targetPos, handTilt, formationScale, shockwaveAt } =
      useHandStore.getState();
    sim.simTime += dt;
    const t = sim.simTime;
    timeUni.value = state.clock.elapsedTime;
    const aspect = viewport.width / Math.max(viewport.height, 1);

    if (gesture !== sim.mode) {
      sim.mode = gesture;
      sim.modeStart = t;
    }
    const te = t - sim.modeStart;

    // Element palette
    const pal = ELEMENT_PALETTES[element];
    _elPrimary.set(pal.primary);
    _elSecondary.set(pal.secondary);
    _elAccent.set(pal.accent);

    // Shockwave ripple pulse on Elemental Shift (0.8s burst)
    const shockAge = (performance.now() - shockwaveAt) / 1000;
    const shockPulse = shockAge >= 0 && shockAge < 0.85 ? Math.sin((shockAge / 0.85) * Math.PI) * 1.4 : 0;

    // Frame-rate independent anchor & scale smoothing
    sim.anchor.lerp(targetPos, 1 - Math.exp(-dt * 20));
    sim.scaleSmooth += (formationScale - sim.scaleSmooth) * (1 - Math.exp(-dt * 8));
    const fScale = sim.scaleSmooth;

    // Hand tilt quaternion for Wall / Drill
    _tiltEuler.set(handTilt.pitch * 0.65, handTilt.roll * 0.4, -handTilt.roll * 0.7, 'YXZ');
    _tiltQ.setFromEuler(_tiltEuler);

    // Dragon head for Flight
    _headGoal.set(
      targetPos.x + Math.cos(t * 2.1) * 0.9,
      targetPos.y + Math.sin(t * 3.3) * 0.45,
      targetPos.z + Math.sin(t * 2.1) * 0.9
    );
    if (!sim.histReady) {
      sim.head.copy(_headGoal);
      for (let k = 0; k < HIST; k++) sim.head.toArray(sim.hist, k * 3);
      sim.histReady = true;
    }
    _headDesired.copy(_headGoal).sub(sim.head).multiplyScalar(10);
    sim.headVel.lerp(_headDesired, 1 - Math.exp(-dt * 9));
    if (sim.headVel.lengthSq() > MAX_SPEED * MAX_SPEED) sim.headVel.setLength(MAX_SPEED);
    sim.head.addScaledVector(sim.headVel, dt);
    sim.hist.copyWithin(3, 0, (HIST - 1) * 3);
    sim.head.toArray(sim.hist, 0);

    // Sphere rotation
    _qy.setFromAxisAngle(_tilt, t * 0.7);
    _qx.setFromAxisAngle(_Z, Math.sin(t * 0.35) * 0.5);
    _sphereQ.multiplyQuaternions(_qx, _qy);

    const colorK = 1 - Math.exp(-dt * 5.5);
    const rotK = 1 - Math.exp(-dt * 11.0);
    const bankK = 1 - Math.exp(-dt * 9.5);
    const scaleK = 1 - Math.exp(-dt * 6.5);
    const trailK = 1 - Math.exp(-dt * 8.0);

    const { pos, vel, quat, scale, trailLen, bankArr, hist } = sim;
    const blade = bladeAttr.array as Float32Array;
    const guard = guardAttr.array as Float32Array;
    const glow = glowAttr.array as Float32Array;
    const trailCol = trailAttr.array as Float32Array;

    for (let i = 0; i < COUNT; i++) {
      const m = metas[i];
      const i3 = i * 3;
      const i4 = i * 4;
      const py = pos[i3 + 1];

      let stiff = 10;
      let bank = 0;
      let targetScale = 0.8;
      let wantTrail = 0;
      let verticalWrap = false;
      let forwardWrap = false;

      if (gesture === 'lotus') {
        // 1. 莲花剑阵: radial starburst
        const ang = m.ringAngle + t * (m.ring % 2 === 0 ? 0.24 : 0.17);
        const r = m.ringRadius * fScale * (1 + Math.sin(t * 2 + m.ring * 0.7) * 0.025 + shockPulse * 0.22);
        const c = Math.cos(ang), s = Math.sin(ang);
        _target.set(sim.anchor.x + c * r, sim.anchor.y + s * r, sim.anchor.z - m.ring * 0.07);
        _dir.set(c, s, 0);
        const k = Math.min(1, Math.max(0, (m.ring - 1) / 2.5));
        _tint.copy(_elAccent).lerp(_elPrimary, k);
        targetScale = 0.82;
        stiff = 9;
      } else if (gesture === 'flight') {
        // 2. 御剑飞行: dragon ribbon stream
        const f = m.streamT * (HIST - 14);
        const ia = Math.floor(f);
        const fr = f - ia;
        _a.fromArray(hist, ia * 3);
        _b.fromArray(hist, (ia + 1) * 3);
        _p.lerpVectors(_a, _b, fr);
        _c.fromArray(hist, (ia + 4) * 3);
        _tan.subVectors(_a, _c);
        if (_tan.lengthSq() < 1e-6) _tan.set(1, 0, 0);
        _tan.normalize();
        _c.fromArray(hist, (ia + 12) * 3);
        _tan2.subVectors(_b, _c);
        if (_tan2.lengthSq() < 1e-6) _tan2.copy(_tan);
        _tan2.normalize();

        _side1.crossVectors(_tan, _Z);
        if (_side1.lengthSq() < 1e-4) _side1.set(0, 1, 0);
        _side1.normalize();
        _side2.crossVectors(_tan, _side1).normalize();

        const spread = (0.1 + m.streamT * 1.15) * fScale;
        const w = m.phase + t * 2.6 + m.streamT * 9;
        _target
          .copy(_p)
          .addScaledVector(_side1, Math.cos(w) * spread * 0.45)
          .addScaledVector(_side2, Math.sin(w) * spread);
        _dir.copy(_tan);
        const curv = _tan.x * _tan2.y - _tan.y * _tan2.x;
        bank = Math.max(-1.3, Math.min(1.3, curv * 6)) + Math.sin(w) * 0.25;
        _tint.copy(m.rand > 0.82 ? _elAccent : _elPrimary).lerp(_elSecondary, m.streamT * 0.5);
        targetScale = 0.78 * (1 - m.streamT * 0.3);
        stiff = 16;
      } else if (gesture === 'sphere') {
        // 3. 护体剑球: 3D spiral sphere
        const vortex = Math.exp(-te * 2.4);
        const lonA = m.lon + m.lat * 1.6 + t * 0.9 + vortex * 6;
        const R = 2.3 * fScale * (1 + 1.8 * vortex + shockPulse * 0.25);
        const cl = Math.cos(m.lat), sl = Math.sin(m.lat);
        const co = Math.cos(lonA), so = Math.sin(lonA);
        _p.set(cl * co * R, sl * R, cl * so * R).applyQuaternion(_sphereQ);
        _target.copy(sim.anchor).add(_p);
        const sgn = m.band % 2 === 0 ? 1 : -1;
        _dir
          .set(-so * 0.88 - sl * co * 0.47 * sgn, cl * 0.47 * sgn, co * 0.88 - sl * so * 0.47 * sgn)
          .normalize()
          .applyQuaternion(_sphereQ);
        _tint.copy(m.band % 2 === 0 ? _elPrimary : _elAccent);
        targetScale = 0.6;
        stiff = 11;
        wantTrail = vortex * 1.2;
      } else if (gesture === 'ascension') {
        // 4. 万剑归宗: upward rising curtain
        verticalWrap = true;
        const hh = halfHeightAt(m.ascZ);
        const hw = hh * aspect;
        const span = hh * 2.4;
        const cyc = (m.ascOff + t * m.ascSpeed) % 1;
        const ty = -hh * 1.25 + cyc * span + Math.sin(t * 1.6 + m.phase) * 0.12;
        _target.set((m.ascU - 0.5) * 2 * hw * 0.96 * fScale + sim.anchor.x * 0.2, ty, m.ascZ);
        if (py - ty > span * 0.5) {
          pos[i3 + 1] = ty;
          vel[i3] = vel[i3 + 1] = vel[i3 + 2] = 0;
          trailLen[i] = 0;
        }
        _dir.set(0, 1, 0);
        _tint.copy(m.rand > 0.85 ? _elSecondary : _elPrimary);
        targetScale = m.ascScale;
        wantTrail = m.ascTrail * m.ascScale;
        stiff = te < 0.6 ? 9 : 7;
      } else if (gesture === 'drill') {
        // 5. 剑指破空: high-speed spinning piercing spear/drill
        const axial = (m.streamT - 0.25) * 6.8 * fScale; // tip at front (-0.25..0.75)
        const coneR = Math.max(0.06, m.streamT * 1.45 * fScale);
        const spin = m.phase + t * 14.0 + m.streamT * 10.0;
        _p.set(Math.cos(spin) * coneR, axial, Math.sin(spin) * coneR);
        // Point drill forward/angled with hand tilt
        _p.applyQuaternion(_tiltQ);
        // Default spear aims slightly toward camera-right/up or wherever finger tilts
        _a.set(0, 0, -1).applyQuaternion(_tiltQ).normalize();
        _qt.setFromUnitVectors(_UP, _a);
        _p.set(Math.cos(spin) * coneR, -axial, Math.sin(spin) * coneR).applyQuaternion(_qt);
        _target.copy(sim.anchor).add(_p);
        _dir.copy(_a);
        _tint.copy(m.streamT < 0.25 ? _elAccent : _elPrimary);
        targetScale = 0.72 + (1 - m.streamT) * 0.28;
        stiff = 18;
        wantTrail = 1.65;
      } else if (gesture === 'barrage') {
        // 6. 万剑齐发: rapid-fire machine-gun salvos shooting forward into depth (-Z)
        forwardWrap = true;
        const cyc = (m.ascOff + t * (1.25 + m.rand * 0.45)) % 1;
        const tz = sim.anchor.z + 3.5 - cyc * 28.0;
        const spreadR = (0.35 + cyc * 2.2) * fScale;
        const ang = m.phase * 3.0;
        _target.set(
          sim.anchor.x + Math.cos(ang) * spreadR * (0.35 + m.rand * 0.8),
          sim.anchor.y + Math.sin(ang) * spreadR * (0.35 + m.rand * 0.8),
          tz
        );
        if (tz - pos[i3 + 2] > 14.0) {
          pos[i3] = _target.x;
          pos[i3 + 1] = _target.y;
          pos[i3 + 2] = tz;
          vel[i3] = vel[i3 + 1] = 0;
          vel[i3 + 2] = -36;
          trailLen[i] = 0;
        }
        _dir.set(0, 0, -1);
        _tint.copy(m.rand > 0.72 ? _elAccent : _elPrimary);
        targetScale = 0.78;
        stiff = 19;
        wantTrail = 2.6;
      } else if (gesture === 'vortex') {
        // 7. 三才剑阵: 3 orbiting mini-tornadoes around hand
        const triAngle = (m.vortexGroup / 3) * Math.PI * 2 + t * 0.65;
        const orbitR = 3.2 * fScale;
        const cx = sim.anchor.x + Math.cos(triAngle) * orbitR;
        const cy = sim.anchor.y + Math.sin(triAngle) * orbitR * 0.55;
        const cz = sim.anchor.z + Math.sin(triAngle) * orbitR * 0.65;

        const hNorm = (m.vortexH + 2.75) / 5.5; // 0..1 bottom to top
        const funnelR = (0.38 + hNorm * 1.15) * fScale;
        const spin = m.vortexAngle - t * 6.5;
        _target.set(
          cx + Math.cos(spin) * funnelR,
          cy + m.vortexH * fScale,
          cz + Math.sin(spin) * funnelR
        );
        _dir.set(-Math.sin(spin), 0.35, Math.cos(spin)).normalize();
        _tint.copy(m.vortexGroup === 0 ? _elAccent : m.vortexGroup === 1 ? _elPrimary : _elSecondary);
        targetScale = 0.68;
        stiff = 13;
        wantTrail = 1.15;
      } else if (gesture === 'wall') {
        // 8. 剑墙御敌: solid rectangular phalanx facing forward, tilting with palm
        const spacingX = 0.52 * fScale;
        const spacingY = 0.48 * fScale;
        _p.set(
          m.wallCol * spacingX,
          m.wallRow * spacingY,
          Math.sin(t * 2.5 + m.wallCol * 0.35) * 0.14
        ).applyQuaternion(_tiltQ);
        _target.copy(sim.anchor).add(_p);
        _dir.set(0, 0, 1).applyQuaternion(_tiltQ).normalize();
        const border = Math.abs(m.wallCol) > 9.5 || Math.abs(m.wallRow) > 7.5;
        _tint.copy(border ? _elAccent : _elPrimary);
        targetScale = 0.72;
        stiff = 13;
      } else if (gesture === 'meteor') {
        // 9. 天剑坠落: meteor rain shooting downward from top of screen
        verticalWrap = true;
        const hh = halfHeightAt(m.ascZ);
        const hw = hh * aspect;
        const span = hh * 2.5;
        const cyc = (m.ascOff + t * m.ascSpeed * 1.8) % 1;
        const ty = hh * 1.25 - cyc * span;
        _target.set((m.ascU - 0.5) * 2 * hw * 0.96 * fScale + sim.anchor.x * 0.2, ty, m.ascZ);
        if (ty - py > span * 0.5) {
          pos[i3 + 1] = ty;
          vel[i3] = vel[i3 + 1] = vel[i3 + 2] = 0;
          trailLen[i] = 0;
        }
        _dir.set(0, -1, 0);
        _tint.copy(m.rand > 0.65 ? _elAccent : _elPrimary);
        targetScale = m.ascScale * 1.05;
        wantTrail = m.ascTrail * 1.25;
        stiff = 12;
      } else if (gesture === 'colossus') {
        // 10. 巨剑天罚: 480 swords fuse into ONE colossal divine greatsword swung by hand tilt
        if (i < 360) {
          // Giant tapering blade
          const u = i / 360; // 0..1 along blade length
          const row = i % 9;
          const across = (row / 8 - 0.5) * 2; // -1..1 across width
          const taper = u < 0.78 ? 1.0 - u * 0.18 : Math.max(0.04, (1.0 - u) / 0.22);
          const bx = across * 0.92 * taper * fScale;
          const by = (-1.1 + u * 7.4) * fScale;
          const bz = (1.0 - Math.abs(across)) * 0.24 * taper * fScale * (i % 2 === 0 ? 1 : -1);
          _p.set(bx, by, bz).applyQuaternion(_tiltQ);
          _target.copy(sim.anchor).add(_p);
          _dir.set(0, 1, 0).applyQuaternion(_tiltQ).normalize();
          const isCore = Math.abs(across) < 0.3;
          _tint.copy(isCore ? _elAccent : _elPrimary);
          targetScale = (0.95 + (1 - Math.abs(across)) * 0.35) * fScale;
        } else if (i < 432) {
          // Wide winged golden crossguard
          const u = (i - 360) / 71; // 0..1 left to right
          const side = u < 0.5 ? -1 : 1;
          const span = (Math.abs(u - 0.5) * 2); // 0..1 outward
          const gx = side * (0.4 + span * 2.55) * fScale;
          const gy = (-1.28 + span * 0.55) * fScale;
          const gz = ((i % 3) - 1) * 0.16 * fScale;
          _p.set(gx, gy, gz).applyQuaternion(_tiltQ);
          _target.copy(sim.anchor).add(_p);
          _dir.set(side * 0.88, 0.46, 0).normalize().applyQuaternion(_tiltQ);
          _tint.copy(_elAccent);
          targetScale = 0.88 * fScale;
        } else {
          // Ornate divine hilt & pommel
          const u = (i - 432) / 47; // 0..1 down grip
          const ang = u * Math.PI * 8 + t * 3.0;
          const rad = (u > 0.82 ? 0.42 : 0.22) * fScale;
          const hx = Math.cos(ang) * rad;
          const hy = (-1.45 - u * 2.35) * fScale;
          const hz = Math.sin(ang) * rad;
          _p.set(hx, hy, hz).applyQuaternion(_tiltQ);
          _target.copy(sim.anchor).add(_p);
          _dir.set(0, -1, 0).applyQuaternion(_tiltQ);
          _tint.copy(_elAccent);
          targetScale = 0.76 * fScale;
        }
        stiff = 17;
        wantTrail = 1.35;
      } else if (gesture === 'twindragon') {
        // 11. 阴阳双龙: Two intertwining double-helix elemental dragons chasing the hand
        const dragonId = i % 2;
        const f = m.streamT * (HIST - 14);
        const ia = Math.floor(f);
        const fr = f - ia;
        _a.fromArray(hist, ia * 3);
        _b.fromArray(hist, (ia + 1) * 3);
        _p.lerpVectors(_a, _b, fr);
        _c.fromArray(hist, (ia + 4) * 3);
        _tan.subVectors(_a, _c);
        if (_tan.lengthSq() < 1e-6) _tan.set(1, 0, 0);
        _tan.normalize();

        _side1.crossVectors(_tan, _Z);
        if (_side1.lengthSq() < 1e-4) _side1.set(0, 1, 0);
        _side1.normalize();
        _side2.crossVectors(_tan, _side1).normalize();

        const helixPhase = m.streamT * 15.0 - t * 5.2 + dragonId * Math.PI;
        const helixR = (0.55 + Math.sin(m.streamT * Math.PI) * 1.05) * fScale;
        const jitterR = 0.16 * Math.sin(m.phase * 3 + t * 4);
        const cxOff = Math.cos(helixPhase) * (helixR + jitterR);
        const cyOff = Math.sin(helixPhase) * (helixR + jitterR);

        _target
          .copy(_p)
          .addScaledVector(_side1, cxOff)
          .addScaledVector(_side2, cyOff);

        // Aim tangent along the helix coil
        _dir
          .copy(_tan)
          .addScaledVector(_side1, -Math.sin(helixPhase) * 0.55)
          .addScaledVector(_side2, Math.cos(helixPhase) * 0.55)
          .normalize();
        bank = Math.sin(helixPhase) * 0.85;
        _tint.copy(dragonId === 0 ? _elPrimary : _elAccent);
        targetScale = (0.88 - m.streamT * 0.28);
        stiff = 17;
        wantTrail = 1.6;
      } else if (gesture === 'blackhole') {
        // 12. 虚空黑洞: Relativistic tilted accretion disk + photon ring + polar astrophysical jets
        _tiltEuler.set(0.58 + handTilt.pitch * 0.45, 0, -0.24 - handTilt.roll * 0.5, 'YXZ');
        _qx.setFromEuler(_tiltEuler);

        if (i < 60) {
          // Twin polar relativistic jets shooting out north & south poles
          const north = i % 2 === 0 ? 1 : -1;
          const cyc = (m.ascOff + t * (1.5 + m.rand * 0.8)) % 1;
          const jetH = (0.6 + cyc * 8.5) * north * fScale;
          const jetR = (0.08 + cyc * 0.45) * fScale;
          const spin = m.phase + t * 16.0 * north;
          _p.set(Math.cos(spin) * jetR, jetH, Math.sin(spin) * jetR).applyQuaternion(_qx);
          _target.copy(sim.anchor).add(_p);
          _dir.set(0, north, 0).applyQuaternion(_qx).normalize();
          _tint.copy(_elAccent);
          targetScale = 0.78;
          stiff = 18;
          wantTrail = 2.5;
        } else {
          // Spiraling accretion disk & blinding inner photon ring
          const isPhotonRing = i < 145;
          const inward = isPhotonRing ? 0.05 * m.rand : (1.0 - ((m.ascOff + t * 0.22) % 1));
          const diskR = (1.15 + Math.pow(inward, 1.35) * 5.8) * fScale;
          const keplerSpeed = 7.5 / Math.pow(Math.max(diskR / fScale, 0.8), 1.15);
          const ang = m.lon + t * keplerSpeed;
          const thickness = (isPhotonRing ? 0.08 : 0.28 * inward) * Math.sin(m.phase * 5 + t * 3);
          _p.set(Math.cos(ang) * diskR, thickness, Math.sin(ang) * diskR).applyQuaternion(_qx);
          _target.copy(sim.anchor).add(_p);
          // Point inward-tangent along spiral infall
          _dir.set(-Math.sin(ang) - Math.cos(ang) * 0.28, 0, Math.cos(ang) - Math.sin(ang) * 0.28)
            .normalize()
            .applyQuaternion(_qx);
          _tint.copy(isPhotonRing ? _elAccent : _elPrimary).lerp(_elSecondary, inward * 0.6);
          targetScale = isPhotonRing ? 0.68 : 0.76;
          stiff = 15;
          wantTrail = isPhotonRing ? 2.1 : 1.5;
        }
      } else if (gesture === 'wings') {
        // 13. 九天剑翼: Articulated 6-layer flapping Celestial Seraph / Phoenix Sword Wings
        const side = i % 2 === 0 ? -1 : 1;
        const halfIdx = Math.floor(i / 2); // 0..239 per wing
        const layer = halfIdx % 6; // 6 feather tiers
        const featherIdx = Math.floor(halfIdx / 6); // 0..39 along wingspan
        const spanU = featherIdx / 39; // 0 (shoulder) .. 1 (wingtip)

        // Traveling aerodynamic wing-flap wave
        const flap = Math.sin(t * 3.1 - spanU * 1.55);
        const spanX = side * (0.65 + spanU * 6.8) * fScale;
        const archY = (Math.sin(spanU * Math.PI * 0.78) * 3.1 - layer * 0.52 - spanU * 0.7 + flap * spanU * 1.45) * fScale;
        const sweepZ = (-0.5 - Math.pow(spanU, 1.4) * 1.8 + flap * spanU * 1.3 - layer * 0.12) * fScale;

        _p.set(spanX, archY, sweepZ).applyQuaternion(_tiltQ);
        _target.copy(sim.anchor).add(_p);

        // Feathers fan outward and downward gracefully
        _dir
          .set(side * (0.45 + spanU * 0.65), -0.85 + spanU * 0.25 + flap * 0.22, -0.25 + flap * 0.25)
          .normalize()
          .applyQuaternion(_tiltQ);
        _tint.copy(layer === 0 ? _elAccent : layer < 3 ? _elPrimary : _elSecondary);
        targetScale = (0.68 + layer * 0.08 + spanU * 0.18);
        stiff = 14;
        wantTrail = 0.95;
      } else if (gesture === 'prison') {
        // 14. 八卦囚笼: Rotating 8-Pillar Octagonal Sword Prison with inward execution crowns
        const cageR = 3.5 * fScale;
        if (i < 320) {
          // 8 vertical spinning trigram bars (40 swords per pillar)
          const pillar = i % 8;
          const idxInPillar = Math.floor(i / 8); // 0..39
          const hU = idxInPillar / 39 - 0.5; // -0.5..0.5
          const octAng = (pillar / 8) * Math.PI * 2 + t * 0.45;
          const barWave = Math.sin(t * 3 + hU * 6 + pillar) * 0.12;
          _target.set(
            sim.anchor.x + Math.cos(octAng) * (cageR + barWave),
            sim.anchor.y + hU * 6.4 * fScale,
            sim.anchor.z + Math.sin(octAng) * (cageR + barWave)
          );
          _dir.set(0, pillar % 2 === 0 ? 1 : -1, 0);
          _tint.copy(pillar % 2 === 0 ? _elPrimary : _elAccent);
          targetScale = 0.76;
          stiff = 14;
          wantTrail = 0.85;
        } else {
          // Top & bottom octagonal crowns pointing blades dead-center at trapped target
          const crownTop = i % 2 === 0 ? 1 : -1;
          const idxC = Math.floor((i - 320) / 2); // 0..79
          const ang = (idxC / 80) * Math.PI * 2 - t * 0.85 * crownTop;
          const crR = cageR * 0.92;
          const cy = sim.anchor.y + crownTop * 3.3 * fScale;
          _target.set(sim.anchor.x + Math.cos(ang) * crR, cy, sim.anchor.z + Math.sin(ang) * crR);
          _dir.copy(sim.anchor).sub(_target).normalize();
          _tint.copy(_elAccent);
          targetScale = 0.82;
          stiff = 15;
          wantTrail = 1.1;
        }
      } else if (gesture === 'crossslash') {
        // 15. 十方俱灭: Giant blazing 3D X-shaped twin crescent slash waves
        const slashId = i % 2 === 0 ? 1 : -1;
        const idxS = Math.floor(i / 2); // 0..239 per crescent
        const u = (idxS / 239) * 2 - 1; // -1..1 along crescent arc
        const thickness = ((idxS % 5) - 2) * 0.16 * fScale;

        const tiltAngle = slashId * 0.74 + handTilt.roll * 0.5;
        const arcR = 6.4 * fScale;
        const theta = u * 1.18; // wide crescent arc
        // Crescent curves forward in Z and outward in X/Y
        const lx = Math.sin(theta) * arcR;
        const ly = thickness + Math.cos(theta * 2) * 0.18;
        const lz = (Math.cos(theta) - 0.65) * 3.2 * fScale + Math.sin(t * 6 + u * 4) * 0.22;

        const ca = Math.cos(tiltAngle), sa = Math.sin(tiltAngle);
        const rx = lx * ca - ly * sa;
        const ry = lx * sa + ly * ca;

        _target.set(sim.anchor.x + rx, sim.anchor.y + ry, sim.anchor.z + lz);
        // Blades point fiercely outward along the crescent slash edge
        _dir.set(Math.sin(theta) * ca, Math.sin(theta) * sa, 0.75).normalize();
        _tint.copy(Math.abs(u) < 0.35 ? _elAccent : slashId > 0 ? _elPrimary : _elSecondary);
        targetScale = (1.05 - Math.abs(u) * 0.32) * fScale;
        stiff = 18;
        wantTrail = 2.3;
      } else {
        // 16. 万剑仙域 (burst): 0.45s dimensional implosion -> 3-tier Pocket-Dimension Sword Cathedral
        if (te < 0.45) {
          const charge = 1 - te / 0.45;
          const R = (0.45 + charge * 1.95) * fScale;
          const spin = m.lon + t * 11.0;
          const cl = Math.cos(m.lat);
          _target.set(
            sim.anchor.x + cl * Math.cos(spin) * R,
            sim.anchor.y + Math.sin(m.lat) * R,
            sim.anchor.z + cl * Math.sin(spin) * R
          );
          _dir.copy(_target).sub(sim.anchor).normalize().negate();
          _tint.copy(_elAccent);
          targetScale = 0.62;
          stiff = 22;
          wantTrail = 1.1;
        } else {
          const expT = te - 0.45;
          const expand = Math.min(1, expT * 2.1);
          if (i < 160) {
            // Tier 1: Colossal Ancient Sword Monoliths ringing the dimensional horizon
            const idxM = i / 160;
            const ang = idxM * Math.PI * 2 + t * 0.09;
            const rad = (8.8 + (i % 4) * 1.85) * expand * fScale;
            const bob = Math.sin(t * 1.5 + m.phase) * 0.55;
            const baseH = -2.6 + (i % 5) * 1.65 + bob;
            _target.set(
              sim.anchor.x * 0.25 + Math.cos(ang) * rad,
              baseH * expand,
              sim.anchor.z * 0.25 + Math.sin(ang) * rad - 2.5
            );
            // Alternate sky-piercing monoliths and abyss-pointing execution pillars
            _dir.set(0, i % 3 === 0 ? -1 : 1, 0);
            _tint.copy(i % 3 === 0 ? _elAccent : _elPrimary);
            targetScale = (1.65 + m.rand * 0.85) * expand;
            stiff = 12;
            wantTrail = 2.4;
          } else if (i < 340) {
            // Tier 2: High-velocity inclined Astral Comet Belts streaking across the vault
            const belt = i % 3;
            const beltTilt = (belt - 1) * 0.62;
            const orbitR = (5.6 + (i % 5) * 1.15) * expand * fScale;
            const spd = (belt === 1 ? -1 : 1) * (1.55 + m.rand * 0.45);
            const ang = m.lon * 2.0 + t * spd;
            const ox = Math.cos(ang) * orbitR;
            const oz = Math.sin(ang) * orbitR;
            const oy = Math.sin(ang) * Math.sin(beltTilt) * orbitR * 0.72;
            _target.set(sim.anchor.x * 0.35 + ox, sim.anchor.y * 0.35 + oy, sim.anchor.z * 0.35 + oz - 1.5);
            _dir
              .set(-Math.sin(ang) * spd, Math.cos(ang) * Math.sin(beltTilt) * 0.72 * spd, Math.cos(ang) * spd)
              .normalize();
            bank = beltTilt * 0.8;
            _tint.copy(belt === 0 ? _elAccent : belt === 1 ? _elPrimary : _elSecondary);
            targetScale = 0.88;
            stiff = 15;
            wantTrail = 3.1;
          } else {
            // Tier 3: Sovereign Immortal Halo tightly tracking your hands inside the Domain
            const idxH = i - 340; // 0..139
            const inner = idxH < 56;
            const countInRing = inner ? 56 : 84;
            const localIdx = inner ? idxH : idxH - 56;
            const ang = (localIdx / countInRing) * Math.PI * 2 + t * (inner ? -1.1 : 0.75);
            const haloR = (inner ? 1.85 : 3.25) * expand * fScale;
            _p.set(Math.cos(ang) * haloR, Math.sin(ang) * haloR, inner ? 0.3 : -0.35).applyQuaternion(_tiltQ);
            _target.copy(sim.anchor).add(_p);
            _dir.set(Math.cos(ang), Math.sin(ang), 0.15).normalize().applyQuaternion(_tiltQ);
            _tint.copy(inner ? _elAccent : _elPrimary);
            targetScale = inner ? 0.78 : 0.92;
            stiff = 18;
            wantTrail = 1.6;
          }
        }
      }

      // ---- Smooth spring-damper steering
      const cx = pos[i3], cy = pos[i3 + 1], cz = pos[i3 + 2];
      const k = stiff * stiff;
      const c = 2 * stiff * 0.84;
      let vx = vel[i3] + ((_target.x - cx) * k - vel[i3] * c) * dt;
      let vy = vel[i3 + 1] + ((_target.y - cy) * k - vel[i3 + 1] * c) * dt;
      let vz = vel[i3 + 2] + ((_target.z - cz) * k - vel[i3 + 2] * c) * dt;
      let sp = Math.hypot(vx, vy, vz);
      if (sp > MAX_SPEED) {
        const f = MAX_SPEED / sp;
        vx *= f; vy *= f; vz *= f;
        sp = MAX_SPEED;
      }
      const nx = cx + vx * dt, ny = cy + vy * dt, nz = cz + vz * dt;
      pos[i3] = nx; pos[i3 + 1] = ny; pos[i3 + 2] = nz;
      vel[i3] = vx; vel[i3 + 1] = vy; vel[i3 + 2] = vz;

      // ---- Orientation
      _fwd.copy(_dir);
      if (!verticalWrap && !forwardWrap && sp > 7) {
        _a.set(vx / sp, vy / sp, vz / sp);
        _fwd.lerp(_a, Math.min(0.75, (sp - 7) / 20)).normalize();
      }
      _qt.setFromUnitVectors(_UP, _fwd);
      bankArr[i] += (bank - bankArr[i]) * bankK;
      if (Math.abs(bankArr[i]) > 0.002) {
        _qb.setFromAxisAngle(_UP, bankArr[i]);
        _qt.multiply(_qb);
      }
      _q.fromArray(quat, i4).slerp(_qt, rotK);
      _q.toArray(quat, i4);

      scale[i] += (targetScale - scale[i]) * scaleK;
      const sc = scale[i];
      _s.set(sc, sc, sc);
      _p.set(nx, ny, nz);
      _m.compose(_p, _q, _s);
      swords.setMatrixAt(i, _m);

      // ---- Colors & shockwave glow
      blade[i3] += (_tint.r - blade[i3]) * colorK;
      blade[i3 + 1] += (_tint.g - blade[i3 + 1]) * colorK;
      blade[i3 + 2] += (_tint.b - blade[i3 + 2]) * colorK;
      guard[i3] += (_elAccent.r - guard[i3]) * colorK;
      guard[i3 + 1] += (_elAccent.g - guard[i3 + 1]) * colorK;
      guard[i3 + 2] += (_elAccent.b - guard[i3 + 2]) * colorK;
      const domainOverdrive = gesture === 'burst' ? 0.38 : 0;
      glow[i] = 1 + Math.min(1, sp / 22) * 0.9 + shockPulse * 0.7 + domainOverdrive;

      // ---- Light trails
      if (!verticalWrap && !forwardWrap) {
        wantTrail = Math.max(wantTrail, Math.min(2.2, sp * 0.055));
      }
      trailLen[i] += (wantTrail - trailLen[i]) * trailK;
      const tl = trailLen[i];
      if (tl < 0.03) {
        _s.set(0, 0, 0);
      } else {
        const wdt = (verticalWrap || forwardWrap ? 0.16 : 0.095) * sc;
        _s.set(wdt, tl, wdt);
      }
      _fwd.set(0, 1, 0).applyQuaternion(_q);
      _p.addScaledVector(_fwd, -0.5 * sc);
      _m.compose(_p, _q, _s);
      trails.setMatrixAt(i, _m);

      const ti = Math.min(1.1, tl) * (verticalWrap || forwardWrap ? 1.35 : 0.92);
      if (gesture === 'ascension') {
        trailCol[i3] = TRAIL_GOLD_WHITE.r * ti;
        trailCol[i3 + 1] = TRAIL_GOLD_WHITE.g * ti;
        trailCol[i3 + 2] = TRAIL_GOLD_WHITE.b * ti;
      } else {
        trailCol[i3] = blade[i3] * ti;
        trailCol[i3 + 1] = blade[i3 + 1] * ti;
        trailCol[i3 + 2] = blade[i3 + 2] * ti;
      }
    }

    swords.instanceMatrix.needsUpdate = true;
    trails.instanceMatrix.needsUpdate = true;
    bladeAttr.needsUpdate = true;
    guardAttr.needsUpdate = true;
    glowAttr.needsUpdate = true;
    trailAttr.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh ref={trailRef} args={[trailGeo, trailMat, COUNT]} frustumCulled={false} renderOrder={1} />
      <instancedMesh ref={swordRef} args={[swordGeo, swordMat, COUNT]} frustumCulled={false} />
    </group>
  );
}
