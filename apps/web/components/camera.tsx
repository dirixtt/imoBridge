import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Activity,
  ChevronDown,
  LockKeyhole,
  Pause,
  Play,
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
import type { Preferences } from "./settings";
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
  options,
  change,
}: {
  options: Preferences;
  change: (next: Preferences) => void;
  t: Words;
  message: string;
  edit: (value: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const layer = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const tracker = useRef<ReturnType<typeof trackVideo> | null>(null);
  const { uzsl, continuous, mirror, overlay } = options;
  const contextual = uzsl && options.contextual;
  const [details, showDetails] = useState(false);
  const receiver = useRef<Observe | null>(null);
  const attempt = useRef(0);
  const [state, setState] = useState<CameraState>("off");
  const [metrics, report] = useState(loading);
  // Each tracker must report its own readiness before we show predictions.
  const mode = uzsl ? (contextual ? "context" : "uzsl") : "personal";
  const [trackedMode, setTrackedMode] = useState(mode);
  if (mode !== trackedMode) {
    setTrackedMode(mode);
    report(loading);
  }
  const [hidden, setHidden] = useState(false);
  const [ratio, setRatio] = useState(4 / 3);
  const [suspended, setSuspended] = useState(false);
  const active = state === "live" || state === "paused";
  const covered = useSyncExternalStore(watchDialogs, dialogOpen, noDialog);
  const analyzing = state === "live" && !hidden && !covered;
  const timing = metrics.rates?.timing;
  const idle = !metrics.count && metrics.rates?.saving;
  const badge = idle ? t.idleBadge : t.handsCount + " " + metrics.count + "/2";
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
      mode,
    );
    tracker.current = session;
    return () => {
      if (tracker.current === session) {
        session.dispose();
        tracker.current = null;
      }
    };
  }, [active, mode]);
  useEffect(() => {
    tracker.current?.enable(analyzing);
  }, [analyzing, active, mode]);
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
    <section className="camera" aria-label={t.start}>
      <div className="view">
        <div className="pattern" />
        <div
          style={{
            // Let the picture run slightly past the stage instead of leaving
            // bars. Tracking still sees all of it.
            width:
              "min(var(--bleed) * 1cqw, " + ratio + " * var(--bleed) * 1cqh)",
            height:
              "min(var(--bleed) * 1cqh, " +
              1 / ratio +
              " * var(--bleed) * 1cqw)",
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
          {active && options.diagnostics && (
            <button
              className="fps"
              aria-label={
                analyzing && metrics.fps !== null
                  ? t.diagnostics + ", " + badge + ", " + metrics.fps + " FPS"
                  : t.diagnostics
              }
              aria-expanded={details}
              disabled={!analyzing || !metrics.rates}
              onClick={() => showDetails(!details)}
            >
              {analyzing && metrics.status === "ready" && <span>{badge}</span>}
              <Activity size={16} />
              {analyzing ? (metrics.fps ?? "—") : "—"} FPS
              <ChevronDown size={14} />
            </button>
          )}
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
                {!hidden && metrics.status === "failure" && contextual && (
                  <button
                    className="test"
                    onClick={() => {
                      change({ ...options, contextual: false });
                    }}
                  >
                    {t.useHands}
                  </button>
                )}
              </p>
            )}
            <div className="camera-buttons">
              {active && (
                <button
                  className="primary"
                  title={state === "live" ? t.pause : t.resume}
                  onClick={togglePause}
                >
                  {state === "live" ? <Pause size={17} /> : <Play size={17} />}
                  <span className="sr-only">
                    {state === "live" ? t.pause : t.resume}
                  </span>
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
      {options.diagnostics && details && analyzing && metrics.rates && (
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
          {metrics.rates.classifierMs !== undefined && (
            <span className="w-full text-center">
              {t.classifierTime} <b>{metrics.rates.classifierMs}</b> ms
            </span>
          )}
          {timing?.firstMs !== undefined && (
            <span className="w-full text-center">
              {t.firstFrame} <b>{timing.firstMs}</b> ms
            </span>
          )}
          {metrics.fps !== null &&
            (metrics.fps < 8 ||
              (metrics.rates.independent &&
                metrics.rates.preview !== null &&
                metrics.rates.preview < 8)) && (
              <span className="w-full text-center">
                {metrics.rates.received !== null && metrics.rates.received < 8
                  ? t.slowInput
                  : metrics.rates.preview !== null && metrics.rates.preview < 8
                    ? metrics.rates.independent
                      ? t.independentRate
                      : t.slowPreview
                    : metrics.rates.startup === "waiting"
                      ? t.waitingFirst
                      : metrics.rates.startup === "first"
                        ? t.startupRate
                        : idle && metrics.fps >= 3
                          ? t.idleRate
                          : contextual && timing?.context
                            ? t.slowContext
                            : t.slowAnalysis}
              </span>
            )}
        </div>
      )}
      {uzsl && (
        <Uzsl
          useHands={() => change({ ...options, contextual: false })}
          key={String(contextual) + String(continuous)}
          continuous={continuous}
          contextual={contextual}
          diagnostics={options.diagnostics}
          t={t}
          // Load both workers after camera permission. A slow tracker should
          // not delay downloading the classifier on a fresh device.
          sessionOpen={active && metrics.status !== "failure"}
          active={analyzing && metrics.status === "ready"}
          onInference={(ms) => tracker.current?.recordInference(ms)}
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
