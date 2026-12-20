import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEMENT_PALETTES, useHandStore } from '../store/handStore';

const STARS = 1400;

const starVert = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aTint;
  uniform float uTime;
  varying float vA;
  varying vec3 vTint;
  varying float vBig;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.05 + aPhase) * 0.7;
    p.y += uTime * 0.09 * (0.4 + fract(aPhase));
    p.y = mod(p.y + 34.0, 68.0) - 34.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float twinkle = 0.3 + 0.7 * (0.5 + 0.5 * sin(uTime * (1.1 + fract(aPhase) * 2.2) + aPhase * 9.0));
    vA = twinkle * 0.36;
    vTint = aTint;
    vBig = step(1.65, aSize);
    gl_PointSize = aSize * (78.0 / max(-mv.z, 1.0));
  }
`;

const starFrag = /* glsl */ `
  varying float vA;
  varying vec3 vTint;
  varying float vBig;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float core = pow(max(1.0 - d * 2.0, 1e-4), 2.4);
    // Subtle 4-point celestial cross flare on brighter stars
    float spike = vBig * (
      exp(-abs(uv.x) * 28.0) * exp(-abs(uv.y) * 5.0) +
      exp(-abs(uv.y) * 28.0) * exp(-abs(uv.x) * 5.0)
    ) * 0.55;
    float a = (core + spike) * vA;
    gl_FragColor = vec4(vTint * a, 1.0);
  }
`;

const nebulaVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const nebulaFrag = /* glsl */ `
  uniform float uTime;
  uniform vec3 uElemColor;
  uniform vec3 uAccentColor;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.03 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);

    vec2 q = p * 1.45 + vec2(uTime * 0.012, -uTime * 0.008);
    float n1 = fbm(q);
    float n2 = fbm(q * 1.8 - vec2(n1 * 1.2, uTime * 0.015));
    float cloud = smoothstep(0.28, 0.88, n1 * 0.55 + n2 * 0.65);

    // Diagonal astral rift
    float rift = exp(-pow((p.y + p.x * 0.42 + (n2 - 0.5) * 0.55) * 2.1, 2.0));

    vec3 deepSpace = vec3(0.012, 0.024, 0.055);
    vec3 nebulaA = uElemColor * 0.095 * cloud;
    vec3 nebulaB = uAccentColor * 0.055 * rift * cloud;
    vec3 centerGlow = uElemColor * 0.045 * exp(-r * r * 1.6);

    vec3 col = deepSpace + nebulaA + nebulaB + centerGlow;
    col *= smoothstep(1.65, 0.25, r);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const _c1 = new THREE.Color();
const _c2 = new THREE.Color();

/** Deep cosmic nebula + multi-layered twinkling starfield with cross-flares. */
export function Starfield() {
  const geo = useMemo(() => {
    const p = new Float32Array(STARS * 3);
    const s = new Float32Array(STARS);
    const ph = new Float32Array(STARS);
    const tint = new Float32Array(STARS * 3);
    const palette = [
      new THREE.Color('#cfe4ff'),
      new THREE.Color('#93f5d8'),
      new THREE.Color('#ffe2a8'),
      new THREE.Color('#a5b4fc'),
    ];

    for (let i = 0; i < STARS; i++) {
      p[i * 3] = (Math.random() - 0.5) * 110;
      p[i * 3 + 1] = (Math.random() - 0.5) * 70;
      p[i * 3 + 2] = -14 - Math.random() * 44;
      s[i] = 0.55 + Math.pow(Math.random(), 3.2) * 2.2;
      ph[i] = Math.random() * Math.PI * 2;
      const c = palette[i % palette.length];
      tint[i * 3] = c.r;
      tint[i * 3 + 1] = c.g;
      tint[i * 3 + 2] = c.b;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(s, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    g.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
    return g;
  }, []);

  const starUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  const nebulaUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uElemColor: { value: new THREE.Color('#22ff88') },
      uAccentColor: { value: new THREE.Color('#ffaa33') },
    }),
    []
  );
  const starRef = useRef<THREE.Points>(null);

  useFrame((st, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const t = st.clock.elapsedTime;
    starUniforms.uTime.value = t;
    nebulaUniforms.uTime.value = t;

    const { element } = useHandStore.getState();
    const pal = ELEMENT_PALETTES[element];
    _c1.set(pal.primary);
    _c2.set(pal.accent);
    const k = 1 - Math.exp(-dt * 3.5);
    nebulaUniforms.uElemColor.value.lerp(_c1, k);
    nebulaUniforms.uAccentColor.value.lerp(_c2, k);
  });

  return (
    <group>
      {/* Distant cosmic nebula backdrop */}
      <mesh position={[0, 0, -52]} renderOrder={-2}>
        <planeGeometry args={[165, 105]} />
        <shaderMaterial
          vertexShader={nebulaVert}
          fragmentShader={nebulaFrag}
          uniforms={nebulaUniforms}
          depthWrite={false}
        />
      </mesh>

      {/* Twinkling starfield */}
      <points ref={starRef} geometry={geo} frustumCulled={false} renderOrder={-1}>
        <shaderMaterial
          vertexShader={starVert}
          fragmentShader={starFrag}
          uniforms={starUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
