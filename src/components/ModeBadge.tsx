import { ELEMENT_PALETTES, GESTURE_LABELS, useHandStore } from '../store/handStore';

/** Centered bottom pill badge + subtle fullscreen portal border glow while inside the Pocket Dimension. */
export function ModeBadge() {
  const gesture = useHandStore((s) => s.gesture);
  const element = useHandStore((s) => s.element);
  const isTracking = useHandStore((s) => s.isTracking);
  const { zh, en } = GESTURE_LABELS[gesture];
  const pal = ELEMENT_PALETTES[element];
  const inDomain = gesture === 'burst';

  return (
    <>
      <div
        className={`portal-frame ${inDomain ? 'active' : ''}`}
        style={{ ['--accent' as string]: pal.primary, ['--gold' as string]: pal.accent }}
      />
      <div className={`badge-wrap ${inDomain ? 'domain' : ''}`} style={{ ['--accent' as string]: pal.primary }}>
        <div className="badge" title={`${en} (${pal.name}) — keys 1–0, Q/W/R/T/Y/U, E`}>
          <span className={`badge-dot ${isTracking ? 'on' : ''}`} />
          <span key={gesture} className="badge-text">
            {zh}
          </span>
        </div>
        <div className="badge-bar" />
      </div>
    </>
  );
}
