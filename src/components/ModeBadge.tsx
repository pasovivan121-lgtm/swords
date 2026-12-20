import { GESTURE_LABELS, useHandStore } from '../store/handStore';

/** The only UI: a tiny centered pill at the bottom with the active mode + a glowing bar. */
export function ModeBadge() {
  const gesture = useHandStore((s) => s.gesture);
  const isTracking = useHandStore((s) => s.isTracking);
  const { zh, en, color } = GESTURE_LABELS[gesture];

  return (
    <div className="badge-wrap" style={{ ['--accent' as string]: color }}>
      <div className="badge" title={`${en} — keys 1–4 / mouse fallback`}>
        <span className={`badge-dot ${isTracking ? 'on' : ''}`} />
        <span key={gesture} className="badge-text">{zh}</span>
      </div>
      <div className="badge-bar" />
    </div>
  );
}
