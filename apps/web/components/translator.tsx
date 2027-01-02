"use client";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import {
  SlidersHorizontal,
  Sparkles,
  Copy,
  Ellipsis,
  Check,
  AudioLines,
  BookOpen,
  BookMarked,
  ChevronDown,
  FileAudio,
  Globe,
  Play,
  ShieldCheck,
  Square,
  Trash2,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { translations, languages, type Language } from "@/locales";
import { azure, testTone } from "@bridge/audio/playback";
import { CallCheck, OutputSelect } from "./call-check";
import { useAudio } from "./use-audio";
import { Dictation, useDictation } from "./dictation";
import { Dictionary } from "./dictionary";
import { CameraSettings, defaults } from "./settings";
import { CameraPanel } from "./camera";
import { Sentence, SentenceConsent, useSentence } from "./sentence";

export function Translator({ speech: configured }: { speech: boolean }) {
  const [speech, allowSpeech] = useState(configured);
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_STATIC_DEMO) return;
    const request = new AbortController();
    fetch("/api/speech", { signal: request.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((status) => allowSpeech(status?.ready === true))
      .catch(() => {});
    return () => request.abort();
  }, []);
  const [dictionary, showDictionary] = useState(false);
  const [lang, setLang] = useState<Language>("uz");
  const t = translations[lang];
  const [history, setHistory] = useState([""]);
  const message = history.at(-1)!;
  const [sample, setSample] = useState<File | null>(null);
  const [badFile, setBadFile] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const [menu, showMenu] = useState(false);
  const settings = useRef<HTMLDialogElement>(null);
  const [options, change] = useState(defaults);
  const [configuring, configure] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [copied, copiedMessage] = useState("");
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => copiedMessage(""), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const help = useRef<HTMLDialogElement>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const audio = useAudio();
  const {
    player,
    mute,
    muted,
    blocked: outputBlocked,
    busy,
    supported,
    list,
    picker,
    status,
  } = audio;
  const mic = useDictation();
  const blocked = outputBlocked || mic.active;
  const guide = () => help.current?.showModal();
  function toggleMute() {
    if (mic.active) mic.clear();
    mute();
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      copiedMessage(message);
    } catch {
      editor.current?.focus();
      editor.current?.select();
      copiedMessage("");
    }
  }
  function importFile(event: ChangeEvent<HTMLInputElement>) {
    const clip = event.target.files?.[0];
    if (!clip) return;
    event.target.value = "";
    const valid =
      clip.size > 0 && clip.size <= 10485760 && clip.type.startsWith("audio/");
    setBadFile(!valid);
    if (valid) setSample(clip);
  }
  function edit(value: string) {
    setHistory((h) => [...h.slice(-99), value]);
  }
  const sentence = useSentence(message, edit);
  return (
    <div className="app">
      <header>
        <div className="brand">
          <svg
            width="40"
            height="40"
            viewBox="0 0 44 44"
            fill="none"
            aria-hidden="true"
          >
            <rect width="44" height="44" rx="13" fill="#2864f6" />
            <path
              d="M10 24v-4m6 9V15m6 19V10m6 18V16m6 9v-6"
              stroke="white"
              strokeWidth="3.6"
              strokeLinecap="round"
            />
          </svg>
          imo<span>Bridge</span>
        </div>
        <nav>
          <label className="language">
            <Globe size={18} />
            <span>{languages[lang]}</span>
            <ChevronDown size={15} />
            <select
              value={lang}
              aria-label={t.language}
              onChange={(event) => {
                const value = event.target.value as Language;
                setLang(value);
                document.documentElement.lang = value;
              }}
            >
              {Object.entries(languages).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            className="mute"
            aria-pressed={muted}
            onClick={toggleMute}
            aria-label={muted ? t.unmute : t.mute}
          >
            {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
            <span>{muted ? t.unmute : t.mute}</span>
          </button>
        </nav>
      </header>
      <button
        ref={more}
        className="more"
        aria-label={t.more}
        aria-expanded={menu}
        aria-controls="app-menu"
        onClick={() => showMenu(!menu)}
      >
        <Ellipsis size={24} />
      </button>
      {menu && <div className="scrim" onClick={() => showMenu(false)} />}
      <nav
        id="app-menu"
        className={menu ? "tabs open" : "tabs"}
        aria-label="imoBridge"
        onKeyDown={(event) => {
          if (menu && event.key === "Escape") {
            showMenu(false);
            more.current?.focus();
          }
        }}
        onClickCapture={(event) => {
          // A dialog returns focus to the control that stays on screen.
          const target = event.target as Element;
          if (menu && target.closest(".tabs > button")) {
            showMenu(false);
            more.current?.focus();
          }
        }}
      >
        <button
          className="dict-open"
          title={busy || mic.active ? t.dBusy : t.dOpen}
          aria-haspopup="dialog"
          disabled={busy || mic.active}
          onClick={() => showDictionary(true)}
        >
          <BookMarked size={22} />
          <span>{t.dOpen}</span>
        </button>
        <CallCheck audio={audio} t={t} micActive={mic.active} />
        <button className="open-guide" aria-haspopup="dialog" onClick={guide}>
          <BookOpen size={22} />
          <span>{t.guide}</span>
        </button>
        <button
          className="settings-open"
          aria-haspopup="dialog"
          disabled={busy || mic.active}
          onClick={() => {
            settings.current?.showModal();
            configure(true);
          }}
        >
          <SlidersHorizontal size={22} />
          <span>{t.settings}</span>
        </button>
      </nav>
      {dictionary && (
        <Dictionary
          lang={lang}
          message={message}
          edit={edit}
          close={() => showDictionary(false)}
        />
      )}
      <main>
        <h1 className="sr-only">{t.title}</h1>
        <CameraPanel
          options={options}
          change={change}
          t={t}
          message={message}
          edit={(value) => {
            edit(value);
            if (options.uzsl) sentence.mark(value);
          }}
        />
        <section className="editor">
          <div className="row">
            <h2>{t.message}</h2>
            <div className="ml-auto flex gap-1">
              <button
                className="icon"
                aria-label={t.undo}
                title={t.undo}
                disabled={history.length < 2}
                onClick={() => setHistory((h) => h.slice(0, -1))}
              >
                <Undo2 size={19} />
              </button>
              <button
                className="icon"
                aria-label={t.clear}
                title={t.clear}
                disabled={!message}
                onClick={() => edit("")}
              >
                <Trash2 size={18} />
              </button>
            </div>
          </div>
          <div className="entry">
            <textarea
              ref={editor}
              lang="uz"
              value={message}
              maxLength={500}
              placeholder={t.placeholder}
              onChange={(e) => edit(e.target.value)}
              aria-label={t.typed}
              spellCheck={false}
            />
            <Dictation
              t={t}
              mic={mic}
              message={message}
              edit={edit}
              disabled={muted || busy}
            />
          </div>
          <Sentence t={t} sentence={sentence} />
          <div className="flex gap-3">
            {!speech && (
              <button
                className="primary grow"
                disabled={!message.trim()}
                onClick={copy}
              >
                {message && copied === message ? (
                  <Check size={20} />
                ) : (
                  <Copy size={18} />
                )}
                <span aria-live="polite">
                  {message && copied === message ? t.copied : t.copy}
                </span>
              </button>
            )}
            <button
              className={speech ? "primary grow" : "secondary speech-disabled"}
              aria-label={t.speak}
              title={speech ? t.speak : t.noSpeech}
              disabled={blocked || !speech || !message.trim()}
              onClick={() => confirmation.current?.showModal()}
            >
              <Volume2 size={20} />
              {speech && t.speak}
            </button>
            {speech && (
              <button
                className="secondary stop"
                title={t.stop}
                aria-label={t.stop}
                disabled={!busy}
                onClick={() => player.stop()}
              >
                <Square size={17} fill="currentColor" />
              </button>
            )}
          </div>
          {!configuring &&
            (status === "removed" ||
              status === "speechError" ||
              status === "routeError" ||
              status === "failed") && (
              <div role="status" className="feedback">
                {t[status]}
              </div>
            )}
        </section>
      </main>
      <dialog
        ref={settings}
        className="settings-dialog"
        aria-labelledby="settings-title"
        onClose={() => {
          configure(false);
          if (busy) player.stop();
        }}
      >
        <div className="row settings-heading">
          <SlidersHorizontal size={21} />
          <h2 id="settings-title">{t.settings}</h2>
          <button
            className="icon ml-auto settings-close"
            aria-label={t.close}
            onClick={() => settings.current?.close()}
          >
            <X size={21} />
          </button>
        </div>
        <CameraSettings t={t} options={options} change={change} />
        {sentence.available && (
          <section className="sentence-settings">
            <div className="switches">
              <label>
                <Sparkles size={19} aria-hidden="true" />
                {t.senAuto}
                <input
                  type="checkbox"
                  role="switch"
                  checked={sentence.auto}
                  onChange={(event) => sentence.permit(event.target.checked)}
                />
              </label>
            </div>
            <p className="notice">{t.senNote}</p>
          </section>
        )}
        <section className="devices" aria-labelledby="output-title">
          <div className="row">
            <h3 id="output-title">{t.output}</h3>
            <button
              className="icon ml-auto stop"
              title={t.stop}
              aria-label={t.stop}
              disabled={!busy}
              onClick={() => player.stop()}
            >
              <Square size={17} fill="currentColor" />
            </button>
            <button
              className="icon"
              aria-pressed={muted}
              title={muted ? t.unmute : t.mute}
              aria-label={muted ? t.unmute : t.mute}
              onClick={toggleMute}
            >
              {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
            </button>
          </div>
          <div className="device-row flex gap-3">
            <OutputSelect audio={audio} t={t} />
            <button
              className="test"
              title={t.tone}
              disabled={blocked}
              onClick={() => void player.play(testTone)}
            >
              <AudioLines size={19} />
              {t.test}
            </button>
          </div>
          {!supported ? (
            <p className="notice">{t.fallback}</p>
          ) : !picker && !list.length ? (
            <p className="notice">{t.labels}</p>
          ) : null}
          <input
            type="file"
            ref={file}
            accept="audio/*"
            hidden
            onChange={importFile}
          />
          {!sample ? (
            <button className="upload" onClick={() => file.current?.click()}>
              <Upload size={18} />
              {t.file}
            </button>
          ) : (
            <div className="row sample">
              <FileAudio size={18} />
              <span className="truncate">{sample.name}</span>
              <button
                className="icon ml-auto"
                title={t.play}
                aria-label={t.play}
                disabled={blocked}
                onClick={() => void player.play(() => sample)}
              >
                <Play size={19} />
              </button>
              <button
                className="icon"
                aria-label={t.remove}
                title={t.remove}
                onClick={() => {
                  player.stop("idle");
                  setSample(null);
                }}
              >
                <X size={18} />
              </button>
            </div>
          )}
          {badFile && (
            <p className="notice" role="alert">
              {t.fileError}
            </p>
          )}
          <div role="status" className="feedback">
            {status !== "idle" && t[status]}
          </div>

          {!speech && <div className="note">{t.noSpeech}</div>}
          <div className="note">
            <ShieldCheck size={17} />
            {t.private}
          </div>
        </section>
      </dialog>
      <dialog ref={help} aria-labelledby="guide">
        <div className="row">
          <h2 id="guide">{t.guide}</h2>
          <button
            aria-label={t.close}
            className="icon ml-auto"
            onClick={() => help.current?.close()}
          >
            <X size={21} />
          </button>
        </div>
        <p>{t.modelHint}</p>
        {options.uzsl && (
          <p>{options.continuous ? t.streamInstruction : t.uzInstruction}</p>
        )}
        {options.uzsl && options.contextual && <p>{t.contextOn}</p>}
        <ol>
          {[t.step1, t.dictationHelp, t.step2, t.step3, t.step4].map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </dialog>
      <SentenceConsent t={t} sentence={sentence} />
      <dialog ref={confirmation} aria-labelledby="speech">
        <h2 id="speech">{t.speak}</h2>
        <p>{t.authorize}</p>
        <blockquote>{message}</blockquote>
        <div className="flex flex-wrap justify-end gap-3">
          <button
            className="secondary"
            onClick={() => confirmation.current?.close()}
          >
            {t.cancel}
          </button>
          <button
            className="primary"
            disabled={blocked}
            onClick={() => {
              confirmation.current?.close();
              void player.play((signal) => azure.synthesize(message, signal));
            }}
          >
            {t.send}
          </button>
        </div>
      </dialog>
    </div>
  );
}
