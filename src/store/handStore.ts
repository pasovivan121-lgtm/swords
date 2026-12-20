import * as THREE from 'three';
import { create } from 'zustand';

export type Gesture =
  | 'lotus'
  | 'flight'
  | 'sphere'
  | 'ascension'
  | 'drill'
  | 'barrage'
  | 'vortex'
  | 'wall'
  | 'meteor'
  | 'burst';

export type ElementType = 'jade' | 'crimson' | 'azure' | 'void';

export const ELEMENT_ORDER: ElementType[] = ['jade', 'crimson', 'azure', 'void'];

export const ELEMENT_PALETTES: Record<
  ElementType,
  { name: string; zh: string; primary: string; secondary: string; accent: string; ring: [number, number, number] }
> = {
  jade: {
    name: 'Jade Green',
    zh: '青莲',
    primary: '#22ff88',
    secondary: '#4ade80',
    accent: '#ffaa33',
    ring: [1.0, 0.62, 0.18],
  },
  crimson: {
    name: 'Crimson Red',
    zh: '赤焰',
    primary: '#ff3b5c',
    secondary: '#ff7849',
    accent: '#ffd166',
    ring: [1.0, 0.28, 0.22],
  },
  azure: {
    name: 'Azure Frost',
    zh: '玄冰',
    primary: '#38bdf8',
    secondary: '#7dd3fc',
    accent: '#e0f2fe',
    ring: [0.28, 0.78, 1.0],
  },
  void: {
    name: 'Void Purple',
    zh: '紫霄',
    primary: '#c084fc',
    secondary: '#a855f7',
    accent: '#fde047',
    ring: [0.76, 0.42, 1.0],
  },
};

export const GESTURE_LABELS: Record<Gesture, { zh: string; en: string; color: string; icon: string; key: string }> = {
  lotus: { zh: '莲花剑阵', en: 'Lotus Shield', color: '#ffbb33', icon: '🖐️', key: '1' },
  flight: { zh: '御剑飞行', en: 'Sword Flight', color: '#22ff88', icon: '✌️', key: '2' },
  sphere: { zh: '护体剑球', en: 'Sword Sphere', color: '#4ade80', icon: '✊', key: '3' },
  ascension: { zh: '万剑归宗', en: 'Myriad Ascension', color: '#ffd700', icon: '🤟', key: '4' },
  drill: { zh: '剑指破空', en: 'Piercing Drill', color: '#38bdf8', icon: '☝️', key: '5' },
  barrage: { zh: '万剑齐发', en: 'Rapid Barrage', color: '#fb923c', icon: '👉', key: '6' },
  vortex: { zh: '三才剑阵', en: 'Triple Vortex', color: '#34d399', icon: '🤟', key: '7' },
  wall: { zh: '剑墙御敌', en: 'Great Sword Wall', color: '#a3e635', icon: '🖖', key: '8' },
  meteor: { zh: '天剑坠落', en: 'Meteor Rain', color: '#f43f5e', icon: '👎', key: '9' },
  burst: { zh: '剑域爆发', en: 'Domain Burst', color: '#fde047', icon: '🙏', key: '0' },
};

interface HandState {
  gesture: Gesture;
  element: ElementType;
  /** Mutated IN PLACE so useFrame never triggers React re-renders. */
  targetPos: THREE.Vector3;
  /** Normalized palm tilt (-1..1) for orienting walls/drills. */
  handTilt: { roll: number; pitch: number };
  /** Dynamic formation scale controlled by two-hand pull apart (default 1.0). */
  formationScale: number;
  /** Timestamp (performance.now()) of last Elemental Shift shockwave. */
  shockwaveAt: number;
  isTracking: boolean;
  cameraActive: boolean;

  setGesture: (g: Gesture) => void;
  cycleElement: () => void;
  setFormationScale: (s: number) => void;
  setTracking: (v: boolean) => void;
  setCameraActive: (v: boolean) => void;
}

export const useHandStore = create<HandState>((set, get) => ({
  gesture: 'lotus',
  element: 'jade',
  targetPos: new THREE.Vector3(0, 0, 0),
  handTilt: { roll: 0, pitch: 0 },
  formationScale: 1.0,
  shockwaveAt: -10000,
  isTracking: false,
  cameraActive: false,

  setGesture: (gesture) => {
    if (get().gesture !== gesture) set({ gesture });
  },
  cycleElement: () => {
    const cur = get().element;
    const next = ELEMENT_ORDER[(ELEMENT_ORDER.indexOf(cur) + 1) % ELEMENT_ORDER.length];
    set({ element: next, shockwaveAt: performance.now() });
  },
  setFormationScale: (formationScale) => {
    const clamped = Math.max(0.5, Math.min(2.1, formationScale));
    if (Math.abs(get().formationScale - clamped) > 0.01) {
      set({ formationScale: clamped });
    }
  },
  setTracking: (isTracking) => {
    if (get().isTracking !== isTracking) set({ isTracking });
  },
  setCameraActive: (cameraActive) => {
    if (get().cameraActive !== cameraActive) set({ cameraActive });
  },
}));
