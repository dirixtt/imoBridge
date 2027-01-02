"use client";
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Check,
  Download,
  ExternalLink,
  Globe,
  Pause,
  Play,
  Send,
  SkipForward,
  Undo2,
  X,
} from "lucide-react";
import {
  cameraError,
  openCamera,
  release,
  trackVideo,
  type CameraState,
  type Tracking,
} from "@bridge/vision/camera";
import { handOverlay } from "@bridge/vision/overlay";
import { packHands } from "@bridge/recognition/live";
import {
  SignCapture,
  packRows,
  personCode,
  shuffled,
  type CaptureEvent,
  type Recording,
} from "@bridge/recognition/capture";
import policy from "@bridge/recognition/uzsl-model.json";
import newWords from "@bridge/recognition/new-words.json";
import { languages, translations, type Language } from "@/locales";

const known = policy.labels
  .slice(1)
  .map((title, i) => ({ title, path: policy.paths[i + 1]! }));
// Pronouns, questions and other words that sentences need. The dictionary has
// no example of them, so they have no path and the model cannot read them yet.
const fresh = newWords.map((title) => ({ title, path: "" }));
const words = [...fresh, ...known];
// Take turns, so that even a short recording holds words of both kinds.
function ordered(seed: string) {
  const queue = shuffled(known, seed);
  return [
    ...shuffled(fresh, seed).flatMap((word) => [word, queue.shift()!]),
    ...queue,
  ];
}

// The recording lives in this browser until the person sends or deletes it.
// `done` keeps the order, so the previous word can be taken back.
type Saved = Recording & { done: string[] };
const key = "imobridge.recording.1";
let saved: Saved | null | undefined;
let stored = true;
const listeners = new Set<() => void>();
function read() {
  if (saved === undefined) {
    saved = null;
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? "null");
      if (value?.format === "imobridge-signs-1") saved = value;
    } catch {}
  }
  return saved;
}
function write(next: Saved | null) {
  saved = next;
  try {
    if (next) localStorage.setItem(key, JSON.stringify(next));
    else localStorage.removeItem(key);
    stored = true;
  } catch {
    stored = false;
  }
  listeners.forEach((listener) => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function recordingFile({ format, id, created, consent, clips }: Saved) {
  // Phones share plain text files more widely than JSON.
  return new File(
    [JSON.stringify({ format, id, created, consent, clips })],
    "imobridge-" + id + ".txt",
    { type: "text/plain" },
  );
}

type Status = Exclude<CaptureEvent, { clip: unknown }> | "kept";

export function Recorder() {
  const [lang, setLang] = useState<Language>("uz");
  const t = translations[lang];
  const session = useSyncExternalStore(subscribe, read, () => null);
  const [step, go] = useState<"welcome" | "camera" | "done">("welcome");
  const [agreed, agree] = useState(false);
  const [camera, setCamera] = useState<CameraState>("off");
  const [erasing, erase] = useState(false);
  const attempt = useRef(0);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const order = useMemo(() => ordered(session?.id ?? ""), [session?.id]);
  const done = session?.done ?? [];
  const next = order.find(({ title }) => !done.includes(title));
  const count = Object.keys(session?.clips ?? {}).length;

  function close(state: CameraState = "off") {
    attempt.current++;
    release(stream);
    setStream(null);
    setCamera(state);
  }
  useEffect(() => () => release(stream), [stream]);

  async function start() {
    if (!window.isSecureContext) return setCamera("insecure");
    if (!navigator.mediaDevices?.getUserMedia) return setCamera("unsupported");
    const id = ++attempt.current;
    setCamera("opening");
    try {
      const media = await openCamera();
      if (id !== attempt.current) return release(media);
      media.getVideoTracks()[0].onended = () => {
        setStream(null);
        setCamera("lost");
        go("welcome");
      };
      if (!read()) {
        const now = new Date().toISOString();
        write({
          format: "imobridge-signs-1",
          id: personCode(crypto.getRandomValues(new Uint8Array(6))),
          created: now,
          consent: { version: 1, at: now },
          clips: {},
          done: [],
        });
      }
      setStream(media);
      setCamera("live");
      go("camera");
    } catch (error) {
      if (id === attempt.current) setCamera(cameraError((error as Error).name));
    }
  }
  function finish() {
    close();
    go("done");
  }
  function keep(title: string, path: string, event: CaptureEvent) {
    const now = read();
    if (typeof event === "string" || !now) return;
    const { times, rows } = event.clip;
    write({
      ...now,
      clips: { ...now.clips, [title]: { path, times, hands: packRows(rows) } },
      done: [...now.done, title],
    });
  }
  function skip(title: string) {
    write({ ...session!, done: [...done, title] });
  }
  function takeBack() {
    const title = done.at(-1)!;
    const clips = { ...session!.clips };
    delete clips[title];
    write({ ...session!, clips, done: done.slice(0, -1) });
  }

  if (step === "camera" && stream && session)
    return (
      <Session
        t={t}
        stream={stream}
        word={next}
        number={done.length}
        skip={skip}
        keep={keep}
        takeBack={takeBack}
        finish={finish}
      />
    );

  const language = (
    <label className="language">
      <Globe size={19} />
      <span>{languages[lang]}</span>
      <select
        aria-label={t.language}
        value={lang}
        onChange={(event) => setLang(event.target.value as Language)}
      >
        {Object.entries(languages).map(([code, label]) => (
          <option value={code} key={code}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  const problem = camera !== "off" && camera !== "opening" && camera !== "live";
  const begin = (
    <button
      className="primary"
      disabled={(!session && !agreed) || camera === "opening"}
      onClick={() => (session && !next ? go("done") : start())}
    >
      {session ? t.recResume : t.recStart}
    </button>
  );

  if (step === "done" && session) {
    const skipped = words.length - count;
    async function send() {
      const file = recordingFile(session!);
      if (navigator.canShare?.({ files: [file] })) {
        // Closing the share sheet is not a failure. Anything else is saved.
        try {
          return await navigator.share({ files: [file] });
        } catch (error) {
          if ((error as Error).name === "AbortError") return;
        }
      }
      download();
    }
    function download() {
      const file = recordingFile(session!);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    }
    return (
      <div className="record-page">
        <div className="record-top">{language}</div>
        <h1>{t.recThanks}</h1>
        <dl className="record-card">
          <div>
            <dt>{t.recCount}</dt>
            <dd>
              {count} / {words.length}
            </dd>
          </div>
          <div>
            <dt>{t.recCode}</dt>
            <dd>{session.id}</dd>
          </div>
        </dl>
        {!stored && <p role="alert">{t.recUnsaved}</p>}
        {problem && <p role="alert">{t[camera]}</p>}
        <p>{t.recHow}</p>
        <div className="record-actions">
          <button className="primary" disabled={!count} onClick={send}>
            <Send size={19} />
            {t.recSend}
          </button>
          <button className="secondary" disabled={!count} onClick={download}>
            <Download size={18} />
            {t.recDownload}
          </button>
          {skipped > 0 && (
            <button
              className="secondary"
              disabled={camera === "opening"}
              onClick={() => {
                // Offer skipped words again.
                write({
                  ...session,
                  done: done.filter((title) => title in session.clips),
                });
                void start();
              }}
            >
              {t.recRemaining} · {skipped}
            </button>
          )}
          <button
            className="test record-erase"
            onBlur={() => erase(false)}
            onClick={() => {
              if (!erasing) return erase(true);
              write(null);
              erase(false);
              agree(false);
              go("welcome");
            }}
          >
            {erasing ? t.recEraseSure : t.recErase}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="record-page">
      <div className="record-top">{language}</div>
      <h1>{t.recTitle}</h1>
      <p>{t.recLead.replace("{n}", String(words.length))}</p>
      <ul className="record-card">
        {[t.recSavedOnly, t.recStays, t.recUse, t.recDelete].map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {!session && (
        <label className="record-agree">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(event) => agree(event.target.checked)}
          />
          {t.recAgree}
        </label>
      )}
      <p>{t.recFrame}</p>
      {problem && <p role="alert">{t[camera]}</p>}
      <div className="record-actions">
        {begin}
        {session && (
          <button className="secondary" onClick={() => go("done")}>
            {t.recFinish} · {count} / {words.length}
          </button>
        )}
      </div>
    </div>
  );
}

function Session({
  t,
  stream,
  word,
  number,
  keep,
  skip,
  takeBack,
  finish,
}: {
  t: (typeof translations)[Language];
  stream: MediaStream;
  word: (typeof words)[number] | undefined;
  number: number;
  keep: (title: string, path: string, event: CaptureEvent) => void;
  skip: (title: string) => void;
  takeBack: () => void;
  finish: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const layer = useRef<HTMLCanvasElement>(null);
  const tracker = useRef<ReturnType<typeof trackVideo> | null>(null);
  const capture = useRef<SignCapture | null>(null);
  const [tracking, track] = useState<Tracking["status"]>("loading");
  const [retry, again] = useState(0);
  const [paused, pause] = useState(false);
  const [status, show] = useState<Status>("rest");
  const [kept, flash] = useState<string | null>(null);
  const [ratio, setRatio] = useState(4 / 3);

  const receive = useEffectEvent((event: CaptureEvent) => {
    if (!word || kept) return;
    if (typeof event !== "string") {
      keep(word.title, word.path, event);
      flash(word.title);
      return show("kept");
    }
    // A request to repeat stays readable until the next cue.
    show((old) =>
      event === "rest" && ["short", "long", "interrupted"].includes(old)
        ? old
        : event,
    );
  });
  useEffect(() => {
    const element = video.current!;
    element.srcObject = stream;
    element.play().catch(() => {});
  }, [stream]);
  useEffect(() => {
    const draw = handOverlay();
    const gate = new SignCapture();
    capture.current = gate;
    const session = trackVideo(
      video.current!,
      (frame) => {
        draw(layer.current, frame.hands);
        track(frame.status);
      },
      (time, hands, aspect) =>
        receive(gate.push(time, packHands(hands, aspect))),
      "uzsl",
    );
    tracker.current = session;
    const timer = setInterval(() => {
      if (!document.hidden) receive(gate.idle(performance.now()));
    }, 200);
    return () => {
      clearInterval(timer);
      session.dispose();
    };
  }, [retry]);
  useEffect(() => {
    tracker.current?.enable(!paused);
    capture.current?.reset();
  }, [paused, retry]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) pause(true);
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  // The screen must not go dark while nobody touches it.
  useEffect(() => {
    if (paused) return;
    let lock: WakeLockSentinel | undefined;
    let over = false;
    navigator.wakeLock
      ?.request("screen")
      .then((value) => {
        if (over) void value.release();
        else lock = value;
      })
      .catch(() => {});
    return () => {
      over = true;
      void lock?.release();
    };
  }, [paused]);
  const proceed = useEffectEvent(() => {
    capture.current?.reset();
    flash(null);
    show("rest");
    if (!word) finish();
  });
  useEffect(() => {
    if (!kept) return;
    const timer = setTimeout(() => proceed(), 900);
    return () => clearTimeout(timer);
  }, [kept]);

  function change(action: () => void) {
    action();
    capture.current?.reset();
    flash(null);
    show("rest");
  }
  const ready = tracking === "ready";
  const messages: Record<Status, string> = {
    rest: t.recRest,
    go: t.recGo,
    signing: t.recSigning,
    kept: t.recKept,
    short: t.recShort,
    long: t.recLong,
    interrupted: t.recInterrupted,
  };
  const shown = kept ?? word?.title;
  return (
    <div
      className="record-stage"
      data-status={ready && !paused ? status : "waiting"}
    >
      <div className="view">
        <div
          className="feed mirror"
          style={{
            width: `min(100cqw, ${ratio} * 100cqh)`,
            height: `min(100cqh, ${1 / ratio} * 100cqw)`,
          }}
        >
          <video
            ref={video}
            autoPlay
            playsInline
            muted
            onResize={({ currentTarget: v }) => {
              if (v.videoHeight) setRatio(v.videoWidth / v.videoHeight);
            }}
          />
          <canvas
            ref={layer}
            className="overlay"
            width={640}
            height={480}
            aria-hidden="true"
          />
        </div>
      </div>
      <div className="record-bar">
        <button aria-label={t.recFinish} title={t.recFinish} onClick={finish}>
          <X size={22} />
        </button>
        <span>
          {number} / {words.length}
        </span>
        <button
          aria-label={paused ? t.resume : t.pause}
          title={paused ? t.resume : t.pause}
          onClick={() => pause(!paused)}
        >
          {paused ? <Play size={20} /> : <Pause size={20} />}
        </button>
      </div>
      <div className="record-prompt">
        <strong lang="uz">{shown}</strong>
        <p role="status">
          {tracking === "failure" ? (
            <>
              {t.trackingError}{" "}
              <button
                className="test"
                onClick={() => {
                  track("loading");
                  again((n) => n + 1);
                }}
              >
                {t.uzRetry}
              </button>
            </>
          ) : paused ? (
            t.recPaused
          ) : !ready ? (
            t.waiting
          ) : (
            <>
              {status === "kept" && <Check size={20} />}
              {messages[status]}
            </>
          )}
        </p>
        <div className="record-tools">
          <button
            disabled={!number}
            aria-label={t.recBack}
            title={t.recBack}
            onClick={() => change(takeBack)}
          >
            <Undo2 size={20} />
          </button>
          {word && !kept && !word.path && <span>{t.recOwn}</span>}
          {word && !kept && word.path && (
            <a
              href={"https://imo-ishora.uz/dictionary/" + word.path}
              target="_blank"
              rel="noreferrer noopener"
              onClick={() => pause(true)}
            >
              {t.recLook}
              <ExternalLink size={15} />
            </a>
          )}
          <button
            disabled={!word || !!kept}
            aria-label={t.recSkip}
            title={t.recSkip}
            onClick={() => {
              change(() => skip(word!.title));
              if (number + 1 === words.length) finish();
            }}
          >
            <SkipForward size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}
