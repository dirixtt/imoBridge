import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Sparkles, Undo2, X } from "lucide-react";
import { insertDraft } from "@bridge/dictation/session";
import type { Words } from "@/locales";

// Only the permission is remembered, never a word of the message.
const key = "imobridge.sentences";
const pauseMs = 2500;
type Attempt = {
  source: string;
  phase: "busy" | "ready" | "failed" | "closed";
  sentences: string[];
};

// Signs arrive as dictionary words. After a pause this offers whole sentences,
// and nothing changes until the person picks one.
export function useSentence(message: string, edit: (text: string) => void) {
  const [available, allow] = useState(false);
  const [auto, setAuto] = useState(false);
  const [signed, mark] = useState("");
  const [settled, settle] = useState("");
  const [replaced, replace] = useState<{ text: string; kept: string } | null>(
    null,
  );
  const [attempt, show] = useState<Attempt | null>(null);
  const request = useRef<AbortController | null>(null);
  const consent = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const status = new AbortController();
    fetch("/api/sentence", { signal: status.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((value) => {
        allow(value?.ready === true);
        try {
          setAuto(localStorage.getItem(key) === "1");
        } catch {}
      })
      .catch(() => {});
    return () => status.abort();
  }, []);

  // Sentences chosen earlier stay as they are. Only later words are sent.
  const kept = settled && message.startsWith(settled) ? settled : "";
  const words = message.slice(kept.length).trim();
  const possible = available && /\S\s+\S/.test(words);
  const current = attempt?.source === message ? attempt : null;

  function permit(value: boolean) {
    setAuto(value);
    try {
      if (value) localStorage.setItem(key, "1");
      else localStorage.removeItem(key);
    } catch {}
  }
  async function ask() {
    request.current?.abort();
    const job = (request.current = new AbortController());
    const source = message;
    show({ source, phase: "busy", sentences: [] });
    try {
      const response = await fetch("/api/sentence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: words }),
        signal: job.signal,
      });
      if (!response.ok) throw Error();
      const { sentences } = (await response.json()) as { sentences: string[] };
      if (job.signal.aborted) return;
      show({ source, phase: "ready", sentences });
    } catch {
      if (!job.signal.aborted) show({ source, phase: "failed", sentences: [] });
    }
  }
  // A new word makes the running request useless.
  useEffect(() => () => request.current?.abort(), [message]);
  const suggest = useEffectEvent(() => {
    if (!document.hidden && !document.querySelector("dialog[open]")) void ask();
  });
  const waiting = auto && possible && message === signed && !current;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => suggest(), pauseMs);
    return () => clearTimeout(timer);
  }, [waiting, message]);

  return {
    available,
    consent,
    auto,
    permit,
    mark,
    ask,
    possible: possible && message !== settled,
    current,
    fits: (sentence: string) => insertDraft(kept, sentence) !== null,
    choose(sentence: string) {
      const next = insertDraft(kept, sentence);
      if (next === null) return;
      mark("");
      settle(next);
      replace({ text: message, kept });
      edit(next);
    },
    // Until the next change, one tap brings the words back.
    replaced: !!replaced && message === settled,
    restore() {
      if (!replaced) return;
      settle(replaced.kept);
      replace(null);
      edit(replaced.text);
    },
    close: () => show({ source: message, phase: "closed", sentences: [] }),
  };
}

export function Sentence({
  t,
  sentence,
}: {
  t: Words;
  sentence: ReturnType<typeof useSentence>;
}) {
  const { current, possible, auto, ask, consent } = sentence;
  const phase = current?.phase;
  return (
    <>
      {sentence.replaced && (
        <div className="sentence">
          <button className="test" onClick={sentence.restore}>
            <Undo2 size={17} aria-hidden="true" />
            {t.senBack}
          </button>
        </div>
      )}
      {possible && (
        <div className="sentence">
          {phase === "ready" && current!.sentences.length > 0 ? (
            <>
              <div className="sentence-head">
                <span role="status">{t.senPick}</span>
                <button
                  className="icon"
                  aria-label={t.close}
                  title={t.close}
                  onClick={sentence.close}
                >
                  <X size={18} />
                </button>
              </div>
              {current!.sentences.map((line) => (
                <button
                  key={line}
                  className="sentence-option"
                  lang="uz"
                  disabled={!sentence.fits(line)}
                  title={sentence.fits(line) ? undefined : t.tooLong}
                  onClick={() => sentence.choose(line)}
                >
                  {line}
                </button>
              ))}
            </>
          ) : (
            <>
              {(phase === "ready" || phase === "failed") && (
                <p role="status">
                  {phase === "ready" ? t.senNone : t.senError}
                </p>
              )}
              <button
                className="test"
                disabled={phase === "busy"}
                aria-haspopup={auto ? undefined : "dialog"}
                onClick={() =>
                  auto ? void ask() : consent.current?.showModal()
                }
              >
                <Sparkles size={17} aria-hidden="true" />
                <span aria-live="polite">
                  {phase === "busy" ? t.senBusy : t.senMake}
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}

export function SentenceConsent({
  t,
  sentence: { consent, permit, ask },
}: {
  t: Words;
  sentence: ReturnType<typeof useSentence>;
}) {
  return (
    <dialog ref={consent} aria-labelledby="sentence-title">
      <h2 id="sentence-title">{t.senAsk}</h2>
      <p>{t.senNote}</p>
      <p>{t.senCheck}</p>
      <div className="flex flex-wrap justify-end gap-3">
        <button className="secondary" onClick={() => consent.current?.close()}>
          {t.cancel}
        </button>
        <button
          className="primary"
          onClick={() => {
            consent.current?.close();
            permit(true);
            void ask();
          }}
        >
          {t.senAgree}
        </button>
      </div>
    </dialog>
  );
}
