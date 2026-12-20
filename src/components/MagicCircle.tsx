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
  uniform float uDir;
  varying vec2 vUv;
  #define PI 3.14159265359

  mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
  float ring(float r, float R, float w) { return smoothstep(w, 0.0, abs(r - R)); }

  float runes(vec2 p, float r, float r0, float r1, float n, float speed) {
    float a = atan(p.y, p.x) + uTime * speed * uDir;
    float seg = fract(a / (2.0 * PI) * n);
    float id = floor(a / (2.0 * PI) * n);
    float h = fract(sin(id * 91.7 + 13.1) * 43758.5453);
    float band = smoothstep(r0, r0 + 0.008, r) * smoothstep(r1, r1 - 0.008, r);
    float glyph = step(0.18, seg) * step(seg, 0.82);
    float notch = h > 0.45 ? 1.0 - step(0.42, seg) * step(seg, 0.58) : 1.0;
    float triLine = 1.0 - ring(r, mix(r0, r1, 0.33), 0.006) - ring(r, mix(r0, r1, 0.67), 0.006);
    float midline = h > 0.28 ? clamp(triLine, 0.25, 1.0) : (1.0 - ring(r, (r0 + r1) * 0.5, 0.01));
    return band * glyph * notch * midline;
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    vec2 pr = rot(uTime * 0.28 * uDir) * p;
    vec2 pr2 = rot(-uTime * 0.38 * uDir) * p;

    float m = 0.0;
    m += ring(r, 0.96, 0.018) * 1.65;
    m += ring(r, 0.91, 0.007) * 1.1;
    m += runes(pr, r, 0.78, 0.88, 36.0, 0.0) * 0.95;
    m += ring(r, 0.75, 0.012) * 1.25;
    m += runes(pr2, r, 0.60, 0.70, 24.0, 0.0) * 0.85;
    m += ring(r, 0.57, 0.010);

    // 12-petal sacred lotus filigree
    float aLotus = atan(pr2.y, pr2.x);
    float lotusCurve = 0.36 + 0.16 * abs(cos(aLotus * 6.0));
    m += ring(r, lotusCurve, 0.010) * 0.95;

    // Rotating dual octagram
    float a = atan(pr.y, pr.x);
    float oct = cos(PI / 8.0) / cos(mod(a, PI / 4.0) - PI / 8.0);
    m += ring(r, 0.52 * oct, 0.008) * 0.95;
    vec2 q = rot(PI / 8.0) * pr;
    float a2 = atan(q.y, q.x);
    float oct2 = cos(PI / 8.0) / cos(mod(a2, PI / 4.0) - PI / 8.0);
    m += ring(r, 0.52 * oct2, 0.008) * 0.95;

    m += ring(r, 0.30, 0.012) * 1.15;
    m += ring(r, 0.14, 0.009) * 1.0;
    m += pow(max(abs(cos(a * 6.0)), 1e-4), 38.0) * smoothstep(0.28, 0.4, r) * smoothstep(0.76, 0.6, r) * 0.7;

    // Swirling astral aura inside the ring
    float swirl = 0.5 + 0.5 * sin(a * 4.0 - r * 12.0 + uTime * 3.0 * uDir);
    float halo = exp(-pow((r - 0.85) * 5.0, 2.0)) * (0.28 + 0.14 * swirl);
    float core = exp(-r * r * 10.0) * 0.38;

    vec3 hot = mix(uColor, vec3(1.0, 0.96, 0.86), 0.78);
    vec3 col = mix(uColor, hot, clamp(m * 0.42, 0.0, 1.0)) * (m * 1.3 + halo + core);
    float pulse = 0.88 + 0.12 * sin(uTime * 2.8);
    gl_FragColor = vec4(col * pulse * uOpacity, 1.0);
  }
`;

const pillarVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const pillarFrag = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float topFade = pow(max(vUv.y, 1e-4), 1.4) * smoothstep(1.0, 0.82, vUv.y);
    float streaks = 0.65 + 0.35 * sin(vUv.x * 62.8318 + uTime * 2.5) * cos(vUv.x * 25.1327 - uTime * 1.8);
    vec3 col = mix(uColor, vec3(1.0, 0.95, 0.85), 0.35);
    gl_FragColor = vec4(col * topFade * streaks * uOpacity * 0.16, 1.0);
  }
`;

const _targetColor = new THREE.Color();

/**
 * Multi-layer 3D Celestial Formation Array:
 * - Overhead dual-ring golden/elemental halo + descending heavenly light pillar during 万剑归宗 / 天剑坠落
 * - Massive full-screen counter-rotating double arcane seal during 剑域爆发 (burst)
 * - Subtle translucent sacred array behind 莲花剑阵 (lotus) & 剑墙御敌 (wall)
 */
export function MagicCircle() {
  const meshRef = useRef<THREE.Mesh>(null);
  const subMeshRef = useRef<THREE.Mesh>(null);
  const pillarRef = useRef<THREE.Mesh>(null);
  const opacityRef = useRef(0);
  const pillarOpRef = useRef(0);
  const rotRef = useRef(-Math.PI / 2);

  const uniformsA = useMemo(
    () => ({
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(1.0, 0.62, 0.18) },
      uDir: { value: 1.0 },
    }),
    []
  );

  const uniformsB = useMemo(
    () => ({
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(1.0, 0.62, 0.18) },
      uDir: { value: -1.35 },
    }),
    []
  );

  const pillarUniforms = useMemo(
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
    const subMesh = subMeshRef.current;
    const pillar = pillarRef.current;
    if (!mesh || !subMesh || !pillar) return;

    const dt = Math.min(delta, 1 / 30);
    const { gesture, element, targetPos, handTilt, formationScale } = useHandStore.getState();
    const t = state.clock.elapsedTime;

    const isBurst = gesture === 'burst';
    const isOverhead = gesture === 'ascension' || gesture === 'meteor';
    const isPrison = gesture === 'prison';
    const isCross = gesture === 'crossslash';
    const isBlackhole = gesture === 'blackhole';
    const isBacking = gesture === 'lotus' || gesture === 'wall' || gesture === 'colossus';

    const targetOp =
      isBurst || isPrison || isCross
        ? 1.05
        : isOverhead
          ? 1.0
          : isBlackhole
            ? 0.85
            : isBacking
              ? 0.36
              : 0;
    opacityRef.current += (targetOp - opacityRef.current) * (1 - Math.exp(-dt * (targetOp > 0 ? 3.6 : 5.5)));

    const targetPillar = isOverhead || isPrison ? 1 : 0;
    pillarOpRef.current += (targetPillar - pillarOpRef.current) * (1 - Math.exp(-dt * 3.5));

    const [r, g, b] = ELEMENT_PALETTES[element].ring;
    _targetColor.setRGB(r, g, b);
    const ck = 1 - Math.exp(-dt * 5.0);
    uniformsA.uColor.value.lerp(_targetColor, ck);
    uniformsB.uColor.value.lerp(_targetColor, ck);
    pillarUniforms.uColor.value.lerp(_targetColor, ck);

    uniformsA.uTime.value = t;
    uniformsB.uTime.value = t;
    pillarUniforms.uTime.value = t;

    uniformsA.uOpacity.value = opacityRef.current;
    uniformsB.uOpacity.value = opacityRef.current * (isPrison || isCross ? 0.95 : 0.62);
    pillarUniforms.uOpacity.value = pillarOpRef.current;

    const vis = opacityRef.current > 0.005;
    mesh.visible = vis;
    subMesh.visible = vis;
    pillar.visible = pillarOpRef.current > 0.01;

    const follow = 1 - Math.exp(-dt * 6.5);
    mesh.rotation.y = 0;
    mesh.rotation.z = 0;
    subMesh.rotation.y = 0;
    subMesh.rotation.z = 0;

    if (isBurst) {
      rotRef.current += (0 - rotRef.current) * follow;
      mesh.position.x += (targetPos.x * 0.35 - mesh.position.x) * follow;
      mesh.position.y += (targetPos.y * 0.35 - mesh.position.y) * follow;
      mesh.position.z += (-3.0 - mesh.position.z) * follow;
      const s = (0.95 + opacityRef.current * 0.68) * formationScale;
      mesh.scale.setScalar(s);
      mesh.rotation.x = rotRef.current;

      subMesh.position.set(mesh.position.x, mesh.position.y, mesh.position.z - 1.4);
      subMesh.scale.setScalar(s * 0.66);
      subMesh.rotation.x = rotRef.current;
    } else if (isPrison) {
      // Top & bottom octagonal Bagua seals clamping the sword prison shut
      rotRef.current += (-Math.PI / 2 - rotRef.current) * follow;
      const hOff = 3.35 * formationScale;
      mesh.position.x += (targetPos.x - mesh.position.x) * follow;
      mesh.position.y += (targetPos.y + hOff - mesh.position.y) * follow;
      mesh.position.z += (targetPos.z - mesh.position.z) * follow;
      const s = 0.68 * formationScale;
      mesh.scale.setScalar(s);
      mesh.rotation.x = rotRef.current;

      subMesh.position.set(mesh.position.x, targetPos.y - hOff, mesh.position.z);
      subMesh.scale.setScalar(s);
      subMesh.rotation.x = rotRef.current;

      pillar.position.set(mesh.position.x, targetPos.y, mesh.position.z);
      pillar.scale.set(0.62 * formationScale, 0.58 * formationScale, 0.62 * formationScale);
    } else if (isCross) {
      // Dual X-intersecting perpendicular energy rings
      mesh.position.x += (targetPos.x - mesh.position.x) * follow;
      mesh.position.y += (targetPos.y - mesh.position.y) * follow;
      mesh.position.z += (targetPos.z - 0.5 - mesh.position.z) * follow;
      const s = 0.98 * formationScale;
      mesh.scale.setScalar(s);
      mesh.rotation.set(0.95, 0.72 + handTilt.roll * 0.4, 0.74);

      subMesh.position.copy(mesh.position);
      subMesh.scale.setScalar(s);
      subMesh.rotation.set(0.95, -0.72 + handTilt.roll * 0.4, -0.74);
    } else if (isBlackhole) {
      mesh.position.x += (targetPos.x - mesh.position.x) * follow;
      mesh.position.y += (targetPos.y - mesh.position.y) * follow;
      mesh.position.z += (targetPos.z - mesh.position.z) * follow;
      const s = 0.88 * formationScale;
      mesh.scale.setScalar(s);
      mesh.rotation.set(-Math.PI / 2 + 0.58 + handTilt.pitch * 0.45, 0, -0.24 - handTilt.roll * 0.5);

      subMesh.position.copy(mesh.position);
      subMesh.scale.setScalar(s * 0.32);
      subMesh.rotation.copy(mesh.rotation);
    } else if (isBacking) {
      rotRef.current += (0 - rotRef.current) * follow;
      mesh.position.x += (targetPos.x - mesh.position.x) * follow;
      mesh.position.y += (targetPos.y - mesh.position.y) * follow;
      mesh.position.z += (targetPos.z - 0.9 - mesh.position.z) * follow;
      const s = (gesture === 'colossus' ? 0.56 : 0.78) * formationScale;
      mesh.scale.setScalar(s);
      mesh.rotation.x = rotRef.current;

      subMesh.position.set(mesh.position.x, mesh.position.y, mesh.position.z - 0.7);
      subMesh.scale.setScalar(s * 0.6);
      subMesh.rotation.x = rotRef.current;
    } else {
      rotRef.current += (-Math.PI / 2 - rotRef.current) * follow;
      mesh.position.x += (targetPos.x * 0.6 - mesh.position.x) * follow;
      mesh.position.y += (baseY + targetPos.y * 0.12 - mesh.position.y) * follow;
      mesh.position.z += (targetPos.z * 0.5 - mesh.position.z) * follow;
      const s = (0.76 + Math.min(1, opacityRef.current) * 0.26) * formationScale;
      mesh.scale.setScalar(s);
      mesh.rotation.x = rotRef.current;

      subMesh.position.set(mesh.position.x, mesh.position.y + 0.65, mesh.position.z);
      subMesh.scale.setScalar(s * 0.65);
      subMesh.rotation.x = rotRef.current;

      pillar.position.set(mesh.position.x, mesh.position.y - 5.5, mesh.position.z);
      pillar.scale.set(formationScale, 1, formationScale);
    }
  });

  return (
    <group>
      {/* Primary Grand Celestial Halo */}
      <mesh ref={meshRef} position={[0, baseY, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={2}>
        <planeGeometry args={[12, 12]} />
        <shaderMaterial
          vertexShader={vertexShader}
          fragmentShader={fragmentShader}
          uniforms={uniformsA}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Secondary Counter-Rotating Inner/Upper Parallax Ring */}
      <mesh ref={subMeshRef} position={[0, baseY + 0.65, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={2}>
        <planeGeometry args={[12, 12]} />
        <shaderMaterial
          vertexShader={vertexShader}
          fragmentShader={fragmentShader}
          uniforms={uniformsB}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Descending Heavenly Light Pillar */}
      <mesh ref={pillarRef} position={[0, baseY - 5.5, 0]} visible={false} renderOrder={1}>
        <cylinderGeometry args={[4.6, 6.2, 11.5, 36, 1, true]} />
        <shaderMaterial
          vertexShader={pillarVert}
          fragmentShader={pillarFrag}
          uniforms={pillarUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}
