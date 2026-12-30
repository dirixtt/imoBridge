import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
import { handOverlay } from "@bridge/vision/overlay";
import type { Words } from "@/locales";
import { HandArt } from "./hand";

type Summary = Omit<Tracking, "hands" | "anchors"> & { count: number };
const loading: Summary = { fps: null, count: 0, status: "loading" };

// Native dialogs live in different panels. Watch their open attribute so
// Escape, cancel and programmatic close follow the same capture boundary.
function watchDialogs(update: () => void) {
  const observer = new MutationObserver(update);
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ["open"],
    subtree: true,
  });
  return () => observer.disconnect();
}
const dialogOpen = () => !!document.querySelector("dialog[open]");
const noDialog = () => false;

function summarize(old: Summary, frame: Tracking): Summary {
  const count = frame.hands.filter(Boolean).length;
  if (
    old.count === count &&
    old.status === frame.status &&
    old.rates === frame.rates &&
    old.fps === frame.fps &&
    old.pose?.phase === frame.pose?.phase &&
    old.pose?.pending === frame.pose?.pending
  )
    return old;
  return {
    count,
    fps: frame.fps,
    rates: frame.rates,
    status: frame.status,
    pose: frame.pose,
  };
}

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
  const layer = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const tracker = useRef<ReturnType<typeof trackVideo> | null>(null);
  const [continuous, setContinuous] = useState(false);
  const [contextual, setContextual] = useState(false);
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
  const covered = useSyncExternalStore(watchDialogs, dialogOpen, noDialog);
  const analyzing = state === "live" && !hidden && !covered;
  const timing =
    metrics.fps !== null && metrics.fps < 8 ? metrics.rates?.timing : undefined;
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
        report((old) => ({ ...old, count: 0, pose: undefined }));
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
  // A mode change replaces only the analysis worker. Keep the video track.
  useEffect(() => {
    const element = video.current;
    if (!active || !element || !stream.current) return;
    const draw = handOverlay();
    const session = trackVideo(
      element,
      (frame) => {
        draw(layer.current, frame.hands, frame.anchors);
        report((old) => summarize(old, frame));
      },
      (time, hands, aspect, anchors) =>
        receiver.current?.(time, hands, aspect, anchors),
      uzsl ? (contextual ? "context" : "uzsl") : "personal",
    );
    tracker.current = session;
    return () => {
      if (tracker.current === session) {
        session.dispose();
        tracker.current = null;
      }
    };
  }, [active, uzsl, contextual]);
  function changeMode(next: boolean) {
    if (uzsl === next) return;
    report(loading);
    setContextual(false);
    setContinuous(false);
    selectUzsl(next);
  }
  useEffect(() => {
    tracker.current?.enable(analyzing);
  }, [analyzing, active, uzsl, contextual]);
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
      count: 0,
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
          {overlay && state === "live" && metrics.status === "ready" && (
            <canvas
              ref={layer}
              className="overlay"
              width={640}
              height={480}
              aria-hidden="true"
            />
          )}
        </div>
        <div className="viewbar flex items-center justify-between">
          <span className="status">
            <i className={state === "live" ? "on" : ""} />
            {isError ? t.off : t[state]}
          </span>
          <span className="fps">
            {analyzing && metrics.status === "ready" && (
              <span>
                {t.handsCount} {metrics.count}/2
              </span>
            )}
            <Activity size={16} />
            {analyzing ? (metrics.fps ?? "—") : "—"} FPS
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
      {analyzing && metrics.rates && (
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
          {timing && (
            <span className="w-full text-center">
              {t.prepareRate} <b>{timing.prepareMs}</b> ms · MediaPipe{" "}
              <b>{timing.computeMs}</b> ms
            </span>
          )}
          {timing?.context && (
            <span className="w-full text-center">
              {t.handsCount} <b>{timing.context.handsMs}</b> ms · {t.bodyRate}{" "}
              <b>{timing.context.bodyMs}</b> ms
            </span>
          )}
          {timing?.firstMs !== undefined && (
            <span className="w-full text-center">
              {t.firstFrame} <b>{timing.firstMs}</b> ms
            </span>
          )}
          {metrics.fps !== null && metrics.fps < 8 && (
            <span className="w-full text-center">
              {metrics.rates.received !== null && metrics.rates.received < 8
                ? t.slowInput
                : metrics.rates.preview !== null && metrics.rates.preview < 8
                  ? t.slowPreview
                  : metrics.rates.startup === "waiting"
                    ? t.waitingFirst
                    : metrics.rates.startup === "first"
                      ? t.startupRate
                      : metrics.rates.saving && metrics.fps >= 3
                        ? t.idleRate
                        : contextual && timing?.context
                          ? t.slowContext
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
          {contextual ? t.contextOverlay : t.overlay}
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
          onClick={() => changeMode(true)}
        >
          UzSL · Beta
        </button>
        <button
          className="uz-mode"
          aria-pressed={!uzsl}
          onClick={() => changeMode(false)}
        >
          {t.signs}
        </button>
      </div>
      {uzsl && (
        <>
          <div className="context-controls">
            <label>
              <input
                type="checkbox"
                checked={contextual}
                onChange={(e) => {
                  report(loading);
                  setContextual(e.target.checked);
                }}
              />
              {t.contextTitle}
            </label>
            <p>{contextual ? t.contextOn : t.contextOff}</p>
          </div>
          <div className="stream-control">
            <label>
              <input
                type="checkbox"
                checked={continuous}
                onChange={(e) => setContinuous(e.target.checked)}
              />
              {t.streamTitle}
            </label>
            <p>{continuous ? t.streamHelp : t.streamOff}</p>
          </div>
          <Uzsl
            key={String(contextual) + String(continuous)}
            continuous={continuous}
            contextual={contextual}
            t={t}
            sessionOpen={active && metrics.status === "ready"}
            active={analyzing && metrics.status === "ready"}
            receiver={receiver}
            message={message}
            edit={edit}
          />
        </>
      )}
      <Gestures
        personal={!uzsl}
        t={t}
        message={message}
        edit={edit}
        pose={!uzsl && analyzing ? metrics.pose : undefined}
        fallback={analyzing && metrics.status === "ready" && !metrics.pose}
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
