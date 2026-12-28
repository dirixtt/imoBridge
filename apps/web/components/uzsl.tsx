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
  resolveTitle,
  type Segment,
  IsolatedSigns,
  packHands,
  type Output,
} from "@bridge/recognition/live";
import contract from "@bridge/recognition/uzsl-model.json";
import type { Point } from "@bridge/recognition";
import type { Words } from "@/locales";

export type Observe = (time: number, hands: Point[][], aspect: number) => void;
type Phase =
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
  | "added";
export function Uzsl({
  t,
  active,
  sessionOpen,
  receiver,
  message,
  edit,
}: {
  t: Words;
  active: boolean;
  sessionOpen: boolean;
  receiver: RefObject<Observe | null>;
  message: string;
  edit: (s: string) => void;
}) {
  const list = useRef<HTMLDialogElement>(null);
  const [phase, show] = useState<Phase>("loading");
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
  function insert(word: string) {
    if (!active || document.hidden || document.querySelector("dialog[open]"))
      return;
    suggest("");
    const next = insertDraft(message, word);
    if (next === null) {
      show("full");
      return;
    }
    edit(next);
    setWords((previous) => [...previous.slice(-11), word]);
    show("added");
  }
  const add = useEffectEvent(insert);
  useEffect(() => {
    if (!sessionOpen) return;
    const gate = new IsolatedSigns(contract);
    let worker: Worker | undefined,
      pending = false,
      reviewOnly = false,
      discard = false,
      stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    function stop() {
      stopped = true;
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
        show("failure");
      }
    }
    function handle(segment: Segment | null) {
      if (!segment || stopped || pending) return;
      if (typeof segment === "string") {
        // Unlocking after a manual end must not hide the review buttons.
        if (segment === "ready") {
          show((phase) => (phase === "release" ? "ready" : phase));
          return;
        }
        suggest("");
        show(segment);
        return;
      }
      pending = true;
      reviewOnly = segment.reviewOnly;
      show("checking");
      timer = setTimeout(fail, 8000);
      worker!.postMessage(
        { samples: segment.samples },
        segment.samples.map((s) => s.buffer),
      );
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
              gate.reset();
              if (pending) discard = true;
              suggest("");
              show("ready");
            };
            finish.current = () => {
              if (!pending && !document.hidden) handle(gate.complete());
            };
            receiver.current = (time, hands, aspect) => {
              if (document.hidden || document.querySelector("dialog[open]")) {
                interrupt.current?.();
                return;
              }
              if (stopped || pending) return;
              handle(gate.push(time, packHands(hands, aspect)));
            };
          } else if (pending && data.outputs) {
            pending = false;
            if (discard) {
              discard = false;
              return;
            }
            if (document.hidden || document.querySelector("dialog[open]")) {
              interrupt.current?.();
              return;
            }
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
  }, [sessionOpen, receiver, retry]);

  return (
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
              show("ready");
            }}
          >
            {t.uzDismiss}
          </button>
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
              href={"https://imo-ishora.uz/dictionary/" + contract.paths[i + 1]}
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
  );
}
