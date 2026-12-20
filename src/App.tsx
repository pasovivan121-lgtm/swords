import { useEffect } from 'react';
import { Canvas } from '@react-three/fiber';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import { SwordSwarm } from './components/SwordSwarm';
import { MagicCircle } from './components/MagicCircle';
import { Starfield } from './components/Starfield';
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
  '0': 'burst',
};

/** Keyboard (1–0, E) + mouse fallback; mouse only drives targetPos while no hand is tracked. */
function useFallbackControls() {
  useEffect(() => {
    const world = { x: 0, y: 0 };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'e' || e.key === 'E') {
        useHandStore.getState().cycleElement();
        return;
      }
      const g = KEY_MAP[e.key];
      if (g) useHandStore.getState().setGesture(g);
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
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointermove', onMove);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointermove', onMove);
    };
  }, []);
}

export default function App() {
  useFallbackControls();

  return (
    <main className="app">
      <Canvas
        className="scene"
        dpr={[1, 2]}
        camera={{ position: [0, 0, CAMERA_Z], fov: CAMERA_FOV, near: 0.1, far: 200 }}
        gl={{ antialias: false, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#03060e']} />
        <Starfield />
        <MagicCircle />
        <SwordSwarm />
        <EffectComposer multisampling={4}>
          <Bloom mipmapBlur luminanceThreshold={0.2} intensity={1.4} />
        </EffectComposer>
      </Canvas>
      <GestureGuide />
      <HandTracker />
      <ModeBadge />
    </main>
  );
}
