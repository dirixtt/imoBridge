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
  agreedLabel,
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
  const [words, setWords] = useState<string[]>([]);
  // The source strip is scoped to this camera session and the current draft.
  if (words.length && (!sessionOpen || !message.trim())) setWords([]);
  const interrupt = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!active) interrupt.current?.();
  }, [active]);
  const [retry, attempt] = useState(0);
  const add = useEffectEvent((word: string) => {
    if (!active || document.hidden || document.querySelector("dialog[open]"))
      return;
    const next = insertDraft(message, word);
    if (next === null) {
      show("full");
      return;
    }
    edit(next);
    setWords((previous) => [...previous.slice(-11), word]);
    show("added");
  });
  useEffect(() => {
    if (!sessionOpen) return;
    const gate = new IsolatedSigns(contract);
    let worker: Worker | undefined,
      pending = false,
      discard = false,
      stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    function stop() {
      stopped = true;
      clearTimeout(timer);
      receiver.current = null;
      interrupt.current = null;
      worker?.terminate();
      gate.reset();
    }
    function fail() {
      if (!stopped) {
        stop();
        show("failure");
      }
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
              show("ready");
            };
            receiver.current = (time, hands, aspect) => {
              if (document.hidden || document.querySelector("dialog[open]")) {
                gate.reset();
                return;
              }
              if (stopped || pending) return;
              const segment = gate.push(time, packHands(hands, aspect));
              if (!segment) return;
              if (typeof segment === "string") {
                show(segment);
                return;
              }
              pending = true;
              show("checking");
              timer = setTimeout(fail, 8000);
              worker!.postMessage(
                { samples: segment },
                segment.map((s) => s.buffer),
              );
            };
          } else if (pending && data.outputs) {
            pending = false;
            if (discard) {
              discard = false;
              return;
            }
            const word = agreedLabel(data.outputs, contract);
            if (word && !document.querySelector("dialog[open]")) add(word);
            else show("unknown");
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
          onClick={() => list.current?.showModal()}
        >
          <BookOpen size={16} />
          {contract.labels.length - 1} {t.uzWords}
        </button>
      </div>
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
          <h2 id="uz-title">UzSL · Beta</h2>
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
