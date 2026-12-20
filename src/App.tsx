import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame } from '@react-three/fiber';
import { EffectComposer, Bloom, ChromaticAberration, Vignette } from '@react-three/postprocessing';
import { SwordSwarm } from './components/SwordSwarm';
import { MagicCircle } from './components/MagicCircle';
import { Starfield } from './components/Starfield';
import { SpiritEffects } from './components/SpiritEffects';
import { DomainDimension } from './components/DomainDimension';
import { HandTracker } from './components/HandTracker';
import { ModeBadge } from './components/ModeBadge';
import { GestureGuide } from './components/GestureGuide';
import { useHandStore, type Gesture } from './store/handStore';
import { CAMERA_FOV, CAMERA_Z, screenToWorld } from './config';

const KEY_MAP: Record<string, Gesture> = {
  '1': 'lotus',
  '2': 'flight',
  '3': 'sphere',
  '4': 'ascension',
  '5': 'drill',
  '6': 'barrage',
  '7': 'vortex',
  '8': 'wall',
  '9': 'meteor',
  q: 'colossus',
  w: 'twindragon',
  r: 'blackhole',
  t: 'wings',
  y: 'prison',
  u: 'crossslash',
};

/**
 * Keyboard (1–9, 0 Domain hold/toggle, Q/W/R/T/Y/U, E, F/Space, +/-) + mouse fallback.
 * Key '0': hold to enter the Pocket Dimension and release to return to normal (or quick-tap to toggle).
 */
function useFallbackControls() {
  useEffect(() => {
    const world = { x: 0, y: 0 };
    let zeroDownAt = 0;
    let zeroWasActiveBeforePress = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const key = e.key.toLowerCase();
      if (key === '0') {
        const s = useHandStore.getState();
        zeroDownAt = performance.now();
        zeroWasActiveBeforePress = s.gesture === 'burst';
        if (!zeroWasActiveBeforePress) {
          s.enterDomain('key');
        }
        return;
      }
      if (key === 'e') {
        useHandStore.getState().cycleElement();
        return;
      }
      if (e.key === '=' || e.key === '+' || e.key === ']') {
        const cur = useHandStore.getState().formationScale;
        useHandStore.getState().setFormationScale(cur + 0.15);
        return;
      }
      if (e.key === '-' || e.key === '_' || e.key === '[') {
        const cur = useHandStore.getState().formationScale;
        useHandStore.getState().setFormationScale(cur - 0.15);
        return;
      }
      const g = KEY_MAP[key];
      if (g) useHandStore.getState().setGesture(g);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === '0') {
        const s = useHandStore.getState();
        const heldMs = performance.now() - zeroDownAt;
        // Release-to-return-to-normal if held >= 260ms, or toggle off if tapped while already inside Domain
        if (s.gesture === 'burst' && (heldMs >= 260 || zeroWasActiveBeforePress)) {
          s.exitDomain();
        }
        zeroDownAt = 0;
      }
    };

    const onMove = (e: PointerEvent) => {
      const s = useHandStore.getState();
      if (s.isTracking) return;
      const nx = e.clientX / window.innerWidth;
      const ny = e.clientY / window.innerHeight;
      screenToWorld(nx, ny, world);
      s.targetPos.set(world.x, world.y, 0);
      s.handTilt.roll = (nx - 0.5) * 0.9;
      s.handTilt.pitch = -(ny - 0.5) * 0.7;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointermove', onMove);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointermove', onMove);
    };
  }, []);
}

/**
 * Hyperspace Camera FOV warp, 3D parallax, impact shake, bullet-time orbit,
 * and dynamic radial ChromaticAberration pulse on dimensional rift transitions.
 */
function CameraRig({ chromaOffset }: { chromaOffset: THREE.Vector2 }) {
  const ref = useRef({
    shake: 0,
    chroma: 0,
    fov: CAMERA_FOV,
    orbitAngle: 0,
    lastGesture: 'lotus' as Gesture,
    lastShock: -10000,
    burstEntered: 0,
    burstShook: false,
  });

  useFrame((state, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const t = state.clock.elapsedTime;
    const { gesture, targetPos, shockwaveAt } = useHandStore.getState();
    const r = ref.current;

    if (gesture !== r.lastGesture) {
      const leavingDomain = r.lastGesture === 'burst';
      r.lastGesture = gesture;
      r.shake = Math.max(r.shake, gesture === 'burst' || leavingDomain || gesture === 'crossslash' ? 0.22 : 0.12);
      r.chroma = Math.max(r.chroma, gesture === 'burst' || leavingDomain ? 0.0085 : 0.003);
      if (gesture === 'burst') {
        r.burstEntered = t;
        r.burstShook = false;
      }
    }
    if (gesture === 'burst' && !r.burstShook && t - r.burstEntered >= 0.45) {
      r.burstShook = true;
      r.shake = 0.42;
      r.chroma = 0.011;
    }
    if (shockwaveAt !== r.lastShock) {
      r.lastShock = shockwaveAt;
      if (shockwaveAt > 0) {
        r.shake = Math.max(r.shake, 0.24);
        r.chroma = Math.max(r.chroma, 0.0055);
      }
    }

    r.shake *= Math.exp(-dt * 6.5);
    const baseChroma = gesture === 'burst' && r.burstShook ? 0.0022 : 0.0;
    r.chroma += (baseChroma - r.chroma) * (1 - Math.exp(-dt * 5.0));
    chromaOffset.set(r.chroma, r.chroma * 0.85);

    // Hyperspace FOV pinch -> wide dimensional expansion -> smooth return to normal 50°
    const targetFov =
      gesture === 'burst'
        ? r.burstShook
          ? 65
          : 43.5
        : CAMERA_FOV;
    r.fov += (targetFov - r.fov) * (1 - Math.exp(-dt * (gesture === 'burst' ? 5.5 : 4.5)));
    const cam = state.camera as THREE.PerspectiveCamera;
    if (cam.isPerspectiveCamera && Math.abs(cam.fov - r.fov) > 0.015) {
      cam.fov = r.fov;
      cam.updateProjectionMatrix();
    }

    const sx = (Math.sin(t * 47.0) + Math.cos(t * 31.0)) * 0.5 * r.shake;
    const sy = (Math.cos(t * 43.0) - Math.sin(t * 29.0)) * 0.5 * r.shake;

    if (gesture === 'burst' && r.burstShook) {
      // Gentle otherworldly floating camera drift inside the Pocket Dimension
      r.orbitAngle += (Math.sin(t * 0.35) * 0.14 - r.orbitAngle) * (1 - Math.exp(-dt * 2.0));
    } else {
      r.orbitAngle *= Math.exp(-dt * 3.5);
    }

    const k = 1 - Math.exp(-dt * 3.8);
    const dist = CAMERA_Z + (gesture === 'burst' && r.burstShook ? 1.1 : 0);
    const wantX = Math.sin(r.orbitAngle) * dist + targetPos.x * 0.06 + sx;
    const wantY = targetPos.y * 0.06 + sy;
    const wantZ = Math.cos(r.orbitAngle) * dist;

    state.camera.position.x += (wantX - state.camera.position.x) * k;
    state.camera.position.y += (wantY - state.camera.position.y) * k;
    state.camera.position.z += (wantZ - state.camera.position.z) * k;
    state.camera.lookAt(targetPos.x * 0.06, targetPos.y * 0.06, 0);
  });

  return null;
}

export default function App() {
  useFallbackControls();
  const chromaOffset = useMemo(() => new THREE.Vector2(0, 0), []);

  return (
    <main className="app">
      <Canvas
        className="scene"
        dpr={[1, 2]}
        camera={{ position: [0, 0, CAMERA_Z], fov: CAMERA_FOV, near: 0.1, far: 220 }}
        gl={{ antialias: false, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#02050d']} />
        <CameraRig chromaOffset={chromaOffset} />
        <Starfield />
        <DomainDimension />
        <MagicCircle />
        <SpiritEffects />
        <SwordSwarm />
        <EffectComposer multisampling={4}>
          <Bloom mipmapBlur luminanceThreshold={0.16} intensity={1.58} radius={0.78} />
          <ChromaticAberration
            offset={chromaOffset}
            radialModulation={true}
            modulationOffset={0.35}
          />
          <Vignette eskil={false} offset={0.22} darkness={0.62} />
        </EffectComposer>
      </Canvas>
      <GestureGuide />
      <HandTracker />
      <ModeBadge />
    </main>
  );
}
