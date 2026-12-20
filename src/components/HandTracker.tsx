import { useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import { GESTURE_LABELS, useHandStore, type Gesture } from '../store/handStore';
import { readHand } from '../utils/gestureClassifier';
import { OneEuroFilter } from '../utils/oneEuroFilter';
import { screenToWorld } from '../config';

const WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.17/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const GESTURE_DEBOUNCE_MS = 180;
// Expand the central part of the webcam frame to the full viewport so the hand reaches every edge.
const EDGE_GAIN = 1.35;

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
  landmarks: NormalizedLandmark[],
  w: number,
  h: number
) {
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  // Mirror horizontally to match the mirrored video feed
  ctx.translate(w, 0);
  ctx.scale(-1, 1);

  ctx.strokeStyle = '#4ade80';
  ctx.lineWidth = 1.6;
  ctx.shadowColor = '#22ff88';
  ctx.shadowBlur = 7;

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

  ctx.restore();
}

/**
 * Webcam hand tracker with a sleek, toggleable bottom-right PiP preview,
 * glowing emerald landmark overlay, One-Euro coordinate smoothing, and 180ms gesture debounce.
 */
export function HandTracker() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [minimized, setMinimized] = useState(false);
  const [liveLabel, setLiveLabel] = useState<string>('Initializing…');

  const isTracking = useHandStore((s) => s.isTracking);
  const cameraActive = useHandStore((s) => s.cameraActive);
  const activeGesture = useHandStore((s) => s.gesture);

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    let landmarker: HandLandmarker | null = null;
    let lastVideoTime = -1;
    let pending: Gesture | null = null;
    let pendingSince = 0;
    let lastStatus = '';

    // One-Euro filters: steady when still, near-zero lag on fast moves.
    const fx = new OneEuroFilter(1.0, 1.0, 1.0);
    const fy = new OneEuroFilter(1.0, 1.0, 1.0);
    const fz = new OneEuroFilter(0.8, 0.55, 1.0);
    const world = { x: 0, y: 0 };

    const store = useHandStore.getState;

    const updateStatus = (label: string) => {
      if (label !== lastStatus) {
        lastStatus = label;
        setLiveLabel(label);
      }
    };

    const loop = () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (video && landmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        const now = performance.now();
        try {
          const res = landmarker.detectForVideo(video, now);
          const hand = res.landmarks?.[0];

          if (canvas && (canvas.width !== 200 || canvas.height !== 150)) {
            canvas.width = 200;
            canvas.height = 150;
          }

          if (hand) {
            const r = readHand(hand);
            const nx = Math.min(1, Math.max(0, 0.5 + (r.nx - 0.5) * EDGE_GAIN));
            const ny = Math.min(1, Math.max(0, 0.5 + (r.ny - 0.5) * EDGE_GAIN));
            screenToWorld(nx, ny, world);
            const depth = Math.max(-1, Math.min(1, (r.palmSize - 0.19) / 0.11)) * 3;
            const t = now / 1000;
            store().targetPos.set(fx.filter(world.x, t), fy.filter(world.y, t), fz.filter(depth, t));
            store().setTracking(true);

            // 180ms time-based gesture debounce
            if (r.gesture) {
              updateStatus(GESTURE_LABELS[r.gesture].zh);
              if (r.gesture === pending) {
                if (now - pendingSince >= GESTURE_DEBOUNCE_MS) {
                  store().setGesture(r.gesture);
                }
              } else {
                pending = r.gesture;
                pendingSince = now;
              }
            } else {
              updateStatus('Tracking');
              pending = null;
              pendingSince = now;
            }

            if (canvas) {
              const ctx = canvas.getContext('2d');
              if (ctx) drawHandOverlay(ctx, hand, canvas.width, canvas.height);
            }
          } else {
            store().setTracking(false);
            updateStatus('Show hand');
            fx.reset();
            fy.reset();
            fz.reset();
            pending = null;
            pendingSince = now;
            if (canvas) {
              canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
            }
          }
        } catch {
          /* transient frame errors */
        }
      }
      raf = requestAnimationFrame(loop);
    };

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('No webcam API');
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        });
        if (cancelled) return;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();

        const vision = await FilesetResolver.forVisionTasks(WASM_CDN);
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        if (cancelled) {
          landmarker.close();
          return;
        }
        store().setCameraActive(true);
        updateStatus('Show hand');
        raf = requestAnimationFrame(loop);
      } catch (err) {
        updateStatus('Keys 1–4 / Mouse');
        console.warn('[HandTracker] Webcam unavailable, using keyboard (1–4) + mouse fallback.', err);
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      landmarker?.close();
      store().setTracking(false);
      store().setCameraActive(false);
    };
  }, []);

  const statusText = cameraActive ? liveLabel : 'Keys 1–4 · Mouse';

  return (
    <div className={`pip-dock ${minimized ? 'minimized' : ''}`}>
      <div className="pip-box" aria-hidden={minimized}>
        <video ref={videoRef} className="pip-video" playsInline muted />
        <canvas ref={canvasRef} className="pip-canvas" />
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
