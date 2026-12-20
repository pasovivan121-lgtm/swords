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
  | 'burst'
  | 'colossus'
  | 'twindragon'
  | 'blackhole'
  | 'wings'
  | 'prison'
  | 'crossslash';

export type ElementType = 'jade' | 'crimson' | 'azure' | 'void' | 'solar' | 'abyss';

export const ELEMENT_ORDER: ElementType[] = ['jade', 'crimson', 'azure', 'void', 'solar', 'abyss'];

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
    name: 'Crimson Flame',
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
    name: 'Void Lightning',
    zh: '紫霄',
    primary: '#c084fc',
    secondary: '#a855f7',
    accent: '#fde047',
    ring: [0.76, 0.42, 1.0],
  },
  solar: {
    name: 'Solar Gold',
    zh: '昊日',
    primary: '#ffd700',
    secondary: '#fef08a',
    accent: '#ff5e3a',
    ring: [1.0, 0.82, 0.24],
  },
  abyss: {
    name: 'Blood Eclipse',
    zh: '幽冥',
    primary: '#f43f5e',
    secondary: '#2dd4bf',
    accent: '#a855f7',
    ring: [0.95, 0.18, 0.42],
  },
};

export const GESTURE_LABELS: Record<
  Gesture,
  { zh: string; en: string; color: string; icon: string; key: string }
> = {
  lotus: { zh: '莲花剑阵', en: 'Lotus Shield', color: '#ffbb33', icon: '🖐️', key: '1' },
  flight: { zh: '御剑飞行', en: 'Sword Flight', color: '#22ff88', icon: '✌️', key: '2' },
  sphere: { zh: '护体剑球', en: 'Sword Sphere', color: '#4ade80', icon: '✊', key: '3' },
  ascension: { zh: '万剑归宗', en: 'Myriad Ascension', color: '#ffd700', icon: '🤟', key: '4' },
  drill: { zh: '剑指破空', en: 'Piercing Drill', color: '#38bdf8', icon: '☝️', key: '5' },
  barrage: { zh: '万剑齐发', en: 'Rapid Barrage', color: '#fb923c', icon: '👉', key: '6' },
  vortex: { zh: '三才剑阵', en: 'Triple Vortex', color: '#34d399', icon: '🕒', key: '7' },
  wall: { zh: '剑墙御敌', en: 'Great Sword Wall', color: '#a3e635', icon: '🖖', key: '8' },
  meteor: { zh: '天剑坠落', en: 'Meteor Rain', color: '#f43f5e', icon: '👎', key: '9' },
  burst: { zh: '万剑仙域', en: 'Dimensional Domain', color: '#fde047', icon: '🙏', key: '0' },
  colossus: { zh: '巨剑天罚', en: 'Heaven-Cleaver', color: '#ffd700', icon: '👍', key: 'Q' },
  twindragon: { zh: '阴阳双龙', en: 'Twin Dragons', color: '#2dd4bf', icon: '🤙', key: 'W' },
  blackhole: { zh: '虚空黑洞', en: 'Void Singularity', color: '#c084fc', icon: '🤏', key: 'R' },
  wings: { zh: '九天剑翼', en: 'Celestial Wings', color: '#38bdf8', icon: '🪽', key: 'T' },
  prison: { zh: '八卦囚笼', en: 'Trigram Prison', color: '#fbbf24', icon: '⛓️', key: 'Y' },
  crossslash: { zh: '十方俱灭', en: 'Cross Annihilation', color: '#fb7185', icon: '⚔️', key: 'U' },
};

interface HandState {
  gesture: Gesture;
  /** Last non-Domain gesture so releasing the Domain sign returns everything to normal. */
  prevNormalGesture: Gesture;
  /** How the Domain was opened ('hand' auto-exits when you stop the sign; 'key' exits on release/toggle). */
  domainSource: 'hand' | 'key' | null;
  element: ElementType;
  /** Mutated IN PLACE so useFrame never triggers React re-renders. */
  targetPos: THREE.Vector3;
  /** Normalized palm tilt (-1..1) for orienting walls/drills/colossus. */
  handTilt: { roll: number; pitch: number };
  /** Dynamic formation scale controlled by two-hand pull apart or +/- keys (default 1.0). */
  formationScale: number;
  /** Timestamp (performance.now()) of last shockwave pulse. */
  shockwaveAt: number;
  isTracking: boolean;
  cameraActive: boolean;

  setGesture: (g: Gesture) => void;
  enterDomain: (source: 'hand' | 'key') => void;
  exitDomain: () => void;
  cycleElement: () => void;
  setFormationScale: (s: number) => void;
  setTracking: (v: boolean) => void;
  setCameraActive: (v: boolean) => void;
}

export const useHandStore = create<HandState>((set, get) => ({
  gesture: 'lotus',
  prevNormalGesture: 'lotus',
  domainSource: null,
  element: 'jade',
  targetPos: new THREE.Vector3(0, 0, 0),
  handTilt: { roll: 0, pitch: 0 },
  formationScale: 1.0,
  shockwaveAt: -10000,
  isTracking: false,
  cameraActive: false,

  setGesture: (gesture) => {
    const cur = get();
    if (gesture === 'burst') {
      cur.enterDomain('key');
      return;
    }
    if (cur.gesture !== gesture || cur.domainSource !== null) {
      set({
        gesture,
        prevNormalGesture: gesture,
        domainSource: null,
        shockwaveAt: cur.gesture === 'burst' ? performance.now() : cur.shockwaveAt,
      });
    }
  },
  enterDomain: (source) => {
    const cur = get();
    if (cur.gesture !== 'burst') {
      set({
        prevNormalGesture: cur.gesture,
        gesture: 'burst',
        domainSource: source,
        shockwaveAt: performance.now(),
      });
    } else if (cur.domainSource !== source) {
      set({ domainSource: source });
    }
  },
  exitDomain: () => {
    const cur = get();
    if (cur.gesture === 'burst') {
      set({
        gesture: cur.prevNormalGesture || 'lotus',
        domainSource: null,
        shockwaveAt: performance.now(),
      });
    }
  },
  cycleElement: () => {
    const cur = get().element;
    const next = ELEMENT_ORDER[(ELEMENT_ORDER.indexOf(cur) + 1) % ELEMENT_ORDER.length];
    set({ element: next, shockwaveAt: performance.now() });
  },
  setFormationScale: (formationScale) => {
    const clamped = Math.max(0.5, Math.min(2.2, formationScale));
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
