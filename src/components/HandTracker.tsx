import { useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import { ELEMENT_PALETTES, GESTURE_LABELS, useHandStore, type Gesture } from '../store/handStore';
import { readHand, readTwoHands } from '../utils/gestureClassifier';
import { OneEuroFilter } from '../utils/oneEuroFilter';
import { screenToWorld } from '../config';

const WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.17/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const DETECT_INTERVAL_MS = 33; // ~30 FPS cap so MediaPipe doesn't fight Three.js + Bloom
const GESTURE_DEBOUNCE_MS = 120;
const DOMAIN_RELEASE_GRACE_MS = 280; // Auto-collapse Domain back to normal ~0.28s after stopping the Prayer sign
const ELEMENT_COOLDOWN_MS = 1500;
const GRACE_PERIOD_MS = 2500; // Long coasting lock so fast arm swings never drop
const EDGE_GAIN = 1.35;

type DelegateMode = 'GPU' | 'CPU';
type LockStatus = 'LOCKED' | 'COASTING' | 'LOST';

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

function drawHandOverlay(
  ctx: CanvasRenderingContext2D,
  hands: NormalizedLandmark[][],
  w: number,
  h: number
) {
  ctx.clearRect(0, 0, w, h);
  if (hands.length === 0) return;

  ctx.save();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);

  ctx.strokeStyle = '#4ade80';
  ctx.lineWidth = 1.6;
  ctx.shadowColor = '#22ff88';
  ctx.shadowBlur = 7;

  for (const landmarks of hands) {
    ctx.beginPath();
    for (const [aIdx, bIdx] of HAND_CONNECTIONS) {
      const a = landmarks[aIdx];
      const b = landmarks[bIdx];
      ctx.moveTo(a.x * w, a.y * h);
      ctx.lineTo(b.x * w, b.y * h);
    }
    ctx.stroke();

    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      ctx.fillStyle = isTip ? '#bbf7d0' : '#4ade80';
      ctx.beginPath();
      ctx.arc(lm.x * w, lm.y * h, isTip ? 2.8 : 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

async function createLandmarker(delegate: DelegateMode): Promise<{
  landmarker: HandLandmarker;
  actualDelegate: DelegateMode;
}> {
  const vision = await FilesetResolver.forVisionTasks(WASM_CDN);
  const options = {
    runningMode: 'VIDEO' as const,
    numHands: 2,
    minHandDetectionConfidence: 0.12,
    minHandPresenceConfidence: 0.12,
    minTrackingConfidence: 0.1,
  };

  try {
    const landmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      ...options,
    });
    return { landmarker, actualDelegate: delegate };
  } catch {
    const fallback: DelegateMode = delegate === 'GPU' ? 'CPU' : 'GPU';
    const landmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: fallback },
      ...options,
    });
    return { landmarker, actualDelegate: fallback };
  }
}

/**
 * Webcam hand tracker:
 * - Passes <video> directly to detectForVideo() in VIDEO mode at ~30 FPS with strictly monotonic timestamps
 * - Includes GPU/CPU delegate toggle directly on the PiP box
 * - 1500ms predictive coasting grace period (never drops lock or resets gesture on brief misses)
 * - Live debug bar: tracking FPS, hand count, LOCKED / COASTING / LOST
 */
export function HandTracker() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const switchingRef = useRef(false);

  const [minimized, setMinimized] = useState(false);
  const [delegate, setDelegate] = useState<DelegateMode>('GPU');
  const [liveLabel, setLiveLabel] = useState<string>('Initializing…');
  const [debugInfo, setDebugInfo] = useState<{ fps: number; hands: number; lock: LockStatus }>({
    fps: 0,
    hands: 0,
    lock: 'LOST',
  });

  const isTracking = useHandStore((s) => s.isTracking);
  const cameraActive = useHandStore((s) => s.cameraActive);
  const activeGesture = useHandStore((s) => s.gesture);

  // Switch GPU / CPU delegate on the fly without restarting the webcam stream
  const handleToggleDelegate = async () => {
    if (switchingRef.current) return;
    switchingRef.current = true;
    const next: DelegateMode = delegate === 'GPU' ? 'CPU' : 'GPU';
    try {
      const old = landmarkerRef.current;
      landmarkerRef.current = null;
      old?.close();
      const { landmarker, actualDelegate } = await createLandmarker(next);
      landmarkerRef.current = landmarker;
      setDelegate(actualDelegate);
    } catch (err) {
      console.warn('[HandTracker] Failed to switch delegate:', err);
    } finally {
      switchingRef.current = false;
    }
  };

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    let lastVideoTime = -1;
    let lastDetectAt = 0;
    let lastTimestamp = 0;
    let pending: Gesture | null = null;
    let pendingSince = 0;
    let prayerStartAt = 0;
    let lastPrayerSeenAt = -10000;
    let lastElementShift = -10000;
    let lastStatus = '';

    // FPS meter state
    let fpsCounter = 0;
    let fpsWindowStart = performance.now();
    let currentFps = 0;
    let lastDebugUpdate = 0;

    // One-Euro filters for position & tilt
    const fx = new OneEuroFilter(1.0, 1.0, 1.0);
    const fy = new OneEuroFilter(1.0, 1.0, 1.0);
    const fz = new OneEuroFilter(0.8, 0.55, 1.0);
    const fRoll = new OneEuroFilter(1.1, 0.45, 1.0);
    const fPitch = new OneEuroFilter(1.1, 0.45, 1.0);
    const world = { x: 0, y: 0 };

    // Predictive coasting state (1500ms grace period)
    let lastSeenAt = -10000;
    let lastFrameAt = performance.now();
    let vx = 0;
    let vy = 0;
    let vz = 0;
    let prevX = 0;
    let prevY = 0;
    let prevZ = 0;
    let hasVelocitySeed = false;

    const store = useHandStore.getState;

    const updateStatus = (label: string) => {
      if (label !== lastStatus) {
        lastStatus = label;
        setLiveLabel(label);
      }
    };

    const commitGesture = (g: Gesture | null, now: number) => {
      if (!g) {
        pending = null;
        pendingSince = now;
        return;
      }
      if (g === pending) {
        if (now - pendingSince >= GESTURE_DEBOUNCE_MS) {
          store().setGesture(g);
        }
      } else {
        pending = g;
        pendingSince = now;
      }
    };

    const loop = () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const landmarker = landmarkerRef.current;
      const now = performance.now();

      if (video && video.paused && video.srcObject) {
        video.play().catch(() => {});
      }

      // Throttle detection to ~30 FPS so Three.js + Bloom stays silky smooth
      if (
        video &&
        landmarker &&
        !switchingRef.current &&
        now - lastDetectAt >= DETECT_INTERVAL_MS &&
        video.readyState >= 2 &&
        (video.currentTime !== lastVideoTime || now - lastDetectAt >= 66)
      ) {
        const frameDt = Math.max((now - lastDetectAt) / 1000, 0.01);
        lastDetectAt = now;
        lastVideoTime = video.currentTime;

        // Strictly increasing integer millisecond timestamp required by MediaPipe VIDEO mode
        const ts = Math.max(Math.round(now), lastTimestamp + 1);
        lastTimestamp = ts;

        try {
          const res = landmarker.detectForVideo(video, ts);
          const hands = res.landmarks ?? [];

          fpsCounter += 1;
          if (now - fpsWindowStart >= 500) {
            currentFps = Math.round((fpsCounter * 1000) / (now - fpsWindowStart));
            fpsCounter = 0;
            fpsWindowStart = now;
          }

          if (canvas && (canvas.width !== 200 || canvas.height !== 150)) {
            canvas.width = 200;
            canvas.height = 150;
          }

          let lockState: LockStatus = 'LOST';

          if (hands.length > 0) {
            lastSeenAt = now;
            lockState = 'LOCKED';
            const t = now / 1000;

            let targetNx: number;
            let targetNy: number;
            let palmSize: number;
            let roll = 0;
            let pitch = 0;

            let sawPrayerThisFrame = false;

            if (hands.length >= 2) {
              const two = readTwoHands(hands[0], hands[1]);
              targetNx = two.midNx;
              targetNy = two.midNy;
              palmSize = two.midPalmSize;

              if (two.twoGesture === 'burst') {
                sawPrayerThisFrame = true;
                lastPrayerSeenAt = now;
                if (prayerStartAt === 0) prayerStartAt = now;
                if (now - prayerStartAt >= GESTURE_DEBOUNCE_MS) {
                  store().enterDomain('hand');
                }
                updateStatus(GESTURE_LABELS.burst.zh);
                pending = null;
              } else if (two.twoGesture) {
                commitGesture(two.twoGesture, now);
                updateStatus(GESTURE_LABELS[two.twoGesture].zh);
              } else if (two.scaleFactor !== null) {
                store().setFormationScale(two.scaleFactor);
                updateStatus(`剑域展开 ${two.scaleFactor.toFixed(1)}×`);
              } else {
                const r1 = readHand(hands[0]);
                roll = r1.roll;
                pitch = r1.pitch;
                if (r1.action === 'elementShift' && now - lastElementShift >= ELEMENT_COOLDOWN_MS) {
                  lastElementShift = now;
                  store().cycleElement();
                  updateStatus(`元素 · ${ELEMENT_PALETTES[store().element].zh}`);
                } else {
                  commitGesture(r1.gesture, now);
                  if (r1.gesture) updateStatus(GESTURE_LABELS[r1.gesture].zh);
                }
              }
            } else {
              const r = readHand(hands[0]);
              targetNx = r.nx;
              targetNy = r.ny;
              palmSize = r.palmSize;
              roll = r.roll;
              pitch = r.pitch;

              if (r.action === 'elementShift') {
                if (now - lastElementShift >= ELEMENT_COOLDOWN_MS) {
                  lastElementShift = now;
                  store().cycleElement();
                }
                updateStatus(`元素 · ${ELEMENT_PALETTES[store().element].zh}`);
                pending = null;
              } else {
                commitGesture(r.gesture, now);
                updateStatus(r.gesture ? GESTURE_LABELS[r.gesture].zh : 'Tracking');
              }
            }

            if (!sawPrayerThisFrame) {
              prayerStartAt = 0;
              const cur = store();
              if (
                cur.gesture === 'burst' &&
                cur.domainSource === 'hand' &&
                now - lastPrayerSeenAt >= DOMAIN_RELEASE_GRACE_MS
              ) {
                cur.exitDomain();
              }
            }

            const nx = Math.min(1, Math.max(0, 0.5 + (targetNx - 0.5) * EDGE_GAIN));
            const ny = Math.min(1, Math.max(0, 0.5 + (targetNy - 0.5) * EDGE_GAIN));
            screenToWorld(nx, ny, world);
            const depth = Math.max(-1, Math.min(1, (palmSize - 0.19) / 0.11)) * 3;

            const sx = fx.filter(world.x, t);
            const sy = fy.filter(world.y, t);
            const sz = fz.filter(depth, t);

            if (hasVelocitySeed) {
              const invDt = 1 / Math.max(frameDt, 0.015);
              vx = vx * 0.45 + ((sx - prevX) * invDt) * 0.55;
              vy = vy * 0.45 + ((sy - prevY) * invDt) * 0.55;
              vz = vz * 0.45 + ((sz - prevZ) * invDt) * 0.55;
            }
            prevX = sx;
            prevY = sy;
            prevZ = sz;
            hasVelocitySeed = true;

            store().targetPos.set(sx, sy, sz);
            store().handTilt.roll = fRoll.filter(roll, t);
            store().handTilt.pitch = fPitch.filter(pitch, t);
            store().setTracking(true);

            if (canvas) {
              const ctx = canvas.getContext('2d');
              if (ctx) drawHandOverlay(ctx, hands, canvas.width, canvas.height);
            }
          } else {
            // If user drops both hands out of frame while holding Domain via hand, collapse Domain back to normal
            prayerStartAt = 0;
            if (
              store().gesture === 'burst' &&
              store().domainSource === 'hand' &&
              now - lastPrayerSeenAt >= DOMAIN_RELEASE_GRACE_MS
            ) {
              store().exitDomain();
            }

            // Grace period: hold last valid targetPos & gesture alive without drifting off-screen
            const missedMs = now - lastSeenAt;
            if (hasVelocitySeed && missedMs < GRACE_PERIOD_MS) {
              lockState = 'COASTING';
              const decay = Math.exp(-frameDt * 6.5);
              vx *= decay;
              vy *= decay;
              vz *= decay;
              prevX += vx * frameDt;
              prevY += vy * frameDt;
              prevZ += vz * frameDt;
              store().targetPos.set(prevX, prevY, prevZ);
              store().setTracking(true);
              updateStatus('Coasting');
            } else {
              lockState = 'LOST';
              store().setTracking(false);
              updateStatus('Show hand');
              fx.reset();
              fy.reset();
              fz.reset();
              fRoll.reset();
              fPitch.reset();
              hasVelocitySeed = false;
              pending = null;
              pendingSince = now;
            }
            if (canvas) {
              canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
            }
          }

          if (now - lastDebugUpdate >= 160) {
            lastDebugUpdate = now;
            setDebugInfo({ fps: currentFps, hands: hands.length, lock: lockState });
          }
        } catch {
          /* transient frame errors */
        }
      } else {
        // Keep coasting smooth between 30fps detection ticks
        const missedMs = now - lastSeenAt;
        const dtBetween = Math.max((now - lastFrameAt) / 1000, 0.004);
        if (hasVelocitySeed && missedMs > 60 && missedMs < GRACE_PERIOD_MS) {
          const decay = Math.exp(-dtBetween * 6.5);
          vx *= decay;
          vy *= decay;
          vz *= decay;
          prevX += vx * dtBetween;
          prevY += vy * dtBetween;
          prevZ += vz * dtBetween;
          store().targetPos.set(prevX, prevY, prevZ);
        }
      }

      lastFrameAt = now;
      raf = requestAnimationFrame(loop);
    };

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('No webcam API');
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: 'user' },
          audio: false,
        });
        if (cancelled) return;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();

        const { landmarker, actualDelegate } = await createLandmarker('GPU');
        if (cancelled) {
          landmarker.close();
          return;
        }
        landmarkerRef.current = landmarker;
        setDelegate(actualDelegate);
        store().setCameraActive(true);
        updateStatus('Show hand');
        raf = requestAnimationFrame(loop);
      } catch (err) {
        updateStatus('Keys 1–0 · E');
        console.warn('[HandTracker] Webcam unavailable, using keyboard + mouse fallback.', err);
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
      store().setTracking(false);
      store().setCameraActive(false);
    };
  }, []);

  const statusText = cameraActive ? liveLabel : 'Keys 1–0 · E';

  return (
    <div className={`pip-dock ${minimized ? 'minimized' : ''}`}>
      <div className="pip-box" aria-hidden={minimized}>
        <video ref={videoRef} className="pip-video" playsInline muted />
        <canvas ref={canvasRef} className="pip-canvas" />

        {/* Live 1-line tracking debug bar */}
        {cameraActive && (
          <div className="pip-debug">
            <span>{debugInfo.fps} fps</span>
            <span>·</span>
            <span>{debugInfo.hands}h</span>
            <span>·</span>
            <span className={`pip-lock ${debugInfo.lock.toLowerCase()}`}>{debugInfo.lock}</span>
          </div>
        )}

        {/* GPU / CPU delegate toggle */}
        {cameraActive && (
          <button
            type="button"
            className="pip-delegate"
            onClick={handleToggleDelegate}
            title="Switch MediaPipe delegate between GPU and CPU"
          >
            {delegate}
          </button>
        )}

        {!cameraActive && (
          <div className="pip-fallback">
            <span>Camera off</span>
            <span className="pip-sub">{GESTURE_LABELS[activeGesture].zh}</span>
          </div>
        )}

        <div className="pip-status">
          <span className={`pip-dot ${isTracking ? 'on' : ''}`} />
          <span>{statusText}</span>
        </div>
      </div>

      <button
        type="button"
        className="pip-toggle"
        onClick={() => setMinimized((m) => !m)}
        title={minimized ? 'Show webcam preview' : 'Minimize webcam preview'}
      >
        <span className={`pip-dot ${isTracking ? 'on' : ''}`} />
        <span>{minimized ? 'Cam' : 'Hide'}</span>
      </button>
    </div>
  );
}
