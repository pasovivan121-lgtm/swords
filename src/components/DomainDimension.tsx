import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEMENT_PALETTES, useHandStore } from '../store/handStore';

// ---------- 1. 360° Pocket-Dimension Reality Dome ----------
const domeVert = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const domeFrag = /* glsl */ `
  uniform float uTime;
  uniform float uMix;
  uniform vec3 uPrimary;
  uniform vec3 uAccent;
  varying vec3 vWorldDir;
  #define PI 3.14159265359

  // Hexagonal distance for celestial barrier lattice
  float hexGrid(vec2 p) {
    vec2 s = vec2(1.0, 1.7320508);
    vec2 a = mod(p, s) - s * 0.5;
    vec2 b = mod(p - s * 0.5, s) - s * 0.5;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    float edgeDist = 0.5 - max(abs(gv.x), dot(abs(gv), normalize(s)));
    return smoothstep(0.055, 0.0, edgeDist);
  }

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec3 d = normalize(vWorldDir);

    // Portal tear front propagating from forward (-Z) across the sky sphere
    float forwardAngle = acos(clamp(-d.z, -1.0, 1.0)) / PI; // 0 in front .. 1 behind
    float portalMask = smoothstep(forwardAngle - 0.14, forwardAngle + 0.06, uMix * 1.18);
    float tearRim = smoothstep(0.11, 0.0, abs(forwardAngle - uMix * 1.12)) * step(0.02, uMix) * step(uMix, 0.96);

    // Spherical coordinates for sky dome
    float lon = atan(d.x, -d.z);
    float lat = asin(clamp(d.y, -1.0, 1.0));

    // Otherworldly astral aurora bands
    float n1 = noise(vec2(lon * 3.0 + uTime * 0.18, lat * 4.0 - uTime * 0.12));
    float n2 = noise(vec2(lon * 6.0 - uTime * 0.25, lat * 7.0 + n1 * 2.0));
    float aurora = smoothstep(0.3, 0.9, n1 * 0.6 + n2 * 0.55);

    // Sacred hexagonal barrier vault overhead
    vec2 hexUv = vec2(lon * 4.5, lat * 5.2) * 1.8;
    float hex = hexGrid(hexUv) * smoothstep(-0.15, 0.55, d.y);
    float pulseWave = 0.5 + 0.5 * sin(lat * 10.0 - uTime * 3.2 + lon * 2.0);

    // Blazing horizon rift where sky meets the Abyssal Sword Sea
    float horizon = exp(-abs(d.y + 0.06) * 9.5);

    // Surreal dimensional sky palette (distinctly otherworldly from normal dark space)
    vec3 voidBase = mix(vec3(0.05, 0.015, 0.11), uPrimary * 0.18, 0.45);
    vec3 skyCol = voidBase;
    skyCol += uPrimary * aurora * 0.34;
    skyCol += uAccent * (hex * (0.22 + 0.26 * pulseWave));
    skyCol += mix(uPrimary, uAccent, 0.55) * horizon * 0.55;
    // Blinding spatial crack edge as reality tears open or seals shut
    skyCol += mix(uAccent, vec3(1.0), 0.65) * tearRim * 2.2;

    gl_FragColor = vec4(skyCol * portalMask, portalMask * 0.95);
  }
`;

// ---------- 2. Infinite Sacred Lattice & Ripple Floor ----------
const floorVert = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vLocalPos;
  void main() {
    vUv = uv;
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const floorFrag = /* glsl */ `
  uniform float uTime;
  uniform float uMix;
  uniform vec3 uPrimary;
  uniform vec3 uAccent;
  varying vec2 vUv;
  varying vec3 vLocalPos;

  void main() {
    vec2 p = vLocalPos.xy;
    float dist = length(p);
    float radialFade = exp(-dist * 0.042) * smoothstep(68.0, 12.0, dist);
    if (radialFade < 0.004) discard;

    // Perspective sacred ley-line grid
    vec2 g = abs(fract(p * 0.28 - vec2(0.0, uTime * 0.35)) - 0.5);
    float line = smoothstep(0.035, 0.0, min(g.x, g.y));

    // Concentric expanding dimensional ripples
    float ripple = smoothstep(0.06, 0.0, abs(fract(dist * 0.14 - uTime * 0.55) - 0.5));
    // Giant 8-spoke compass lines on the floor
    float ang = atan(p.y, p.x);
    float spokes = pow(max(abs(cos(ang * 4.0)), 1e-4), 36.0);

    vec3 col = uPrimary * line * 0.65 + uAccent * (ripple * 0.75 + spokes * 0.45);
    float alpha = (line * 0.65 + ripple * 0.75 + spokes * 0.4) * radialFade * uMix;
    gl_FragColor = vec4(col * radialFade * uMix * 1.25, clamp(alpha, 0.0, 1.0));
  }
`;

// ---------- 3. Hyperspace Warp Tunnel Streaks ----------
const warpVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const warpFrag = /* glsl */ `
  uniform float uTime;
  uniform float uWarp;
  uniform vec3 uPrimary;
  uniform vec3 uAccent;
  varying vec2 vUv;

  float hash(float n) { return fract(sin(n) * 43758.5453123); }

  void main() {
    if (uWarp < 0.005) discard;
    float lane = floor(vUv.x * 72.0);
    float laneU = fract(vUv.x * 72.0);
    float h = hash(lane * 13.7 + 1.9);

    float speed = 2.2 + h * 3.8;
    float streakPos = fract(vUv.y * 1.6 + uTime * speed + h * 10.0);
    float streak = smoothstep(0.0, 0.35, streakPos) * smoothstep(0.85, 0.35, streakPos);
    float thin = smoothstep(0.45, 0.08, abs(laneU - 0.5));
    float endFade = sin(vUv.y * 3.14159265);

    vec3 col = mix(uPrimary, uAccent, step(0.55, h));
    col = mix(col, vec3(1.0), 0.35);
    float intensity = streak * thin * endFade * uWarp * 1.45;
    gl_FragColor = vec4(col * intensity, 1.0);
  }
`;

// ---------- 4. Celestial Gyroscopic Astrolabe Rings ----------
const ringVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ringFrag = /* glsl */ `
  uniform float uTime;
  uniform float uMix;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float band = 1.0 - abs(vUv.y - 0.5) * 2.0;
    float border = smoothstep(0.18, 0.0, abs(band - 0.82)) + smoothstep(0.15, 0.0, abs(band - 0.2));
    float seg = fract(vUv.x * 64.0 + uTime * 0.6);
    float id = floor(vUv.x * 64.0);
    float h = fract(sin(id * 71.3) * 43758.5453);
    float rune = step(0.22, seg) * step(seg, 0.78) * smoothstep(0.25, 0.45, band) * smoothstep(0.78, 0.62, band);
    if (h > 0.5) rune *= 1.0 - step(0.44, seg) * step(seg, 0.56);

    float m = border * 1.15 + rune * 0.95;
    vec3 col = mix(uColor, vec3(1.0, 0.96, 0.84), 0.45) * m * 1.2 * uMix;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const _cPrim = new THREE.Color();
const _cAcc = new THREE.Color();

/**
 * Full 3D Alternate Pocket-Dimension Environment ("万剑仙域" — Sword Domain Expansion).
 * Tears open around the user while holding the Domain gesture, and collapses 100% cleanly
 * back to normal starry night space the moment the user stops the sign!
 */
export function DomainDimension() {
  const groupRef = useRef<THREE.Group>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);
  const ring3Ref = useRef<THREE.Mesh>(null);

  const stateRef = useRef({
    mix: 0,
    warp: 0,
    wasDomain: false,
  });

  const domeUni = useMemo(
    () => ({
      uTime: { value: 0 },
      uMix: { value: 0 },
      uPrimary: { value: new THREE.Color('#22ff88') },
      uAccent: { value: new THREE.Color('#ffaa33') },
    }),
    []
  );

  const floorUni = useMemo(
    () => ({
      uTime: { value: 0 },
      uMix: { value: 0 },
      uPrimary: { value: new THREE.Color('#22ff88') },
      uAccent: { value: new THREE.Color('#ffaa33') },
    }),
    []
  );

  const warpUni = useMemo(
    () => ({
      uTime: { value: 0 },
      uWarp: { value: 0 },
      uPrimary: { value: new THREE.Color('#22ff88') },
      uAccent: { value: new THREE.Color('#ffaa33') },
    }),
    []
  );

  const ringUni = useMemo(
    () => ({
      uTime: { value: 0 },
      uMix: { value: 0 },
      uColor: { value: new THREE.Color('#ffd700') },
    }),
    []
  );

  useFrame((st, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const t = st.clock.elapsedTime;
    const { gesture, element } = useHandStore.getState();
    const s = stateRef.current;

    const inDomain = gesture === 'burst';
    if (inDomain !== s.wasDomain) {
      s.wasDomain = inDomain;
      // Spike hyperspace warp tunnel streaks on BOTH entry into and exit from the other dimension!
      s.warp = 1.0;
    }

    const targetMix = inDomain ? 1.0 : 0.0;
    const speed = inDomain ? 2.6 : 4.2; // Snappy collapse back to normal when stopping the sign
    s.mix += (targetMix - s.mix) * (1 - Math.exp(-dt * speed));
    if (!inDomain && s.mix < 0.003) s.mix = 0;

    // Sustain gentle peripheral warp shimmer inside Domain, decaying to 0 outside
    const baseWarp = inDomain ? 0.22 : 0.0;
    s.warp += (baseWarp - s.warp) * (1 - Math.exp(-dt * 2.8));

    const pal = ELEMENT_PALETTES[element];
    _cPrim.set(pal.primary);
    _cAcc.set(pal.accent);
    const ck = 1 - Math.exp(-dt * 5);

    domeUni.uPrimary.value.lerp(_cPrim, ck);
    domeUni.uAccent.value.lerp(_cAcc, ck);
    floorUni.uPrimary.value.lerp(_cPrim, ck);
    floorUni.uAccent.value.lerp(_cAcc, ck);
    warpUni.uPrimary.value.lerp(_cPrim, ck);
    warpUni.uAccent.value.lerp(_cAcc, ck);
    ringUni.uColor.value.lerp(_cAcc, ck);

    const animT = t;
    domeUni.uTime.value = animT;
    domeUni.uMix.value = s.mix;
    floorUni.uTime.value = animT;
    floorUni.uMix.value = s.mix;
    warpUni.uTime.value = t;
    warpUni.uWarp.value = s.warp;
    ringUni.uTime.value = animT;
    ringUni.uMix.value = s.mix;

    if (groupRef.current) {
      groupRef.current.visible = s.mix > 0.003 || s.warp > 0.006;
    }

    // Rotate the 3 colossal gyroscopic armillary rings around 3 axes
    const ringScale = 0.72 + s.mix * 0.28;
    if (ring1Ref.current) {
      ring1Ref.current.rotation.set(0.45, animT * 0.24, 0.22);
      ring1Ref.current.scale.setScalar(ringScale);
    }
    if (ring2Ref.current) {
      ring2Ref.current.rotation.set(1.15, -animT * 0.19, -0.68);
      ring2Ref.current.scale.setScalar(ringScale * 1.12);
    }
    if (ring3Ref.current) {
      ring3Ref.current.rotation.set(-0.32, animT * 0.15, 1.24);
      ring3Ref.current.scale.setScalar(ringScale * 1.24);
    }
  });

  return (
    <group ref={groupRef} visible={false}>
      {/* 1. 360° Enclosing Pocket-Dimension Reality Sky-Dome */}
      <mesh renderOrder={-1}>
        <sphereGeometry args={[82, 48, 32]} />
        <shaderMaterial
          vertexShader={domeVert}
          fragmentShader={domeFrag}
          uniforms={domeUni}
          transparent
          depthWrite={false}
          side={THREE.BackSide}
        />
      </mesh>

      {/* 2. Infinite Sacred Mirror-Grid & Mandala Floor */}
      <mesh position={[0, -7.2, -6]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={0}>
        <planeGeometry args={[140, 140]} />
        <shaderMaterial
          vertexShader={floorVert}
          fragmentShader={floorFrag}
          uniforms={floorUni}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* 3. Hyperspace Dimensional Warp Tunnel */}
      <mesh position={[0, 0, 2]} rotation={[Math.PI / 2, 0, 0]} renderOrder={3}>
        <cylinderGeometry args={[11.5, 9.5, 36, 48, 1, true]} />
        <shaderMaterial
          vertexShader={warpVert}
          fragmentShader={warpFrag}
          uniforms={warpUni}
          transparent
          depthWrite={false}
          side={THREE.BackSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* 4. Colossal 3-Axis Gyroscopic Celestial Astrolabe Rings */}
      <mesh ref={ring1Ref} position={[0, 0, -4]} renderOrder={1}>
        <cylinderGeometry args={[18, 18, 0.95, 64, 1, true]} />
        <shaderMaterial
          vertexShader={ringVert}
          fragmentShader={ringFrag}
          uniforms={ringUni}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      <mesh ref={ring2Ref} position={[0, 0, -4]} renderOrder={1}>
        <cylinderGeometry args={[18, 18, 0.85, 64, 1, true]} />
        <shaderMaterial
          vertexShader={ringVert}
          fragmentShader={ringFrag}
          uniforms={ringUni}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      <mesh ref={ring3Ref} position={[0, 0, -4]} renderOrder={1}>
        <cylinderGeometry args={[18, 18, 0.75, 64, 1, true]} />
        <shaderMaterial
          vertexShader={ringVert}
          fragmentShader={ringFrag}
          uniforms={ringUni}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}
