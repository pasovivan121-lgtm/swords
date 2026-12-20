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
  { icon: '🙏', zh: '剑域爆发', en: 'Domain Burst', sign: '2-Hand Prayer / Clap', keyHint: '0', gesture: 'burst' },
  { icon: '👌', zh: '元素切换', en: 'Elemental Shift', sign: 'OK Sign (1.5s CD)', keyHint: 'E', action: 'element' },
  { icon: '👐', zh: '剑域展开', en: 'Scale Control', sign: '2 Open Palms Apart' },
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
        <span>Gestures ({open ? '×' : '?'})</span>
      </button>

      {open && (
        <div className="guide-panel" style={{ ['--accent' as string]: pal.primary }}>
          <div className="guide-head">
            <span>Hand Signs &amp; Techniques</span>
            <span className="guide-el" style={{ color: pal.primary }}>
              {pal.zh} · {pal.name}
            </span>
          </div>
          <div className="guide-list">
            {GUIDE_ITEMS.map((item) => {
              const isActive = item.gesture && item.gesture === activeGesture;
              const clickable = Boolean(item.gesture || item.action);
              return (
                <button
                  key={item.zh}
                  type="button"
                  disabled={!clickable}
                  className={`guide-row ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    if (item.gesture) setGesture(item.gesture);
                    else if (item.action === 'element') cycleElement();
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
