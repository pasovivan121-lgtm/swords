import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEMENT_PALETTES, useHandStore, type Gesture } from '../store/handStore';

const EMBER_COUNT = 720;
const RIBBON_NODES = 38;
const BOLT_COUNT = 8;
const BOLT_SEGS = 7;

const emberVert = /* glsl */ `
  attribute float aSize;
  attribute float aMix;
  attribute float aPhase;
  uniform float uTime;
  uniform vec3 uPrimary;
  uniform vec3 uAccent;
  varying vec3 vCol;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float flicker = 0.55 + 0.45 * sin(uTime * 5.5 + aPhase * 12.0);
    vCol = mix(uPrimary, uAccent, aMix) * (1.15 + flicker * 0.65);
    vAlpha = flicker;
    gl_PointSize = aSize * (95.0 / max(-mv.z, 1.0));
  }
`;

const emberFrag = /* glsl */ `
  varying vec3 vCol;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float glow = pow(max(1.0 - d * 2.0, 1e-4), 2.2);
    float hot = pow(max(1.0 - d * 2.0, 1e-4), 8.0) * 0.9;
    gl_FragColor = vec4((vCol * glow + vec3(1.0) * hot * 0.48) * vAlpha, 1.0);
  }
`;

const shockVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const shockFrag = /* glsl */ `
  uniform float uProgress;
  uniform vec3 uColor;
  uniform vec3 uAccent;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float front = uProgress;
    float width = 0.06 + (1.0 - uProgress) * 0.09;
    float wave = smoothstep(width, 0.0, abs(r - front));
    float innerEcho = smoothstep(width * 0.7, 0.0, abs(r - front * 0.76)) * 0.5;
    float fade = pow(max(1.0 - uProgress, 1e-4), 1.35);

    float ang = atan(p.y, p.x);
    float streaks = 0.75 + 0.25 * cos(ang * 16.0 + uProgress * 12.0);

    vec3 col = mix(uColor, uAccent, smoothstep(front - width, front + width * 0.4, r));
    col = mix(col, vec3(1.0), wave * 0.5);
    float intensity = (wave * 1.75 + innerEcho) * streaks * fade;
    gl_FragColor = vec4(col * intensity, 1.0);
  }
`;

const coreVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const coreFrag = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uColor;
  uniform vec3 uAccent;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float a = atan(p.y, p.x);
    float orb = exp(-r * r * 11.0) * 1.2;
    float ring1 = smoothstep(0.025, 0.0, abs(r - 0.52 - 0.04 * cos(a * 6.0 + uTime * 3.2))) * 0.9;
    float ring2 = smoothstep(0.018, 0.0, abs(r - 0.76 + 0.03 * sin(a * 8.0 - uTime * 2.4))) * 0.6;
    float wisps = pow(max(0.5 + 0.5 * sin(a * 5.0 - r * 7.0 + uTime * 4.2), 1e-4), 4.0)
                  * smoothstep(0.95, 0.2, r) * 0.38;

    vec3 col = mix(uColor, uAccent, clamp(ring1 + r * 0.5, 0.0, 1.0));
    col = mix(col, vec3(1.0), clamp(orb * 0.58, 0.0, 1.0));
    float total = (orb + ring1 + ring2 + wisps) * uIntensity;
    gl_FragColor = vec4(col * total, 1.0);
  }
`;

const ribbonVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ribbonFrag = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uPrimary;
  uniform vec3 uAccent;
  varying vec2 vUv;
  void main() {
    // vUv.x = 0 (head at hand) .. 1 (tail fade)
    float tailFade = pow(max(1.0 - vUv.x, 1e-4), 1.65) * smoothstep(0.0, 0.06, vUv.x);
    float edge = max(1.0 - abs(vUv.y - 0.5) * 2.0, 1e-4);
    float silk = pow(edge, 1.8) * (0.8 + 0.2 * sin(vUv.x * 22.0 - uTime * 12.0));
    float core = pow(edge, 9.0) * 0.95;
    vec3 col = mix(uAccent, uPrimary, vUv.x);
    vec3 outCol = (col * silk + vec3(1.0) * core * 0.65) * tailFade * uIntensity;
    gl_FragColor = vec4(outCol, 1.0);
  }
`;

const _cPrimary = new THREE.Color();
const _cAccent = new THREE.Color();
const _prevAnchor = new THREE.Vector3();
const _side = new THREE.Vector3();
const _tan = new THREE.Vector3();

/**
 * 5 layers of high-impact Xianxia visual effects:
 * 1. 720 swirling GPU-shaded elemental Qi embers & sword sparks
 * 2. Glowing Hand Qi Core / Lotus Seal anchored to the user's hand
 * 3. Expanding 3D shockwave rings on formation switches, Elemental Shift, and Domain transitions
 * 4. 3D Hand Sword-Qi Calligraphy Ribbon trailing live hand swipes
 * 5. Crackling 3D Spirit-Lightning Bolts arcing around the hand & domain
 */
export function SpiritEffects() {
  const pointsRef = useRef<THREE.Points>(null);
  const shockRef = useRef<THREE.Mesh>(null);
  const coreRef = useRef<THREE.Mesh>(null);
  const lightningRef = useRef<THREE.LineSegments>(null);

  // 1. Embers
  const { emberGeo, posAttr, seeds } = useMemo(() => {
    const pos = new Float32Array(EMBER_COUNT * 3);
    const sizes = new Float32Array(EMBER_COUNT);
    const mixes = new Float32Array(EMBER_COUNT);
    const phases = new Float32Array(EMBER_COUNT);
    const seeds = new Float32Array(EMBER_COUNT * 4);

    for (let i = 0; i < EMBER_COUNT; i++) {
      const r1 = Math.random();
      const r2 = Math.random();
      const r3 = Math.random();
      const r4 = Math.random();
      pos[i * 3] = (r1 - 0.5) * 20;
      pos[i * 3 + 1] = (r2 - 0.5) * 14;
      pos[i * 3 + 2] = (r3 - 0.5) * 10;
      sizes[i] = 0.55 + Math.pow(r4, 2.2) * 1.85;
      mixes[i] = r2 > 0.62 ? 0.85 : r2 * 0.45;
      phases[i] = r1 * Math.PI * 2;
      seeds[i * 4] = r1;
      seeds[i * 4 + 1] = r2;
      seeds[i * 2 + 2 - (i * 2) + i * 2] = seeds[i * 4 + 2]; // noop safe
      seeds[i * 4 + 2] = r3;
      seeds[i * 4 + 3] = 0.45 + r4 * 1.25;
    }

    const g = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(pos, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', posAttr);
    g.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    g.setAttribute('aMix', new THREE.BufferAttribute(mixes, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    return { emberGeo: g, posAttr, seeds };
  }, []);

  // 4. 3D Hand Sword-Qi Calligraphy Ribbon geometry
  const { ribbonGeo, ribbonPosAttr, ribbonNodes } = useMemo(() => {
    const verts = new Float32Array(RIBBON_NODES * 2 * 3);
    const uvs = new Float32Array(RIBBON_NODES * 2 * 2);
    const indices: number[] = [];

    for (let i = 0; i < RIBBON_NODES; i++) {
      const u = i / (RIBBON_NODES - 1);
      uvs[i * 4] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;
      if (i < RIBBON_NODES - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const g = new THREE.BufferGeometry();
    const ribbonPosAttr = new THREE.BufferAttribute(verts, 3);
    ribbonPosAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', ribbonPosAttr);
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setIndex(indices);
    const ribbonNodes = new Float32Array(RIBBON_NODES * 3);
    return { ribbonGeo: g, ribbonPosAttr, ribbonNodes };
  }, []);

  // 5. Crackling 3D Spirit-Lightning geometry
  const { boltGeo, boltPosAttr, boltColAttr, boltMat } = useMemo(() => {
    const totalVerts = BOLT_COUNT * BOLT_SEGS * 2;
    const pos = new Float32Array(totalVerts * 3);
    const col = new Float32Array(totalVerts * 3);
    const g = new THREE.BufferGeometry();
    const boltPosAttr = new THREE.BufferAttribute(pos, 3);
    const boltColAttr = new THREE.BufferAttribute(col, 3);
    boltPosAttr.setUsage(THREE.DynamicDrawUsage);
    boltColAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', boltPosAttr);
    g.setAttribute('color', boltColAttr);
    const boltMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return { boltGeo: g, boltPosAttr, boltColAttr, boltMat };
  }, []);

  const emberUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPrimary: { value: new THREE.Color('#22ff88') },
      uAccent: { value: new THREE.Color('#ffaa33') },
    }),
    []
  );

  const shockUniforms = useMemo(
    () => ({
      uProgress: { value: 1 },
      uColor: { value: new THREE.Color('#22ff88') },
      uAccent: { value: new THREE.Color('#ffaa33') },
    }),
    []
  );

  const coreUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIntensity: { value: 0.4 },
      uColor: { value: new THREE.Color('#22ff88') },
      uAccent: { value: new THREE.Color('#ffaa33') },
    }),
    []
  );

  const ribbonUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIntensity: { value: 0.6 },
      uPrimary: { value: new THREE.Color('#22ff88') },
      uAccent: { value: new THREE.Color('#ffaa33') },
    }),
    []
  );

  useEffect(
    () => () => {
      emberGeo.dispose();
      ribbonGeo.dispose();
      boltGeo.dispose();
      boltMat.dispose();
    },
    [emberGeo, ribbonGeo, boltGeo, boltMat]
  );

  const stateRef = useRef({
    anchor: new THREE.Vector3(),
    ribbonSeeded: false,
    ribbonIntensity: 0.5,
    boltRefreshTimer: 0,
    lastGesture: 'lotus' as Gesture,
    lastShockAt: -10000,
    burstTriggered: false,
    burstEnterTime: 0,
    shockTimer: 1.0,
    shockMaxScale: 12,
    shockOrigin: new THREE.Vector3(),
    coreIntensity: 0.4,
  });

  useFrame((st, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const t = st.clock.elapsedTime;
    const { gesture, element, targetPos, formationScale, shockwaveAt, isTracking } =
      useHandStore.getState();
    const pDt = dt;
    const s = stateRef.current;

    const pal = ELEMENT_PALETTES[element];
    _cPrimary.set(pal.primary);
    _cAccent.set(pal.accent);
    const ck = 1 - Math.exp(-dt * 5);

    emberUniforms.uTime.value = t;
    emberUniforms.uPrimary.value.lerp(_cPrimary, ck);
    emberUniforms.uAccent.value.lerp(_cAccent, ck);

    coreUniforms.uTime.value = t;
    coreUniforms.uColor.value.lerp(_cPrimary, ck);
    coreUniforms.uAccent.value.lerp(_cAccent, ck);

    shockUniforms.uColor.value.lerp(_cPrimary, ck);
    shockUniforms.uAccent.value.lerp(_cAccent, ck);

    ribbonUniforms.uTime.value = t;
    ribbonUniforms.uPrimary.value.lerp(_cPrimary, ck);
    ribbonUniforms.uAccent.value.lerp(_cAccent, ck);

    _prevAnchor.copy(s.anchor);
    s.anchor.lerp(targetPos, 1 - Math.exp(-dt * 20));
    const handSpeed = s.anchor.distanceTo(_prevAnchor) / Math.max(dt, 1e-3);

    // Trigger 3D shockwave on gesture change, Elemental Shift, or Domain Burst detonation
    const triggerShock = (scale: number) => {
      s.shockTimer = 0;
      s.shockMaxScale = scale;
      s.shockOrigin.copy(s.anchor);
    };

    if (gesture !== s.lastGesture) {
      s.lastGesture = gesture;
      if (gesture === 'burst') {
        s.burstEnterTime = t;
        s.burstTriggered = false;
        triggerShock(8.5);
      } else {
        triggerShock(11.5 * formationScale);
      }
    }

    if (gesture === 'burst' && !s.burstTriggered && t - s.burstEnterTime >= 0.45) {
      s.burstTriggered = true;
      triggerShock(26.0 * formationScale);
    }

    if (shockwaveAt !== s.lastShockAt) {
      s.lastShockAt = shockwaveAt;
      if (shockwaveAt > 0) triggerShock(16.5 * formationScale);
    }

    // Update expanding shockwave mesh
    if (shockRef.current) {
      if (s.shockTimer < 1.0) {
        s.shockTimer = Math.min(1.0, s.shockTimer + dt * 1.55);
        shockRef.current.visible = true;
        shockRef.current.position.copy(s.shockOrigin);
        const sc = 0.6 + s.shockMaxScale * (1 - Math.pow(1 - s.shockTimer, 2.4));
        shockRef.current.scale.setScalar(sc);
        shockUniforms.uProgress.value = s.shockTimer;
      } else {
        shockRef.current.visible = false;
      }
    }

    // Update Hand Qi Core aura
    if (coreRef.current) {
      const wantCore =
        gesture === 'sphere' || gesture === 'blackhole'
          ? 1.18
          : gesture === 'burst' || gesture === 'crossslash'
            ? 1.45
            : gesture === 'lotus' || gesture === 'drill' || gesture === 'colossus'
              ? 0.76
              : isTracking
                ? 0.48
                : 0.28;
      s.coreIntensity += (wantCore - s.coreIntensity) * (1 - Math.exp(-dt * 6));
      coreUniforms.uIntensity.value = s.coreIntensity;
      coreRef.current.position.copy(s.anchor);
      const pulse = 1 + Math.sin(t * 4.2) * 0.07;
      const baseSc = gesture === 'sphere' ? 2.5 : gesture === 'burst' ? 3.5 : 2.15;
      coreRef.current.scale.setScalar(baseSc * formationScale * pulse);
    }

    // Update 3D Hand Sword-Qi Calligraphy Ribbon
    if (!s.ribbonSeeded) {
      for (let k = 0; k < RIBBON_NODES; k++) {
        ribbonNodes[k * 3] = s.anchor.x;
        ribbonNodes[k * 3 + 1] = s.anchor.y;
        ribbonNodes[k * 3 + 2] = s.anchor.z;
      }
      s.ribbonSeeded = true;
    }
    if (true) {
      // Head node follows hand + slight orbital breath so ribbon stays graceful even when still
      ribbonNodes[0] = s.anchor.x + Math.cos(t * 3.4) * 0.14;
      ribbonNodes[1] = s.anchor.y + Math.sin(t * 3.4) * 0.14;
      ribbonNodes[2] = s.anchor.z;
      const followNode = 1 - Math.exp(-dt * 34);
      for (let k = 1; k < RIBBON_NODES; k++) {
        const k3 = k * 3;
        const p3 = (k - 1) * 3;
        ribbonNodes[k3] += (ribbonNodes[p3] - ribbonNodes[k3]) * followNode;
        ribbonNodes[k3 + 1] += (ribbonNodes[p3 + 1] - ribbonNodes[k3 + 1]) * followNode;
        ribbonNodes[k3 + 2] += (ribbonNodes[p3 + 2] - ribbonNodes[k3 + 2]) * followNode;
      }
    }

    const wantRibbon = Math.min(1.45, 0.32 + handSpeed * 0.065 + (gesture === 'burst' ? 0.45 : 0));
    s.ribbonIntensity += (wantRibbon - s.ribbonIntensity) * (1 - Math.exp(-dt * 8));
    ribbonUniforms.uIntensity.value = s.ribbonIntensity;

    const rVerts = ribbonPosAttr.array as Float32Array;
    const baseHalfW = (0.14 + Math.min(0.28, handSpeed * 0.012)) * formationScale;
    for (let k = 0; k < RIBBON_NODES; k++) {
      const k3 = k * 3;
      const prevIdx = Math.max(0, k - 1) * 3;
      const nextIdx = Math.min(RIBBON_NODES - 1, k + 1) * 3;
      _tan.set(
        ribbonNodes[prevIdx] - ribbonNodes[nextIdx],
        ribbonNodes[prevIdx + 1] - ribbonNodes[nextIdx + 1],
        ribbonNodes[prevIdx + 2] - ribbonNodes[nextIdx + 2]
      );
      if (_tan.lengthSq() < 1e-6) _tan.set(1, 0, 0);
      _tan.normalize();
      // Perpendicular in screen XY plane for crisp brush width facing camera
      _side.set(-_tan.y, _tan.x, 0);
      if (_side.lengthSq() < 1e-5) _side.set(0, 1, 0);
      _side.normalize();

      const taper = 1 - k / (RIBBON_NODES - 1);
      const hw = baseHalfW * Math.sin(Math.pow(taper, 0.7) * Math.PI * 0.92);
      const nx = ribbonNodes[k3];
      const ny = ribbonNodes[k3 + 1];
      const nz = ribbonNodes[k3 + 2];

      const vIdx = k * 6;
      rVerts[vIdx] = nx + _side.x * hw;
      rVerts[vIdx + 1] = ny + _side.y * hw;
      rVerts[vIdx + 2] = nz;
      rVerts[vIdx + 3] = nx - _side.x * hw;
      rVerts[vIdx + 4] = ny - _side.y * hw;
      rVerts[vIdx + 5] = nz;
    }
    ribbonPosAttr.needsUpdate = true;

    // Update Crackling 3D Spirit-Lightning Arcs (~22 Hz re-jag for authentic electric snap)
    const highEnergy =
      gesture === 'burst' ||
      gesture === 'colossus' ||
      gesture === 'blackhole' ||
      gesture === 'crossslash' ||
      gesture === 'prison' ||
      gesture === 'drill';
    const boltEnergy = Math.min(1.0, (highEnergy ? 0.85 : 0.22) + handSpeed * 0.045);

    if (lightningRef.current) {
      lightningRef.current.visible = boltEnergy > 0.15;
      s.boltRefreshTimer += pDt;
      if (s.boltRefreshTimer >= 0.042) {
        s.boltRefreshTimer = 0;
        const bPos = boltPosAttr.array as Float32Array;
        const bCol = boltColAttr.array as Float32Array;
        const reach =
          (gesture === 'burst' && s.burstTriggered ? 10.5 : highEnergy ? 4.4 : 2.3) * formationScale;

        for (let b = 0; b < BOLT_COUNT; b++) {
          const active = (b / BOLT_COUNT) < boltEnergy;
          const theta = Math.random() * Math.PI * 2;
          const phi = (Math.random() - 0.5) * Math.PI * 0.85;
          const rStart = (gesture === 'burst' && s.burstTriggered ? 1.2 : 0.25) * formationScale;
          const rEnd = (0.7 + Math.random() * 0.55) * reach;

          const sx = s.anchor.x + Math.cos(theta) * Math.cos(phi) * rStart;
          const sy = s.anchor.y + Math.sin(phi) * rStart;
          const sz = s.anchor.z + Math.sin(theta) * Math.cos(phi) * rStart;

          const ex = s.anchor.x + Math.cos(theta + (Math.random() - 0.5) * 0.9) * Math.cos(phi) * rEnd;
          const ey = s.anchor.y + Math.sin(phi + (Math.random() - 0.5) * 0.6) * rEnd;
          const ez = s.anchor.z + Math.sin(theta + (Math.random() - 0.5) * 0.9) * Math.cos(phi) * rEnd;

          let lx = sx;
          let ly = sy;
          let lz = sz;

          const useAccent = b % 2 === 0;
          const cr = (useAccent ? _cAccent.r : _cPrimary.r) * 1.45;
          const cg = (useAccent ? _cAccent.g : _cPrimary.g) * 1.45;
          const cb = (useAccent ? _cAccent.b : _cPrimary.b) * 1.45;

          for (let seg = 0; seg < BOLT_SEGS; seg++) {
            const idx = (b * BOLT_SEGS + seg) * 6;
            const u = (seg + 1) / BOLT_SEGS;
            const jag = active ? Math.sin(u * Math.PI) * reach * 0.24 : 0;
            const nx =
              seg === BOLT_SEGS - 1
                ? ex
                : sx + (ex - sx) * u + (Math.random() - 0.5) * jag;
            const ny =
              seg === BOLT_SEGS - 1
                ? ey
                : sy + (ey - sy) * u + (Math.random() - 0.5) * jag;
            const nz =
              seg === BOLT_SEGS - 1
                ? ez
                : sz + (ez - sz) * u + (Math.random() - 0.5) * jag;

            if (!active) {
              bPos[idx] = bPos[idx + 1] = bPos[idx + 2] = 0;
              bPos[idx + 3] = bPos[idx + 4] = bPos[idx + 5] = 0;
            } else {
              bPos[idx] = lx;
              bPos[idx + 1] = ly;
              bPos[idx + 2] = lz;
              bPos[idx + 3] = nx;
              bPos[idx + 4] = ny;
              bPos[idx + 5] = nz;
            }

            const fade = (1 - u * 0.55) * boltEnergy;
            bCol[idx] = cr * fade + 0.25;
            bCol[idx + 1] = cg * fade + 0.25;
            bCol[idx + 2] = cb * fade + 0.25;
            bCol[idx + 3] = cr * fade;
            bCol[idx + 4] = cg * fade;
            bCol[idx + 5] = cb * fade;

            lx = nx;
            ly = ny;
            lz = nz;
          }
        }
        boltPosAttr.needsUpdate = true;
        boltColAttr.needsUpdate = true;
      }
    }

    // Update swirling Qi embers
    const arr = posAttr.array as Float32Array;
    const ax = s.anchor.x;
    const ay = s.anchor.y;
    const az = s.anchor.z;

    for (let i = 0; i < EMBER_COUNT; i++) {
      const i3 = i * 3;
      const i4 = i * 4;
      const r1 = seeds[i4];
      const r2 = seeds[i4 + 1];
      const r3 = seeds[i4 + 2];
      const spd = seeds[i4 + 3];

      let x = arr[i3];
      let y = arr[i3 + 1];
      let z = arr[i3 + 2];

      if (gesture === 'ascension') {
        y += pDt * (2.6 + spd * 3.8);
        x += Math.sin(t * 1.8 + r1 * 12) * pDt * 0.9;
        if (y > 11) {
          y = -11;
          x = (r1 - 0.5) * 24;
          z = -8 + r3 * 13;
        }
      } else if (gesture === 'meteor') {
        y -= pDt * (4.5 + spd * 5.2);
        x += Math.cos(t * 1.5 + r2 * 10) * pDt * 0.6;
        if (y < -11) {
          y = 11;
          x = (r1 - 0.5) * 24;
          z = -8 + r3 * 13;
        }
      } else if (gesture === 'barrage') {
        z -= pDt * (10 + spd * 12);
        if (z < -18) {
          z = az + 3;
          x = ax + (r1 - 0.5) * 4.5 * formationScale;
          y = ay + (r2 - 0.5) * 4.5 * formationScale;
        }
      } else if (gesture === 'blackhole') {
        const dx = x - ax;
        const dy = y - ay;
        const dz = z - az;
        const dist = Math.hypot(dx, dz) + 1e-3;
        if (dist < 0.35 || dist > 11) {
          const ang = r1 * Math.PI * 2 + t;
          const spawnR = (4.2 + r2 * 3.5) * formationScale;
          x = ax + Math.cos(ang) * spawnR;
          y = ay + (r3 - 0.5) * 1.2;
          z = az + Math.sin(ang) * spawnR;
        } else {
          const pull = (2.6 + spd * 2.2) / Math.max(dist, 0.5);
          const swirl = (4.8 + spd * 2.5) / Math.max(dist, 0.5);
          x += (-dz * swirl - dx * pull) * pDt;
          z += (dx * swirl - dz * pull) * pDt;
          y += -dy * 2.2 * pDt;
        }
      } else {
        const orbitR = (1.1 + r1 * 4.8) * formationScale * (gesture === 'burst' && s.burstTriggered ? 2.4 : 1.0);
        const ang =
          r2 * Math.PI * 2 +
          t * (0.65 + spd * 0.85) * (i % 2 === 0 ? 1 : -0.8);
        const elev = (r3 - 0.5) * 4.6 * formationScale + Math.sin(t * 2.1 + r1 * 9) * 0.65;
        const tx = ax + Math.cos(ang) * orbitR;
        const ty = ay + elev;
        const tz = az + Math.sin(ang) * orbitR * 0.75;
        const follow = 1 - Math.exp(-pDt * (2.5 + spd * 2.2));
        x += (tx - x) * follow;
        y += (ty - y) * follow;
        z += (tz - z) * follow;
      }

      arr[i3] = x;
      arr[i3 + 1] = y;
      arr[i3 + 2] = z;
    }
    posAttr.needsUpdate = true;
  });

  return (
    <group>
      {/* 1. Swirling elemental Qi embers */}
      <points ref={pointsRef} geometry={emberGeo} frustumCulled={false} renderOrder={2}>
        <shaderMaterial
          vertexShader={emberVert}
          fragmentShader={emberFrag}
          uniforms={emberUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      {/* 2. Hand Qi Core Lotus Seal */}
      <mesh ref={coreRef} renderOrder={1}>
        <planeGeometry args={[1, 1]} />
        <shaderMaterial
          vertexShader={coreVert}
          fragmentShader={coreFrag}
          uniforms={coreUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* 3. Expanding 3D Shockwave Ring */}
      <mesh ref={shockRef} visible={false} renderOrder={3}>
        <planeGeometry args={[1, 1]} />
        <shaderMaterial
          vertexShader={shockVert}
          fragmentShader={shockFrag}
          uniforms={shockUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* 4. 3D Hand Sword-Qi Calligraphy Ribbon */}
      <mesh geometry={ribbonGeo} frustumCulled={false} renderOrder={2}>
        <shaderMaterial
          vertexShader={ribbonVert}
          fragmentShader={ribbonFrag}
          uniforms={ribbonUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* 5. Crackling 3D Spirit-Lightning Bolts */}
      <lineSegments
        ref={lightningRef}
        geometry={boltGeo}
        material={boltMat}
        frustumCulled={false}
        renderOrder={3}
      />
    </group>
  );
}
