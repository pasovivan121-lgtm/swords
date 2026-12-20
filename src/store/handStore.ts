import * as THREE from 'three';
import { create } from 'zustand';

export type Gesture = 'lotus' | 'flight' | 'sphere' | 'ascension';

export const GESTURE_LABELS: Record<Gesture, { zh: string; en: string; color: string }> = {
  lotus: { zh: '莲花剑阵', en: 'Lotus Shield', color: '#ffbb33' },
  flight: { zh: '御剑飞行', en: 'Sword Flight', color: '#22ff88' },
  sphere: { zh: '护体剑球', en: 'Sword Sphere', color: '#4ade80' },
  ascension: { zh: '万剑归宗', en: 'Myriad Swords Ascension', color: '#ffd700' },
};

interface HandState {
  /** Active formation. */
  gesture: Gesture;
  /**
   * Smoothed 3D hand target in world space. Mutated IN PLACE (never replaced)
   * so useFrame readers see live values without triggering React re-renders.
   */
  targetPos: THREE.Vector3;
  /** True while a hand is currently detected by the webcam tracker. */
  isTracking: boolean;
  /** True once the webcam + HandLandmarker are running. */
  cameraActive: boolean;

  setGesture: (g: Gesture) => void;
  setTracking: (v: boolean) => void;
  setCameraActive: (v: boolean) => void;
}

export const useHandStore = create<HandState>((set, get) => ({
  gesture: 'lotus',
  targetPos: new THREE.Vector3(0, 0, 0),
  isTracking: false,
  cameraActive: false,

  setGesture: (gesture) => {
    if (get().gesture !== gesture) set({ gesture });
  },
  setTracking: (isTracking) => {
    if (get().isTracking !== isTracking) set({ isTracking });
  },
  setCameraActive: (cameraActive) => {
    if (get().cameraActive !== cameraActive) set({ cameraActive });
  },
}));
