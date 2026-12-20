import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useHandStore, type Gesture } from '../store/handStore';
import { createJianGeometry, createTrailGeometry } from './swordGeometry';
import { halfHeightAt } from '../config';

const COUNT = 480;
const HIST = 150; // flight path history samples (~2.5s)
const MAX_SPEED = 45;

// Palette
const EMERALD = new THREE.Color('#22ff88');
const JADE = new THREE.Color('#4ade80');
const GOLD_ORANGE = new THREE.Color('#ffaa33');
const GOLD = new THREE.Color('#ffd700');
const TRAIL_GOLD_WHITE = new THREE.Color(1.0, 0.86, 0.55);

// ---------- Shaders ----------
const swordVert = /* glsl */ `
  attribute float aPart;
  attribute float aV;
  attribute float aEdge;
  attribute vec3 aBlade;
  attribute float aGlow;
  varying float vPart;
  varying float vV;
  varying float vEdge;
  varying vec3 vBlade;
  varying float vGlow;
  void main() {
    vPart = aPart; vV = aV; vEdge = aEdge; vBlade = aBlade; vGlow = aGlow;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const swordFrag = /* glsl */ `
  varying float vPart;
  varying float vV;
  varying float vEdge;
  varying vec3 vBlade;
  varying float vGlow;
  void main() {
    vec3 col;
    if (vPart < 0.5) {
      // Jade blade: brighter spine + hot white-green tip
      col = vBlade * (0.55 + 0.55 * vEdge + 0.35 * vV);
      col = mix(col, vec3(0.85, 1.0, 0.9), smoothstep(0.82, 1.0, vV) * 0.55);
    } else if (vPart < 1.5) {
      col = vec3(1.0, 0.78, 0.22) * 1.35; // bright gold guard / pommel
    } else {
      col = vec3(1.0, 0.62, 0.15) * 0.8;  // deep gold grip
    }
    gl_FragColor = vec4(col * vGlow, 1.0);
  }
`;

const trailVert = /* glsl */ `
  attribute vec3 aTrail;
  varying vec2 vUv;
  varying vec3 vTrail;
  void main() {
    vUv = uv; vTrail = aTrail;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const trailFrag = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vTrail;
  void main() {
    float along = pow(max(vUv.y, 1e-4), 1.6);                         // bright at hilt, fades downward
    float edge = max(1.0 - abs(vUv.x - 0.5) * 2.0, 1e-4);
    float across = pow(edge, 2.2); // soft beam edges
    float core = pow(edge, 10.0) * 0.8;
    vec3 col = vTrail * along * (across + core);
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
}

const rnd = (s: number) => {
  const x = Math.sin(s * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

function buildMetas(): Meta[] {
  // Lotus: 6 concentric rings, counts proportional to radius.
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
      ascZ: -9 + rnd(i * 9.1 + 4) * 14, // -9 (far) .. +5 (near)
      ascOff: rnd(i * 11.7 + 5),
      ascSpeed: 0.05 + rnd(i * 13.3 + 6) * 0.07,
      ascScale: 0.85 + rnd(i * 17.9 + 7) * 0.5,
      ascTrail: 2.4 + rnd(i * 19.1 + 8) * 3.2,
    });
  }
  return metas;
}

// ---------- Scratch (zero allocations per frame) ----------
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
const _qx = new THREE.Quaternion();
const _qy = new THREE.Quaternion();
const _tilt = new THREE.Vector3(0.35, 1, 0.15).normalize();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _headGoal = new THREE.Vector3();
const _headDesired = new THREE.Vector3();
const _tint = new THREE.Color();

export function SwordSwarm() {
  const swordRef = useRef<THREE.InstancedMesh>(null);
  const trailRef = useRef<THREE.InstancedMesh>(null);
  const viewport = useThree((s) => s.size);

  const metas = useMemo(buildMetas, []);

  const { swordGeo, trailGeo, swordMat, trailMat, bladeAttr, glowAttr, trailAttr } = useMemo(() => {
    const swordGeo = createJianGeometry();
    const trailGeo = createTrailGeometry();
    const bladeAttr = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3);
    const glowAttr = new THREE.InstancedBufferAttribute(new Float32Array(COUNT).fill(1), 1);
    const trailAttr = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3);
    bladeAttr.setUsage(THREE.DynamicDrawUsage);
    glowAttr.setUsage(THREE.DynamicDrawUsage);
    trailAttr.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < COUNT; i++) {
      EMERALD.toArray(bladeAttr.array as Float32Array, i * 3);
    }
    swordGeo.setAttribute('aBlade', bladeAttr);
    swordGeo.setAttribute('aGlow', glowAttr);
    trailGeo.setAttribute('aTrail', trailAttr);

    const swordMat = new THREE.ShaderMaterial({ vertexShader: swordVert, fragmentShader: swordFrag });
    const trailMat = new THREE.ShaderMaterial({
      vertexShader: trailVert,
      fragmentShader: trailFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    return { swordGeo, trailGeo, swordMat, trailMat, bladeAttr, glowAttr, trailAttr };
  }, []);

  useEffect(
    () => () => {
      swordGeo.dispose();
      trailGeo.dispose();
      swordMat.dispose();
      trailMat.dispose();
    },
    [swordGeo, trailGeo, swordMat, trailMat]
  );

  // Mutable simulation state
  const sim = useMemo(() => {
    const pos = new Float32Array(COUNT * 3);
    const vel = new Float32Array(COUNT * 3);
    const quat = new Float32Array(COUNT * 4);
    const scale = new Float32Array(COUNT).fill(0.8);
    const trailLen = new Float32Array(COUNT);
    const bankArr = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      // Start scattered so the swarm dramatically converges on load.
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
      mode: 'lotus' as Gesture,
      modeStart: 0,
    };
  }, []);

  useFrame((state, delta) => {
    const swords = swordRef.current;
    const trails = trailRef.current;
    if (!swords || !trails) return;

    const dt = Math.min(delta, 1 / 30);
    const t = state.clock.elapsedTime;
    const { gesture, targetPos } = useHandStore.getState();
    const aspect = viewport.width / Math.max(viewport.height, 1);

    if (gesture !== sim.mode) {
      sim.mode = gesture;
      sim.modeStart = t;
    }
    const te = t - sim.modeStart;

    // Fast anchor follow (tracker already smooths with One-Euro).
    sim.anchor.lerp(targetPos, 1 - Math.exp(-dt * 22));

    // ---- Flight "dragon head": chases the hand with whip steering + a gentle loop so the ribbon never collapses.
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

    // ---- Sphere global rotation (continuous 3D tumble)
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
      let ascension = false;

      if (gesture === 'lotus') {
        // ---------- 1. 莲花剑阵: flat radial starburst facing camera ----------
        const ang = m.ringAngle + t * (m.ring % 2 === 0 ? 0.24 : 0.17);
        const r = m.ringRadius * (1 + Math.sin(t * 2 + m.ring * 0.7) * 0.025);
        const c = Math.cos(ang), s = Math.sin(ang);
        _target.set(sim.anchor.x + c * r, sim.anchor.y + s * r, sim.anchor.z - m.ring * 0.07);
        _dir.set(c, s, 0);
        // inner rings golden-orange → outer rings emerald
        const k = Math.min(1, Math.max(0, (m.ring - 1) / 2.5));
        _tint.copy(GOLD_ORANGE).lerp(EMERALD, k);
        targetScale = 0.82;
        stiff = 9;
      } else if (gesture === 'flight') {
        // ---------- 2. 御剑飞行: horizontal comet / dragon ribbon chasing the hand ----------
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

        const spread = 0.1 + m.streamT * 1.15;
        const w = m.phase + t * 2.6 + m.streamT * 9;
        _target
          .copy(_p)
          .addScaledVector(_side1, Math.cos(w) * spread * 0.45)
          .addScaledVector(_side2, Math.sin(w) * spread);
        _dir.copy(_tan);
        // Bank into turns from local path curvature
        const curv = _tan.x * _tan2.y - _tan.y * _tan2.x;
        bank = Math.max(-1.3, Math.min(1.3, curv * 6)) + Math.sin(w) * 0.25;
        _tint.copy(m.rand > 0.82 ? GOLD : EMERALD).lerp(JADE, m.streamT * 0.5);
        targetScale = 0.78 * (1 - m.streamT * 0.3);
        stiff = 16;
      } else if (gesture === 'sphere') {
        // ---------- 3. 护体剑球: vortex → hollow sphere, swords tangent along spiral bands ----------
        const vortex = Math.exp(-te * 2.4);
        const lonA = m.lon + m.lat * 1.6 + t * 0.9 + vortex * 6;
        const R = 2.3 * (1 + 1.8 * vortex);
        const cl = Math.cos(m.lat), sl = Math.sin(m.lat);
        const co = Math.cos(lonA), so = Math.sin(lonA);
        _p.set(cl * co * R, sl * R, cl * so * R).applyQuaternion(_sphereQ);
        _target.copy(sim.anchor).add(_p);
        // tangent = longitude tangent tilted toward latitude → spiral bands
        const sgn = m.band % 2 === 0 ? 1 : -1;
        _dir
          .set(-so * 0.88 - sl * co * 0.47 * sgn, cl * 0.47 * sgn, co * 0.88 - sl * so * 0.47 * sgn)
          .normalize()
          .applyQuaternion(_sphereQ);
        _tint.copy(m.band % 2 === 0 ? EMERALD : GOLD);
        targetScale = 0.6;
        stiff = 11;
        wantTrail = vortex * 1.2;
      } else {
        // ---------- 4. 万剑归宗: vertical barrage filling the screen at varied depths ----------
        ascension = true;
        const hh = halfHeightAt(m.ascZ);
        const hw = hh * aspect;
        const span = hh * 2.4;
        const cyc = (m.ascOff + t * m.ascSpeed) % 1;
        const ty = -hh * 1.25 + cyc * span + Math.sin(t * 1.6 + m.phase) * 0.12;
        _target.set((m.ascU - 0.5) * 2 * hw * 0.96 + sim.anchor.x * 0.15, ty, m.ascZ);
        // Wrap: re-spawn below the screen instead of flying back down.
        if (py - ty > span * 0.5) {
          pos[i3 + 1] = ty;
          vel[i3] = vel[i3 + 1] = vel[i3 + 2] = 0;
          trailLen[i] = 0;
        }
        _dir.set(0, 1, 0);
        _tint.copy(m.rand > 0.85 ? JADE : EMERALD);
        targetScale = m.ascScale;
        wantTrail = m.ascTrail * m.ascScale;
        stiff = te < 0.6 ? 9 : 7;
      }

      // ---- Smooth spring-damper steering with gentle inertia & graceful arcs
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

      // ---- Orientation: formation direction, blended toward velocity during fast transitions
      _fwd.copy(_dir);
      if (!ascension && sp > 7) {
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

      // ---- Colors: tint lerp + velocity-reactive glow
      blade[i3] += (_tint.r - blade[i3]) * colorK;
      blade[i3 + 1] += (_tint.g - blade[i3 + 1]) * colorK;
      blade[i3 + 2] += (_tint.b - blade[i3 + 2]) * colorK;
      glow[i] = 1 + Math.min(1, sp / 22) * 0.9;

      // ---- Light trails (beams in Ascension, speed streaks otherwise)
      if (!ascension) wantTrail = Math.max(wantTrail, Math.min(2.2, sp * 0.055));
      trailLen[i] += (wantTrail - trailLen[i]) * trailK;
      const tl = trailLen[i];
      if (tl < 0.03) {
        _s.set(0, 0, 0);
      } else {
        const wdt = (ascension ? 0.16 : 0.09) * sc;
        _s.set(wdt, tl, wdt);
      }
      _fwd.set(0, 1, 0).applyQuaternion(_q);
      _p.addScaledVector(_fwd, -0.5 * sc);
      _m.compose(_p, _q, _s);
      trails.setMatrixAt(i, _m);

      const ti = Math.min(1, tl) * (ascension ? 1.35 : 0.9);
      if (ascension) {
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
