import { useRef, useState, useEffect } from "react";
import { Check, ChevronDown, Mic, Square, X } from "lucide-react";
import {
  empty,
  insertDraft,
  Session,
  type Locale,
} from "@bridge/dictation/session";
import { languages, type Words } from "@/locales";

export function useDictation() {
  const [draft, show] = useState(empty);
  const [language, setLanguage] = useState<Locale>("uz");
  const current = useRef<Session | null>(null);
  const active = [
    "preparingMic",
    "allowMic",
    "listening",
    "finishing",
  ].includes(draft.phase);
  function clear() {
    current.current?.cancel();
    current.current = null;
    show(empty);
  }
  function start() {
    clear();
    current.current = new Session(show);
    void current.current.start(language);
  }
  useEffect(() => {
    function cancelHidden() {
      if (document.hidden && active) clear();
    }
    document.addEventListener("visibilitychange", cancelHidden);
    window.addEventListener("pagehide", clear);
    return () => {
      document.removeEventListener("visibilitychange", cancelHidden);
      window.removeEventListener("pagehide", clear);
    };
  }, [active]);
  useEffect(() => () => current.current?.cancel(), []);
  return {
    draft,
    language,
    setLanguage,
    active,
    clear,
    start,
    stop: () => current.current?.stop(),
    revise: (text: string) => show({ ...draft, text }),
  };
}

type Props = {
  t: Words;
  mic: ReturnType<typeof useDictation>;
  message: string;
  edit: (text: string) => void;
  disabled: boolean;
};
export function Dictation({ t, mic, message, edit, disabled }: Props) {
  const {
    draft: { phase, text, partial },
    language,
    setLanguage,
    active,
  } = mic;
  const live = phase === "listening";
  const review = phase === "review";
  const combined = insertDraft(message, text);
  return (
    <>
      <div className="dictation-bar">
        {phase === "idle" ? (
          <div className="dictate-menu">
            <button
              className="dictate"
              disabled={disabled}
              title={t.micHint}
              onClick={mic.start}
            >
              <Mic size={16} />
              {t.dictate}
            </button>
            <label className="mic-language">
              {languages[language]}
              <ChevronDown size={14} />
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as Locale)}
                aria-label={t.micLanguage}
              >
                {Object.entries(languages).map(([code, name]) => (
                  <option value={code} key={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <div className="mic-status" role="status">
            {live && <i />}
            <span>{t[phase]}</span>
            {live && (
              <button className="mic-stop" onClick={mic.stop}>
                <Square size={12} fill="currentColor" />
                {t.micFinish}
              </button>
            )}
            <button
              className="icon"
              aria-label={t.cancel}
              title={t.cancel}
              onClick={mic.clear}
            >
              <X size={18} />
            </button>
          </div>
        )}
        <span className={message.length < 400 ? "count" : "count near"}>
          {message.length} / 500
        </span>
      </div>
      {review ? (
        <div className="transcript">
          <textarea
            aria-label={t.review}
            lang={language}
            value={text}
            onChange={(event) => mic.revise(event.target.value)}
            rows={2}
            spellCheck={false}
          />
          {combined === null && <p role="alert">{t.tooLong}</p>}
          <button
            className="test"
            disabled={combined === null || !text.trim()}
            onClick={() => {
              if (combined !== null) {
                edit(combined);
                mic.clear();
              }
            }}
          >
            <Check size={16} />
            {t.insert}
          </button>
        </div>
      ) : active && (text || partial) ? (
        <p className="transcript" lang={language}>
          {text} <em>{partial}</em>
        </p>
      ) : null}
    </>
  );
}
