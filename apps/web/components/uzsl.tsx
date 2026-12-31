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
import { motionIssue, type MotionIssue } from "@bridge/recognition/phases";
import boundary from "@bridge/recognition/uzsl-starts.json";
import phases from "@bridge/recognition/uzsl-phases.json";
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
  | MotionIssue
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

const reviewLimit = 8;
export function Uzsl({
  useHands,
  useSingle,
  continuous,
  contextual,
  t,
  active,
  sessionOpen,
  onInference,
  receiver,
  message,
  edit,
}: {
  useHands: () => void;
  useSingle: () => void;
  t: Words;
  contextual: boolean;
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
  const [suggestion, suggest] = useState("");
  const [proposals, setProposals] = useState<string[]>([]);
  const queue = useRef<string[]>([]);
  function replaceQueue(next: string[]) {
    queue.current = next;
    setProposals(next);
  }
  const restart = useRef<(() => void) | null>(null);
  function confirm() {
    if (
      !active ||
      document.hidden ||
      document.querySelector("dialog[open]") ||
      !proposals.length
    )
      return;
    const next = insertDraft(message, proposals.join(" "));
    if (next === null) {
      show("full");
      return;
    }
    edit(next);
    setWords((previous) => [...previous, ...proposals].slice(-12));
    replaceQueue(queue.current.slice(proposals.length));
    show("added");
  }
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
  const recordInference = useEffectEvent(onInference);
  useEffect(() => {
    if (!sessionOpen) return;
    const gate = new IsolatedSigns(contract);
    const stream = continuous
      ? new RollingSigns(contract, phases.rollingMargin, boundary)
      : null;
    let job: ReturnType<RollingSigns["next"]>;
    // At most one classifier request can be outstanding. Only measure the
    // worker round trip, never startup, the signing interval or user review.
    let sentAt: number | undefined;
    function pump() {
      if (!stream || job || stopped || queue.current.length >= reviewLimit)
        return;
      job = stream.next();
      if (!job) return;
      timer = setTimeout(fail, 8000);
      sentAt = performance.now();
      worker!.postMessage(
        { samples: job.samples, order: job.order, trace: job.trace },
        [
          ...job.samples.map((row) => row.buffer),
          ...(job.order ? [job.order.buffer] : []),
          ...(job.trace ? [job.trace.buffer] : []),
        ],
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
        replaceQueue([]);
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
        { samples, order: kind === "final" ? samples[0] : undefined },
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
            order?: number[];
            starts?: number[];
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
              if (queue.current.length) replaceQueue([]);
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
                if (queue.current.length >= reviewLimit) return;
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
              const result = completed.finish(
                data.outputs,
                data.order,
                data.starts,
              );
              if (result) {
                setScores({ live: true, items: result.scores });
                if (result.issue) show(result.issue);
                else if (result.title) {
                  replaceQueue([...queue.current, result.title]);
                  show("suggestion");
                  if (queue.current.length >= reviewLimit) stream.interrupt();
                }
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
            const items = rankTitles(data.outputs, contract);
            if (!items.length) return fail();
            setScores({ live, items });
            if (live) return;
            const result = resolveTitle(data.outputs, contract, reviewOnly);
            if (!result) return show("unknown");
            try {
              const issue = motionIssue(
                items[0].id,
                data.order,
                contract.labels.length,
                phases.margin,
              );
              if (issue) return show(issue);
            } catch {
              return fail();
            }
            if ("word" in result) add(result.word);
            else {
              suggest(result.suggestion);
              show("suggestion");
            }
          } else fail();
        };
        worker.postMessage({
          load: contract,
          contextual,
          phases,
          boundary: continuous ? boundary : undefined,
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
      {active &&
        continuous &&
        (proposals.length > 0 || words.length > 0) &&
        phase !== "failure" &&
        phase !== "loading" && (
          <div className="stream-review">
            <div className="flex items-center justify-between">
              <strong>{t.streamReview}</strong>
              <button
                className="test"
                onClick={() => restart.current?.()}
                disabled={proposals.length >= reviewLimit}
              >
                {t.streamRepeat}
              </button>
            </div>
            <div aria-live="polite">
              {proposals.length > 0 && (
                <ol>
                  {proposals.map((word, i) => (
                    <li key={i}>
                      <button
                        type="button"
                        aria-label={t.streamRemove + " " + word}
                        onClick={() => {
                          replaceQueue(queue.current.filter((_, j) => j !== i));
                          if (!queue.current.length && phase === "suggestion")
                            show("ready");
                        }}
                      >
                        <span lang="uz">{word}</span>
                        <X size={15} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {proposals.length >= reviewLimit && <p>{t.streamLimit}</p>}
            </div>
            {proposals.length > 0 && (
              <div className="uz-review">
                <button className="primary" onClick={confirm}>
                  {t.uzAccept}
                </button>
                <button
                  className="test"
                  onClick={() => {
                    replaceQueue([]);
                    restart.current?.();
                  }}
                >
                  {t.clear}
                </button>
              </div>
            )}
          </div>
        )}
      {active && scores && <ScorePanel t={t} scores={scores} />}
      <div className="uzsl">
        <div className="prediction flex items-center">
          <span className="tile">
            <Languages size={21} />
          </span>
          <div className="pose-info" role="status">
            <h2>
              {active && phase === "added" && words.length ? (
                <span lang="uz">{words.at(-1)}</span>
              ) : (
                "UzSL · Beta"
              )}
            </h2>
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
        {!continuous && active && phase === "collecting" && (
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
        {!continuous && active && phase === "suggestion" && suggestion && (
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
        {active && phase === "failure" && (
          <div className="uz-review">
            <button className="test" onClick={() => attempt((n) => n + 1)}>
              {t.uzRetry}
            </button>
            {continuous && failure === "boundary" && (
              <button className="test use-single" onClick={useSingle}>
                {t.useSingle}
              </button>
            )}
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
