import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { BookOpen, ExternalLink, Undo2, X } from "lucide-react";
import { insertDraft } from "@bridge/dictation/session";
import {
  rankWords,
  type Candidate,
  resolveTitle,
  type Segment,
  IsolatedSigns,
  packHands,
  type Output,
} from "@bridge/recognition/live";
import { RollingSigns } from "@bridge/recognition/stream";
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
// The text around the latest word, so it can be swapped or taken back without
// touching anything the user typed afterwards.
type Latest = {
  word?: string;
  before: string;
  after: string;
  options: string[];
};
type Final = Extract<Segment, { samples: Float32Array[] }>;

type Failure = keyof Words["uzslFailure"];
function ScorePanel({ t, scores }: { t: Words; scores: Scores }) {
  const { items, live } = scores;
  if (!items.length) return null;
  const header = live ? t.uzLiveScores : t.uzFinalScores;
  return (
    <section className="uz-scores" aria-label={t.uzScores}>
      <div className="uz-score-head">
        <strong>{header}</strong>
        <span>SHAROIT PLYUS</span>
      </div>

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
    </section>
  );
}

// One dictionary example per word leaves real signs below the automatic
// threshold. Offer the closest titles, but none the model rules out.
const offered = ({ id, score }: Candidate) => id > 0 && score >= 0.02;
export function Uzsl({
  useHands,
  continuous,
  contextual,
  diagnostics,
  t,
  active,
  sessionOpen,
  onInference,
  receiver,
  message,
  edit,
}: {
  useHands: () => void;
  t: Words;
  contextual: boolean;
  diagnostics: boolean;
  continuous: boolean;
  active: boolean;
  sessionOpen: boolean;
  onInference: (ms: number) => void;
  receiver: RefObject<Observe | null>;
  message: string;
  edit: (s: string) => void;
}) {
  const contract = contextual ? contextModel : baseline;
  const list = useRef<HTMLDialogElement>(null);
  const [failure, setFailure] = useState<Failure>("runtime");
  const [phase, show] = useState<Phase>("loading");
  const [scores, setScores] = useState<Scores | null>(null);
  const [latest, setLatest] = useState<Latest | null>(null);
  const restart = useRef<(() => void) | null>(null);
  const finish = useRef<(() => void) | null>(null);
  const interrupt = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!active) interrupt.current?.();
  }, [active]);
  const [retry, attempt] = useState(0);
  // Every recognized word goes straight into the draft. An uncertain one keeps
  // its own status, and the alternatives stay one tap away.
  function insert(word: string, certain: boolean, options: string[]) {
    if (!active || document.hidden || document.querySelector("dialog[open]"))
      return;
    const next = insertDraft(message, word);
    if (next === null) {
      setLatest(null);
      show("full");
      return;
    }
    edit(next);
    setLatest({ word, before: message, after: next, options });
    show(certain ? "added" : "suggestion");
  }
  const current =
    latest && (!latest.word || latest.after === message) ? latest : null;
  function choose(word: string) {
    if (!active || !current) return;
    const before = current.word ? current.before : message;
    const next = insertDraft(before, word);
    if (next === null) return show("full");
    edit(next);
    const options = current.options.filter((item) => item !== word);
    if (current.word) options.unshift(current.word);
    setLatest({ word, before, after: next, options });
    show("manual");
  }
  function takeBack() {
    if (!current?.word) return;
    edit(current.before);
    setLatest(null);
    setScores(null);
    show("ready");
  }
  const add = useEffectEvent(insert);
  const recordInference = useEffectEvent(onInference);
  useEffect(() => {
    if (!sessionOpen) return;
    const gate = new IsolatedSigns(contract);
    // One performance is enough. The former phase model was fitted on clips
    // that repeat each sign and rejected a single one as a fragment.
    const stream = continuous ? new RollingSigns(contract) : null;
    let job: ReturnType<RollingSigns["next"]>;
    // At most one classifier request can be outstanding. Only measure the
    // worker round trip, never startup, the signing interval or user review.
    let sentAt: number | undefined;
    function pump() {
      if (!stream || job || stopped) return;
      job = stream.next();
      if (!job) return;
      timer = setTimeout(fail, 8000);
      sentAt = performance.now();
      worker!.postMessage(
        { samples: job.samples },
        job.samples.map((row) => row.buffer),
      );
    }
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
      restart.current = null;
      stream?.reset();
      job = undefined;
      worker?.terminate();
      gate.reset();
    }
    function fail(stage: Failure = "inference") {
      if (!stopped) {
        stop();
        setLatest(null);
        setScores(null);
        setFailure(stage);
        show("failure");
      }
    }
    function send(samples: Float32Array[], kind: "preview" | "final") {
      pending = kind;
      timer = setTimeout(fail, 8000);
      sentAt = performance.now();
      worker!.postMessage(
        { samples },
        samples.map((s) => s.buffer),
      );
    }
    function handle(segment: Segment | null) {
      if (!segment || stopped) return;
      if (typeof segment === "string") {
        // Unlocking after a manual end must not hide the result.
        if (segment === "ready") {
          show((phase) => (phase === "release" ? "ready" : phase));
          return;
        }
        if (pending === "preview") discard = true;
        if (segment !== "short") setScores(null);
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
    // A failed runtime import is cached inside its worker. Replace that worker
    // once during startup, within the original deadline. Never replay a sign
    // or retry a rejected model contract here.
    const deadline = performance.now() + 90000;
    function begin(secondAttempt = false) {
      if (stopped) return;
      show("loading");

      try {
        const current = new Worker("/uzsl-worker.js");
        worker = current;
        let initialized = false;
        function runtimeError() {
          if (stopped || current !== worker) return;
          if (initialized) return fail("inference");
          if (secondAttempt || performance.now() + 500 >= deadline)
            return fail("runtime");
          clearTimeout(timer);
          current.terminate();
          worker = undefined;
          timer = setTimeout(() => begin(true), 500);
        }
        timer = setTimeout(() => fail("runtime"), deadline - performance.now());
        worker.onerror = (event) => {
          event.preventDefault();
          runtimeError();
        };
        worker.onmessage = ({
          data,
        }: {
          data: {
            ready?: boolean;
            failed?: boolean;
            stage?: Failure;
            outputs?: Output[];
          };
        }) => {
          if (stopped || current !== worker) return;
          clearTimeout(timer);
          if (data.failed && data.stage === "runtime") return runtimeError();
          if (data.failed) return fail(data.stage ?? "model");
          if (data.outputs && sentAt !== undefined && (job || pending)) {
            recordInference(performance.now() - sentAt);
            sentAt = undefined;
          }
          if (data.ready) {
            initialized = true;
            show("ready");
            // Retain the loaded model on pause, never a partial gesture or an
            // outstanding prediction. Drain a stale reply before new inference.
            restart.current = () => {
              stream?.reset();
              setScores(null);
              show("ready");
            };
            interrupt.current = () => {
              sentAt = undefined;
              stream?.reset();
              missing = false;
              gate.reset();
              if (pending) discard = true;
              deferred = null;
              setScores(null);
              setLatest(null);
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
                if (stream) {
                  stream.interrupt();
                  setScores(null);
                } else interrupt.current?.();
                missing = true;
                show("framing");
                return;
              }
              if (missing) {
                missing = false;
                show("ready");
              }
              if (stream) {
                const phase = stream.push(time, row);
                if (phase) {
                  setScores(null);
                  show(phase);
                }
                pump();
                return;
              }
              handle(gate.push(time, row));
              if (!pending) {
                const prefix = gate.preview(time);
                if (prefix) send([prefix], "preview");
              }
            };
          } else if (stream && job && data.outputs) {
            const completed = job;
            job = undefined;
            if (document.hidden || document.querySelector("dialog[open]")) {
              interrupt.current?.();
              return;
            }
            try {
              const result = completed.finish(data.outputs);
              if (result) {
                setScores({ live: true, items: result.scores });
                if (result.title) add(result.title, false, []);
              }
              pump();
            } catch {
              fail();
            }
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
            const { items, title } = rankWords(data.outputs, contract);
            if (!items.length) return fail();
            setScores({ live, items });
            if (live) return;
            const result = resolveTitle(data.outputs, contract, reviewOnly);
            const word =
              result && "word" in result
                ? result.word
                : (result?.suggestion ?? title);
            const options = items
              .filter(offered)
              .map(({ id }) => contract.labels[id])
              .filter((label) => label !== word);
            if (word) return add(word, !!result && "word" in result, options);
            setLatest({ before: "", after: "", options });
            show("unknown");
          } else fail();
        };
        worker.postMessage({
          load: contract,
          contextual,
        });
      } catch {
        fail("runtime");
      }
    }
    begin();
    return stop;
  }, [sessionOpen, receiver, retry, contract, contextual, continuous]);

  return (
    <>
      {diagnostics && active && scores && <ScorePanel t={t} scores={scores} />}
      <div className="uzsl">
        <div className="caption">
          <div className="caption-text" role="status">
            {active && current?.word ? (
              <strong key={current.after} lang="uz">
                {current.word}
              </strong>
            ) : active ? null : (
              <strong>UzSL</strong>
            )}
            <div className="model" data-phase={active ? phase : "off"}>
              {!active
                ? null
                : phase === "failure"
                  ? t.uzslFailure[failure]
                  : phase === "full"
                    ? t.tooLong
                    : continuous && phase === "ready"
                      ? t.streamReady
                      : t.uzslStatus[phase]}
            </div>
          </div>
          {active && current?.word && (
            <button
              className="caption-button uz-remove"
              aria-label={t.uzRemove}
              onClick={takeBack}
            >
              <Undo2 size={17} aria-hidden="true" />
              <span>{t.uzRemove}</span>
            </button>
          )}
          <button
            className="caption-button uz-list"
            aria-haspopup="dialog"
            onClick={() => {
              interrupt.current?.();
              list.current?.showModal();
            }}
          >
            <BookOpen size={17} aria-hidden="true" />
            {contract.labels.length - 1} {t.uzWords}
          </button>
        </div>
        <div className="uz-actions">
          {active && current && current.options.length > 0 && (
            <div className="uz-review uz-manual">
              <span>{current.word ? t.uzReplace : t.uzChoose}</span>
              {current.options.map((word) => (
                <button
                  key={word}
                  className="test"
                  lang="uz"
                  onClick={() => choose(word)}
                >
                  {word}
                </button>
              ))}
            </div>
          )}
          {active && !continuous && phase === "collecting" && (
            <div className="uz-review uz-late">
              <button className="test" onClick={() => finish.current?.()}>
                {t.uzFinish}
              </button>
            </div>
          )}
          {active && continuous && latest?.word && phase !== "failure" && (
            <div className="uz-review">
              <button
                className="test stream-repeat"
                onClick={() => restart.current?.()}
              >
                {t.streamRepeat}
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
        </div>
        {active && phase === "failure" && (
          <div className="uz-review">
            <button className="test" onClick={() => attempt((n) => n + 1)}>
              {t.uzRetry}
            </button>
            {contextual && failure === "context" && (
              <button className="test use-hands" onClick={useHands}>
                {t.useHands}
              </button>
            )}
          </div>
        )}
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
