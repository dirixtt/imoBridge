import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { BookOpen, ExternalLink, Languages, X } from "lucide-react";
import { insertDraft } from "@bridge/dictation/session";
import {
  rankTitles,
  type Candidate,
  resolveTitle,
  type Segment,
  IsolatedSigns,
  packHands,
  type Output,
} from "@bridge/recognition/live";
import { packContext, type Anchor } from "@bridge/recognition/context";
import contextModel from "@bridge/recognition/uzsl-context.json";
import baseline from "@bridge/recognition/uzsl-model.json";
import type { Point } from "@bridge/recognition";
import type { Words } from "@/locales";

export type Observe = (
  time: number,
  hands: Point[][],
  aspect: number,
  anchors?: Anchor[],
) => void;
type Phase =
  | "framing"
  | "loading"
  | "failure"
  | "ready"
  | "collecting"
  | "release"
  | "unknown"
  | "interrupted"
  | "short"
  | "suggestion"
  | "checking"
  | "full"
  | "manual"
  | "added";
type Scores = { live: boolean; items: Candidate[] };
type Final = Extract<Segment, { samples: Float32Array[] }>;

function ScorePanel({
  contextual,
  t,
  scores,
  phase,
}: {
  t: Words;
  scores: Scores | null;
  phase: Phase;
  contextual: boolean;
}) {
  const items = scores?.items ?? [];
  const live = scores?.live;
  const header = !items.length
    ? t.uzScores
    : live
      ? t.uzLiveScores
      : t.uzFinalScores;
  return (
    <section className="uz-scores" aria-label={t.uzScores}>
      <div className="uz-score-head">
        <strong>{header}</strong>
        <span>SHAROIT PLYUS</span>
      </div>
      {items.length ? (
        <>
          <ol>
            {items.map(({ id, score }) => (
              <li key={id}>
                <span lang={id ? "uz" : undefined}>
                  {id ? baseline.labels[id] : t.uzOther}
                </span>
                <b>
                  {score < 0.005
                    ? "<1"
                    : score > 0.995
                      ? ">99"
                      : Math.round(score * 100)}
                  %
                </b>
                <i aria-hidden="true">
                  <span style={{ width: String(score * 100) + "%" }} />
                </i>
              </li>
            ))}
          </ol>
          <p>
            {phase === "short"
              ? t.uzslStatus.short
              : phase === "unknown"
                ? t.uzUnverified
                : contextual
                  ? t.contextScore
                  : t.uzScoreHint}
          </p>
        </>
      ) : (
        <p>
          {phase === "collecting"
            ? t.uzWaiting
            : phase === "full"
              ? t.tooLong
              : t.uzslStatus[phase]}
        </p>
      )}
    </section>
  );
}

export function Uzsl({
  contextual,
  t,
  active,
  sessionOpen,
  receiver,
  message,
  edit,
}: {
  t: Words;
  contextual: boolean;
  active: boolean;
  sessionOpen: boolean;
  receiver: RefObject<Observe | null>;
  message: string;
  edit: (s: string) => void;
}) {
  const contract = contextual ? contextModel : baseline;
  const list = useRef<HTMLDialogElement>(null);
  const [phase, show] = useState<Phase>("loading");
  const [scores, setScores] = useState<Scores | null>(null);
  const [suggestion, suggest] = useState("");
  const finish = useRef<(() => void) | null>(null);
  const [words, setWords] = useState<string[]>([]);
  // The source strip is scoped to this camera session and the current draft.
  if (words.length && (!sessionOpen || !message.trim())) setWords([]);
  const interrupt = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!active) interrupt.current?.();
  }, [active]);
  const [retry, attempt] = useState(0);
  function insert(word: string, manual = false) {
    if (!active || document.hidden || document.querySelector("dialog[open]"))
      return;
    suggest("");
    const next = insertDraft(message, word);
    if (next === null) {
      show("full");
      return;
    }
    edit(next);
    if (manual) {
      setScores(null);
      show("manual");
      return;
    }
    setWords((previous) => [...previous.slice(-11), word]);
    show("added");
  }
  const add = useEffectEvent(insert);
  useEffect(() => {
    if (!sessionOpen) return;
    const gate = new IsolatedSigns(contract);
    let worker: Worker | undefined,
      pending: "preview" | "final" | null = null,
      deferred: Final | null = null,
      reviewOnly = false,
      discard = false,
      missing = false,
      stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    function stop() {
      stopped = true;
      deferred = null;
      clearTimeout(timer);
      receiver.current = null;
      interrupt.current = null;
      finish.current = null;
      worker?.terminate();
      gate.reset();
    }
    function fail() {
      if (!stopped) {
        stop();
        setScores(null);
        show("failure");
      }
    }
    function send(samples: Float32Array[], kind: "preview" | "final") {
      pending = kind;
      timer = setTimeout(fail, 8000);
      worker!.postMessage(
        { samples },
        samples.map((s) => s.buffer),
      );
    }
    function handle(segment: Segment | null) {
      if (!segment || stopped) return;
      if (typeof segment === "string") {
        // Unlocking after a manual end must not hide the review buttons.
        if (segment === "ready") {
          show((phase) => (phase === "release" ? "ready" : phase));
          return;
        }
        if (pending === "preview") discard = true;
        if (segment !== "short") setScores(null);
        suggest("");
        show(segment);
        return;
      }
      show("checking");
      if (pending === "preview") {
        // Discard the prefix result and run the completed sign next. No queue
        // of camera frames or extra preview jobs is kept.
        deferred = segment;
        return;
      }
      reviewOnly = segment.reviewOnly;
      send(segment.samples, "final");
    }
    function begin() {
      show("loading");

      try {
        worker = new Worker("/uzsl-worker.js");
        timer = setTimeout(fail, 90000);
        worker.onerror = fail;
        worker.onmessage = ({
          data,
        }: {
          data: { ready?: boolean; outputs?: Output[] };
        }) => {
          if (stopped) return;
          clearTimeout(timer);
          if (data.ready) {
            show("ready");
            // Retain the loaded model on pause, never a partial gesture or an
            // outstanding prediction. Drain a stale reply before new inference.
            interrupt.current = () => {
              missing = false;
              gate.reset();
              if (pending) discard = true;
              deferred = null;
              setScores(null);
              suggest("");
              show("ready");
            };
            finish.current = () => {
              if (pending !== "final" && !deferred && !document.hidden)
                handle(gate.complete());
            };
            receiver.current = (time, hands, aspect, anchors) => {
              if (document.hidden || document.querySelector("dialog[open]")) {
                interrupt.current?.();
                return;
              }
              if (stopped || pending === "final" || deferred) return;
              const row = contextual
                ? packContext(hands, aspect, anchors)
                : packHands(hands, aspect);
              if (!row) {
                if (missing) return;
                // Lost references cannot serve as the neutral end of a sign.
                interrupt.current?.();
                missing = true;
                show("framing");
                return;
              }
              if (missing) {
                missing = false;
                show("ready");
              }
              handle(gate.push(time, row));
              if (!pending) {
                const prefix = gate.preview(time);
                if (prefix) send([prefix], "preview");
              }
            };
          } else if (pending && data.outputs) {
            const live = pending === "preview";
            pending = null;
            const ignore = discard;
            discard = false;
            if (document.hidden || document.querySelector("dialog[open]")) {
              interrupt.current?.();
              return;
            }
            if (deferred) {
              const completed = deferred;
              deferred = null;
              handle(completed);
              return;
            }
            if (ignore) return;
            if (data.outputs.length !== (live ? 1 : contract.stable))
              return fail();
            const items = rankTitles(data.outputs, contract);
            if (!items.length) return fail();
            setScores({ live, items });
            if (live) return;
            const result = resolveTitle(data.outputs, contract, reviewOnly);
            if (!result) show("unknown");
            else if ("word" in result) add(result.word);
            else {
              suggest(result.suggestion);
              show("suggestion");
            }
          } else fail();
        };
        worker.postMessage({ load: contract });
      } catch {
        fail();
      }
    }
    begin();
    return stop;
  }, [sessionOpen, receiver, retry, contract, contextual]);

  return (
    <>
      {active && (
        <ScorePanel
          contextual={contextual}
          t={t}
          phase={phase}
          scores={scores}
        />
      )}
      <div className="uzsl">
        <div className="prediction flex items-center">
          <span className="tile">
            <Languages size={21} />
          </span>
          <div className="pose-info" role="status">
            <h2>
              {active && phase === "added" && words.length ? (
                <span lang="uz">{words.at(-1)}</span>
              ) : contextual ? (
                t.contextTitle
              ) : (
                "UzSL · Beta"
              )}
            </h2>
            <div className="model" data-phase={active ? phase : "off"}>
              {!active
                ? t.noModel
                : phase === "full"
                  ? t.tooLong
                  : t.uzslStatus[phase]}
            </div>
          </div>
          <button
            className="test uz-list"
            aria-haspopup="dialog"
            onClick={() => {
              interrupt.current?.();
              list.current?.showModal();
            }}
          >
            <BookOpen size={16} />
            {contract.labels.length - 1} {t.uzWords}
          </button>
        </div>
        {active && phase === "collecting" && (
          <div className="uz-review">
            <button className="test" onClick={() => finish.current?.()}>
              {t.uzFinish}
            </button>
          </div>
        )}
        {active && (phase === "interrupted" || phase === "release") && (
          <div className="uz-review">
            <button className="test" onClick={() => interrupt.current?.()}>
              {t.uzReset}
            </button>
          </div>
        )}
        {active && phase === "suggestion" && suggestion && (
          <div className="uz-review">
            <strong lang="uz">{suggestion}</strong>
            <button className="primary" onClick={() => insert(suggestion)}>
              {t.uzAccept}
            </button>
            <button
              className="test"
              onClick={() => {
                suggest("");
                setScores(null);
                show("ready");
              }}
            >
              {t.uzDismiss}
            </button>
          </div>
        )}
        {active &&
          phase === "unknown" &&
          scores &&
          !scores.live &&
          scores.items[0]?.id > 0 &&
          scores.items[0].score >= 0.2 && (
            <div className="uz-review uz-manual">
              <span>{t.uzChoose}</span>
              {scores.items
                .filter((item) => item.id && item.score >= 0.05)
                .map(({ id }) => (
                  <button
                    key={id}
                    className="test"
                    lang="uz"
                    onClick={() => insert(contract.labels[id], true)}
                  >
                    {contract.labels[id]}
                  </button>
                ))}
            </div>
          )}
        {words.length > 0 && (
          <div className="uz-source">
            <span>{t.uzSource}</span>
            <ol lang="uz">
              {words.map((word, i) => (
                <li key={i}>{word}</li>
              ))}
            </ol>
          </div>
        )}
        <div className="uz-instructions">
          {t.uzInstruction}
          {active && phase === "failure" && (
            <button className="test" onClick={() => attempt((n) => n + 1)}>
              {t.uzRetry}
            </button>
          )}
        </div>
        <dialog className="uz-dialog" ref={list} aria-labelledby="uz-title">
          <div className="row">
            <h2 id="uz-title">SHAROIT PLYUS · UzSL</h2>
            <button
              className="icon ml-auto"
              aria-label={t.close}
              onClick={() => list.current?.close()}
            >
              <X size={20} />
            </button>
          </div>
          <p>{t.uzInfo}</p>
          <div className="uz-words">
            {contract.labels.slice(1).map((word, i) => (
              <a
                key={word}
                href={
                  "https://imo-ishora.uz/dictionary/" + contract.paths[i + 1]
                }
                lang="uz"
                target="_blank"
                rel="noreferrer noopener"
              >
                {word}
                <ExternalLink size={14} />
              </a>
            ))}
          </div>
          <p>SHAROIT PLYUS · imo-ishora.uz</p>
        </dialog>
      </div>
    </>
  );
}
