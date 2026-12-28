import { useEffect, useRef, useState } from "react";
import {
  Activity,
  FlipHorizontal2,
  LockKeyhole,
  Pause,
  Play,
  ScanLine,
  Square,
  Video,
} from "lucide-react";
import {
  cameraError,
  release,
  trackVideo,
  type CameraState,
  type Tracking,
} from "@bridge/vision/camera";
import { Uzsl, type Observe } from "./uzsl";
import { Gestures } from "./gestures";
import type { Point } from "@bridge/recognition";
import type { Words } from "@/locales";
import { HandArt } from "./hand";

function Overlay({ hands }: { hands: (Point[] | null)[] }) {
  return (
    <svg
      className="overlay"
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {hands.map(
        (hand, i) =>
          hand && (
            <g key={i}>
              {[
                [0, 1, 2, 3, 4],
                [5, 6, 7, 8],
                [9, 10, 11, 12],
                [13, 14, 15, 16],
                [17, 18, 19, 20],
                [0, 5, 9, 13, 17, 0],
              ].map((chain, j) => (
                <polyline
                  key={j}
                  points={chain
                    .map((n) => [hand[n].x * 1000, hand[n].y * 1000].join(","))
                    .join(" ")}
                  fill="none"
                  stroke={i === 0 ? "#29e7fe" : "#ffcc55"}
                  strokeWidth="4"
                />
              ))}
              {hand.map((p, k) => (
                <circle
                  key={k}
                  cx={p.x * 1000}
                  cy={p.y * 1000}
                  r="6"
                  fill="white"
                  stroke="#1851ee"
                  strokeWidth="2"
                />
              ))}
            </g>
          ),
      )}
    </svg>
  );
}

const loading: Tracking = { fps: null, hands: [], status: "loading" };
export function CameraPanel({
  t,
  message,
  edit,
}: {
  t: Words;
  message: string;
  edit: (value: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const tracker = useRef<ReturnType<typeof trackVideo> | null>(null);
  const [uzsl, selectUzsl] = useState(true);
  const receiver = useRef<Observe | null>(null);
  const attempt = useRef(0);
  const [state, setState] = useState<CameraState>("off");
  const [mirror, setMirror] = useState(true),
    [overlay, setOverlay] = useState(true);
  const [metrics, report] = useState(loading);
  const [hidden, setHidden] = useState(false);
  const [ratio, setRatio] = useState(4 / 3);
  const [suspended, setSuspended] = useState(false);
  const active = state === "live" || state === "paused";
  const opening = state === "opening";
  const isError = !active && !opening && state !== "off";
  function stop(next: CameraState = "off") {
    attempt.current++;
    tracker.current?.dispose();
    tracker.current = null;
    release(stream.current);
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setState(next);
    report(loading);
    setSuspended(false);
  }
  useEffect(() => {
    const visibility = () => {
      setHidden(document.hidden);
      if (document.hidden && stream.current) {
        setSuspended(true);
        tracker.current?.enable(false);
        report((old) => ({ ...old, hands: [], pose: undefined }));
      }
    };
    const cleanup = () => stop();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", cleanup);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", cleanup);
      cleanup();
    };
  }, []);
  useEffect(() => {
    tracker.current?.enable(state === "live" && !hidden);
  }, [hidden, state]);
  async function start() {
    if (!window.isSecureContext) return stop("insecure");
    if (!navigator.mediaDevices?.getUserMedia) return stop("unsupported");
    const id = ++attempt.current;
    setState("opening");
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 24 },
          facingMode: "user",
        },
        audio: false,
      });
      if (id !== attempt.current) {
        release(media);
        return;
      }
      stream.current = media;
      const [track] = media.getVideoTracks();
      if (!track || track.readyState === "ended") return stop("lost");
      track.onended = () => stop("lost");
      const element = video.current!;
      element.srcObject = media;
      await element.play();
      if (id !== attempt.current) return;
      tracker.current = trackVideo(element, report, (time, hands, aspect) =>
        receiver.current?.(time, hands, aspect),
      );
      setState("live");
    } catch (error) {
      if (id === attempt.current) stop(cameraError((error as Error).name));
    }
  }
  function togglePause() {
    const paused = state === "paused";
    stream.current?.getVideoTracks().forEach((track) => {
      track.enabled = paused;
    });
    setState(paused ? "live" : "paused");
    report((previous) => ({
      ...previous,
      fps: null,
      hands: [],
      pose: undefined,
    }));
  }
  return (
    <section className="panel camera" aria-label={t.start}>
      <div className="view">
        <div className="pattern" />
        <div
          style={{
            width: "min(100cqw, " + ratio * 100 + "cqh)",
            height: "min(100cqh, " + 100 / ratio + "cqw)",
          }}
          className={
            "feed " +
            (mirror ? "mirror " : "") +
            (state !== "live" ? "invisible" : "")
          }
        >
          <video
            onResize={({ currentTarget: v }) => {
              if (v.videoHeight) setRatio(v.videoWidth / v.videoHeight);
            }}
            autoPlay
            playsInline
            muted
            ref={video}
          />
          {overlay && state === "live" && <Overlay hands={metrics.hands} />}
        </div>
        <div className="viewbar flex items-center justify-between">
          <span className="status">
            <i className={state === "live" ? "on" : ""} />
            {isError ? t.off : t[state]}
          </span>
          <span className="fps">
            {state === "live" && !hidden && metrics.status === "ready" && (
              <span>
                {t.handsCount} {metrics.hands.filter(Boolean).length}/2
              </span>
            )}
            <Activity size={16} />
            {state === "live" && !hidden ? (metrics.fps ?? "—") : "—"} FPS
          </span>
        </div>
        {!active && !opening && (
          <div className="intro flex flex-col items-center">
            {isError ? <p role="alert">{t[state]}</p> : <HandArt />}
            <button className="primary" onClick={start}>
              <Video size={21} />
              {t.start}
            </button>
            <small>
              <LockKeyhole size={14} />
              {t.privacy}
            </small>
          </div>
        )}
        {(opening || active) && (
          <div className="live-controls">
            {suspended && !hidden && (
              <button
                className="resume-note"
                onClick={() => setSuspended(false)}
              >
                {t.hidden} ×
              </button>
            )}
            {state === "live" && (hidden || metrics.status !== "ready") && (
              <p role="status">
                {hidden
                  ? t.hidden
                  : metrics.status === "failure"
                    ? t.trackingError
                    : t.waiting}
              </p>
            )}
            <div className="flex gap-3 justify-center">
              {active && (
                <button className="primary" onClick={togglePause}>
                  {state === "live" ? <Pause size={17} /> : <Play size={17} />}
                  {state === "live" ? t.pause : t.resume}
                </button>
              )}
              <button
                className="secondary"
                onClick={() => stop()}
                title={t.stopCamera}
                aria-label={t.stopCamera}
              >
                <Square size={16} fill="currentColor" />
              </button>
            </div>
          </div>
        )}
      </div>
      {state === "live" && !hidden && metrics.rates && (
        <div className="camera-rates">
          <span>
            {t.inputRate} <b>{metrics.rates.received ?? "—"}</b> FPS
          </span>
          <span>
            {t.previewRate} <b>{metrics.rates.preview ?? "—"}</b> FPS
          </span>
          <span>
            {t.analysisRate} <b>{metrics.fps ?? "—"}</b> FPS
            {metrics.rates.analysisMs !== null &&
              ` · ${metrics.rates.analysisMs} ms`}
          </span>
          {metrics.fps !== null && metrics.fps < 8 && (
            <span className="w-full text-center">
              {metrics.rates.received !== null && metrics.rates.received < 8
                ? t.slowInput
                : metrics.rates.preview !== null && metrics.rates.preview < 8
                  ? t.slowPreview
                  : t.slowAnalysis}
            </span>
          )}
        </div>
      )}
      <div className="switches">
        <button
          role="switch"
          aria-checked={overlay}
          onClick={() => setOverlay(!overlay)}
        >
          <ScanLine size={18} />
          {t.overlay}
          <i />
        </button>
        <button
          role="switch"
          aria-checked={mirror}
          onClick={() => setMirror(!mirror)}
        >
          <FlipHorizontal2 size={18} />
          {t.mirror}
          <i />
        </button>
      </div>
      <div className="uz-modes" role="group" aria-label={t.prediction}>
        <button
          className="uz-mode"
          aria-pressed={uzsl}
          onClick={() => selectUzsl(true)}
        >
          UzSL · Beta
        </button>
        <button
          className="uz-mode"
          aria-pressed={!uzsl}
          onClick={() => {
            tracker.current?.resolvePose(true);
            selectUzsl(false);
          }}
        >
          {t.signs}
        </button>
      </div>
      {uzsl && (
        <Uzsl
          t={t}
          active={state === "live" && !hidden && metrics.status === "ready"}
          receiver={receiver}
          message={message}
          edit={edit}
        />
      )}
      <Gestures
        personal={!uzsl}
        t={t}
        message={message}
        edit={edit}
        pose={!uzsl && state === "live" && !hidden ? metrics.pose : undefined}
        fallback={
          state === "live" &&
          !hidden &&
          metrics.status === "ready" &&
          !metrics.pose
        }
        resolve={(repeat) => {
          tracker.current?.resolvePose(repeat);
          report((old) => ({
            ...old,
            pose: { pending: null, phase: repeat ? "ready" : "blocked" },
          }));
        }}
      />
    </section>
  );
}
