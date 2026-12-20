import { ELEMENT_PALETTES, GESTURE_LABELS, useHandStore } from '../store/handStore';

/** Centered bottom pill badge showing the active mode + element tint. */
export function ModeBadge() {
  const gesture = useHandStore((s) => s.gesture);
  const element = useHandStore((s) => s.element);
  const isTracking = useHandStore((s) => s.isTracking);
  const { zh, en } = GESTURE_LABELS[gesture];
  const pal = ELEMENT_PALETTES[element];

  return (
    <div className="badge-wrap" style={{ ['--accent' as string]: pal.primary }}>
      <div className="badge" title={`${en} (${pal.name}) — keys 1–0, E / mouse fallback`}>
        <span className={`badge-dot ${isTracking ? 'on' : ''}`} />
        <span key={gesture} className="badge-text">{zh}</span>
      </div>
      <div className="badge-bar" />
    </div>
  );
}
