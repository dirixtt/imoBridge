"use client";
import { useRef, useState, type ChangeEvent } from "react";
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  BookMarked,
  ChevronDown,
  FileAudio,
  Globe,
  Hand,
  Headphones,
  Info,
  MessageSquareText,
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
import { CameraPanel } from "./camera";

export function Translator({ speech }: { speech: boolean }) {
  const [dictionary, showDictionary] = useState(false);
  const [lang, setLang] = useState<Language>("uz");
  const t = translations[lang];
  const [history, setHistory] = useState([""]);
  const message = history.at(-1)!;
  const [sample, setSample] = useState<File | null>(null);
  const [badFile, setBadFile] = useState(false);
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
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between gap-3">
          <div className="brand flex items-center">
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
          <nav className="flex items-center">
            <button
              className="dict-open"
              title={busy || mic.active ? t.dBusy : t.dOpen}
              aria-label={t.dOpen}
              aria-haspopup="dialog"
              disabled={busy || mic.active}
              onClick={() => showDictionary(true)}
            >
              <BookMarked size={19} />
              <span>{t.dOpen}</span>
            </button>
            <button className="open-guide" onClick={guide} aria-label={t.guide}>
              <BookOpen size={19} />
              <span>{t.guide}</span>
            </button>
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
              onClick={() => {
                if (mic.active) mic.clear();
                mute();
              }}
              aria-label={muted ? t.unmute : t.mute}
            >
              {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
              <span>{muted ? t.unmute : t.mute}</span>
            </button>
          </nav>
        </div>
      </header>
      {dictionary && (
        <Dictionary
          lang={lang}
          message={message}
          edit={edit}
          close={() => showDictionary(false)}
        />
      )}
      <main className="wrap">
        <div className="title flex justify-between items-center">
          <h1>{t.title}</h1>
          <div className="pair">
            <Hand size={18} />
            UzSL · Beta
            <ArrowRight size={17} />
            {t.uzbek}
          </div>
        </div>
        <div className="workspace">
          <CameraPanel t={t} message={message} edit={edit} />
          <div className="right">
            <section className="panel editor">
              <div className="row">
                <span className="tile">
                  <MessageSquareText size={21} />
                </span>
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
              <div className="flex gap-3">
                <button
                  className="primary grow"
                  disabled={blocked || !speech || !message.trim()}
                  onClick={() => confirmation.current?.showModal()}
                >
                  <Volume2 size={20} />
                  {t.speak}
                </button>
                <button
                  className="secondary stop"
                  title={t.stop}
                  aria-label={t.stop}
                  disabled={!busy}
                  onClick={() => player.stop()}
                >
                  <Square size={17} fill="currentColor" />
                </button>
              </div>
              <div className="note">
                <Info size={15} />
                {speech ? t.authorize : t.noSpeech}
              </div>
            </section>
            <section className="panel devices">
              <div className="row">
                <span className="tile">
                  <Headphones size={21} />
                </span>
                <h2>{t.output}</h2>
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
                <button
                  className="upload"
                  onClick={() => file.current?.click()}
                >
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
            </section>
          </div>
        </div>
        <footer className="flex items-center justify-between">
          <span>
            <ShieldCheck size={17} />
            {t.private}
          </span>
          <CallCheck audio={audio} t={t} micActive={mic.active} />
        </footer>
      </main>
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
        <ol>
          {[t.step1, t.dictationHelp, t.step2, t.step3, t.step4].map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </dialog>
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
    </>
  );
}
