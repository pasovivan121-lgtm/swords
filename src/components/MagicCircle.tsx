import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ELEMENT_PALETTES, useHandStore } from '../store/handStore';
import { halfHeightAt } from '../config';

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  #define PI 3.14159265359

  mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
  float ring(float r, float R, float w) { return smoothstep(w, 0.0, abs(r - R)); }

  float runes(vec2 p, float r, float r0, float r1, float n, float speed) {
    float a = atan(p.y, p.x) + uTime * speed;
    float seg = fract(a / (2.0 * PI) * n);
    float id = floor(a / (2.0 * PI) * n);
    float h = fract(sin(id * 91.7 + 13.1) * 43758.5453);
    float band = smoothstep(r0, r0 + 0.008, r) * smoothstep(r1, r1 - 0.008, r);
    float glyph = step(0.2, seg) * step(seg, 0.8);
    float notch = h > 0.5 ? 1.0 - step(0.42, seg) * step(seg, 0.58) : 1.0;
    float midline = h > 0.3 ? 1.0 : (1.0 - ring(r, (r0 + r1) * 0.5, 0.01));
    return band * glyph * notch * midline;
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    vec2 pr = rot(uTime * 0.25) * p;
    vec2 pr2 = rot(-uTime * 0.35) * p;

    float m = 0.0;
    m += ring(r, 0.95, 0.018) * 1.6;
    m += ring(r, 0.90, 0.008);
    m += runes(pr, r, 0.78, 0.87, 36.0, 0.0) * 0.9;
    m += ring(r, 0.75, 0.012) * 1.2;
    m += runes(pr2, r, 0.60, 0.70, 24.0, 0.0) * 0.8;
    m += ring(r, 0.57, 0.010);
    float a = atan(pr.y, pr.x);
    float oct = cos(PI / 8.0) / cos(mod(a, PI / 4.0) - PI / 8.0);
    m += ring(r, 0.52 * oct, 0.008) * 0.9;
    vec2 q = rot(PI / 8.0) * pr;
    float a2 = atan(q.y, q.x);
    float oct2 = cos(PI / 8.0) / cos(mod(a2, PI / 4.0) - PI / 8.0);
    m += ring(r, 0.52 * oct2, 0.008) * 0.9;
    m += ring(r, 0.30, 0.012) * 1.1;
    m += pow(max(abs(cos(a * 6.0)), 1e-4), 40.0) * smoothstep(0.3, 0.4, r) * smoothstep(0.75, 0.6, r) * 0.6;

    float halo = exp(-pow((r - 0.85) * 5.0, 2.0)) * 0.35;
    float core = exp(-r * r * 9.0) * 0.35;

    vec3 hot = mix(uColor, vec3(1.0, 0.95, 0.82), 0.75);
    vec3 col = mix(uColor, hot, clamp(m * 0.35, 0.0, 1.0)) * (m * 1.25 + halo + core);
    float pulse = 0.88 + 0.12 * sin(uTime * 2.6);
    gl_FragColor = vec4(col * pulse * uOpacity, 1.0);
  }
`;

const _targetColor = new THREE.Color();

/**
 * Horizontal golden/elemental halo hovering near the top during 万剑归宗,
 * or expanding full-screen in front of the camera during 剑域爆发 (burst).
 */
export function MagicCircle() {
  const meshRef = useRef<THREE.Mesh>(null);
  const opacityRef = useRef(0);
  const rotRef = useRef(-Math.PI / 2);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(1.0, 0.62, 0.18) },
    }),
    []
  );
  const baseY = halfHeightAt(0) * 0.7;

  useFrame((state, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(delta, 1 / 30);
    const { gesture, element, targetPos, formationScale } = useHandStore.getState();

    const isBurst = gesture === 'burst';
    const isActive = gesture === 'ascension' || isBurst;
    const target = isActive ? 1 : 0;
    opacityRef.current += (target - opacityRef.current) * (1 - Math.exp(-dt * (target ? 3.0 : 5.5)));
    uniforms.uTime.value = state.clock.elapsedTime;
    uniforms.uOpacity.value = opacityRef.current;

    const [r, g, b] = ELEMENT_PALETTES[element].ring;
    _targetColor.setRGB(r, g, b);
    uniforms.uColor.value.lerp(_targetColor, 1 - Math.exp(-dt * 5.0));

    mesh.visible = opacityRef.current > 0.005;
    const follow = 1 - Math.exp(-dt * 6.5);

    if (isBurst) {
      // Face camera as a massive full-screen rotating magic circle during Domain Burst
      rotRef.current += (0 - rotRef.current) * follow;
      mesh.position.x += (targetPos.x * 0.35 - mesh.position.x) * follow;
      mesh.position.y += (targetPos.y * 0.35 - mesh.position.y) * follow;
      mesh.position.z += (-3.0 - mesh.position.z) * follow;
      const s = (0.95 + opacityRef.current * 0.65) * formationScale;
      mesh.scale.setScalar(s);
    } else {
      rotRef.current += (-Math.PI / 2 - rotRef.current) * follow;
      mesh.position.x += (targetPos.x * 0.6 - mesh.position.x) * follow;
      mesh.position.y += (baseY + targetPos.y * 0.12 - mesh.position.y) * follow;
      mesh.position.z += (targetPos.z * 0.5 - mesh.position.z) * follow;
      const s = (0.75 + opacityRef.current * 0.25) * formationScale;
      mesh.scale.setScalar(s);
    }
    mesh.rotation.x = rotRef.current;
  });

  return (
    <mesh ref={meshRef} position={[0, baseY, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={2}>
      <planeGeometry args={[12, 12]} />
      <shaderMaterial
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}
