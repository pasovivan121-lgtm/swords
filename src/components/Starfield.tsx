import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const STARS = 650;

const vert = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  varying float vA;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.05 + aPhase) * 0.6;
    p.y += uTime * 0.08 * (0.5 + fract(aPhase));
    p.y = mod(p.y + 30.0, 60.0) - 30.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    vA = (0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 1.3 + aPhase * 7.0))) * 0.18;
    gl_PointSize = aSize * (60.0 / -mv.z);
  }
`;

const frag = /* glsl */ `
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float a = pow(max(1.0 - d * 2.0, 1e-4), 2.0) * vA;
    gl_FragColor = vec4(vec3(0.75, 0.85, 1.0) * a, 1.0);
  }
`;

/** Sparse, dim, slowly drifting background stars. */
export function Starfield() {
  const mat = useRef<THREE.ShaderMaterial>(null);
  const geo = useMemo(() => {
    const p = new Float32Array(STARS * 3);
    const s = new Float32Array(STARS);
    const ph = new Float32Array(STARS);
    for (let i = 0; i < STARS; i++) {
      p[i * 3] = (Math.random() - 0.5) * 90;
      p[i * 3 + 1] = (Math.random() - 0.5) * 60;
      p[i * 3 + 2] = -15 - Math.random() * 35;
      s[i] = 0.6 + Math.pow(Math.random(), 3) * 1.6;
      ph[i] = Math.random() * Math.PI * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(s, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    return g;
  }, []);
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);

  useFrame((st) => {
    uniforms.uTime.value = st.clock.elapsedTime;
  });

  return (
    <points geometry={geo} frustumCulled={false}>
      <shaderMaterial
        ref={mat}
        vertexShader={vert}
        fragmentShader={frag}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}
