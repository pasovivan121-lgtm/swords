import { useState } from 'react';
import { ELEMENT_PALETTES, GESTURE_LABELS, useHandStore, type Gesture } from '../store/handStore';

const GUIDE_ITEMS: Array<{
  icon: string;
  zh: string;
  en: string;
  sign: string;
  keyHint?: string;
  gesture?: Gesture;
  action?: 'element';
}> = [
  { icon: '🖐️', zh: '莲花剑阵', en: 'Lotus Shield', sign: 'Open Palm (5 fingers)', keyHint: '1', gesture: 'lotus' },
  { icon: '✌️', zh: '御剑飞行', en: 'Sword Flight', sign: 'Index + Middle', keyHint: '2', gesture: 'flight' },
  { icon: '✊', zh: '护体剑球', en: 'Sword Sphere', sign: 'Closed Fist', keyHint: '3', gesture: 'sphere' },
  { icon: '🤟', zh: '万剑归宗', en: 'Myriad Ascension', sign: 'Rock / ILY Sign', keyHint: '4', gesture: 'ascension' },
  { icon: '☝️', zh: '剑指破空', en: 'Piercing Drill', sign: 'Index Finger Only', keyHint: '5', gesture: 'drill' },
  { icon: '👉', zh: '万剑齐发', en: 'Rapid Barrage', sign: 'Finger Gun (Thumb+Index)', keyHint: '6', gesture: 'barrage' },
  { icon: '🕒', zh: '三才剑阵', en: 'Triple Vortex', sign: '3 Fingers (Index–Ring)', keyHint: '7', gesture: 'vortex' },
  { icon: '🖖', zh: '剑墙御敌', en: 'Great Sword Wall', sign: '4 Fingers (Thumb tucked)', keyHint: '8', gesture: 'wall' },
  { icon: '👎', zh: '天剑坠落', en: 'Meteor Rain', sign: 'Thumbs Down', keyHint: '9', gesture: 'meteor' },
  { icon: '🙏', zh: '万剑仙域', en: 'Dimensional Domain', sign: 'Hold 2-Hand Prayer (stop → normal)', keyHint: '0', gesture: 'burst' },
  { icon: '👍', zh: '巨剑天罚', en: 'Heaven-Cleaver', sign: 'Thumbs Up', keyHint: 'Q', gesture: 'colossus' },
  { icon: '🤙', zh: '阴阳双龙', en: 'Twin Dragons', sign: 'Shaka (Thumb + Pinky)', keyHint: 'W', gesture: 'twindragon' },
  { icon: '🤏', zh: '虚空黑洞', en: 'Void Singularity', sign: 'Pinch (Thumb+Index, 3 curled)', keyHint: 'R', gesture: 'blackhole' },
  { icon: '🪽', zh: '九天剑翼', en: 'Celestial Wings', sign: 'Pinky Finger Only', keyHint: 'T', gesture: 'wings' },
  { icon: '⛓️', zh: '八卦囚笼', en: 'Trigram Prison', sign: '2-Hand Dual Fists', keyHint: 'Y', gesture: 'prison' },
  { icon: '⚔️', zh: '十方俱灭', en: 'Cross Annihilation', sign: '2-Hand Sword Signs (✌️+✌️)', keyHint: 'U', gesture: 'crossslash' },
  { icon: '👌', zh: '元素切换', en: '6-Element Shift', sign: 'OK Sign (3 fingers up)', keyHint: 'E', action: 'element' },
  { icon: '👐', zh: '剑域展开', en: 'Scale Control', sign: '2 Open Palms Apart', keyHint: '±' },
];

export function GestureGuide() {
  const [open, setOpen] = useState(false);
  const activeGesture = useHandStore((s) => s.gesture);
  const element = useHandStore((s) => s.element);
  const setGesture = useHandStore((s) => s.setGesture);
  const cycleElement = useHandStore((s) => s.cycleElement);
  const pal = ELEMENT_PALETTES[element];

  return (
    <div className="guide-dock">
      <button
        type="button"
        className={`guide-btn ${open ? 'open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        style={{ ['--accent' as string]: pal.primary }}
      >
        <span>Powers &amp; Gestures ({open ? '×' : '18'})</span>
      </button>

      {open && (
        <div className="guide-panel" style={{ ['--accent' as string]: pal.primary }}>
          <div className="guide-head">
            <span>18 Immortal Techniques</span>
            <span className="guide-el" style={{ color: pal.primary }}>
              {pal.zh} · {pal.name}
            </span>
          </div>
          <div className="guide-list">
            {GUIDE_ITEMS.map((item) => {
              const isActive = Boolean(item.gesture && item.gesture === activeGesture);
              const clickable = Boolean(item.gesture || item.action);
              return (
                <button
                  key={item.zh}
                  type="button"
                  disabled={!clickable}
                  className={`guide-row ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    if (item.gesture === 'burst') {
                      if (activeGesture === 'burst') useHandStore.getState().exitDomain();
                      else useHandStore.getState().enterDomain('key');
                    } else if (item.gesture) {
                      setGesture(item.gesture);
                    } else if (item.action === 'element') {
                      cycleElement();
                    }
                  }}
                >
                  <span className="guide-icon">{item.icon}</span>
                  <span className="guide-names">
                    <span className="guide-zh">{item.zh}</span>
                    <span className="guide-en">{item.en}</span>
                  </span>
                  <span className="guide-sign">{item.sign}</span>
                  {item.keyHint && <kbd className="guide-key">{item.keyHint}</kbd>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
export { GESTURE_LABELS };
