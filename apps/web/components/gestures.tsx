import { useRef, useState } from "react";
import { Check, Hand, ListChecks, RotateCcw, X } from "lucide-react";
import { poses, type Pose, type PoseState } from "@bridge/recognition/poses";
import { insertDraft } from "@bridge/dictation/session";
import type { Words } from "@/locales";

const symbols: Record<Pose, string> = {
  Open_Palm: "✋",
  Closed_Fist: "✊",
  Thumb_Up: "👍",
  Thumb_Down: "👎",
  Pointing_Up: "☝️",
  Victory: "✌️",
  ILoveYou: "🤟",
};
type Phrases = Partial<Record<Pose, string>>;

export function Gestures({
  t,
  pose,
  message,
  edit,
  resolve,
  fallback,
}: {
  t: Words;
  pose?: PoseState;
  message: string;
  edit: (value: string) => void;
  resolve: (repeat: boolean) => void;
  fallback: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [phrases, save] = useState<Phrases>({});
  const [draft, setDraft] = useState<Phrases>({});
  const pending = pose?.pending;
  const phrase = pending && phrases[pending];
  const combined = pending
    ? insertDraft(message, phrase || symbols[pending])
    : null;
  const label = pending ? t.poseNames[pending] : t.prediction;
  return (
    <div className="gesture-panel">
      <div className="prediction flex items-center">
        <span className="tile" aria-hidden="true">
          {pending ? symbols[pending] : <Hand size={21} />}
        </span>
        <div className="pose-info" role="status">
          <h2>{label}</h2>
          <div className="model">
            {pending
              ? phrase || t.symbolOnly
              : pose
                ? t.poseStatus[pose.phase]
                : fallback
                  ? t.poseFallback
                  : t.poseIntro}
          </div>
        </div>
        <button
          className="test pose-settings"
          aria-haspopup="dialog"
          onClick={() => {
            setDraft(phrases);
            dialog.current?.showModal();
          }}
        >
          <ListChecks size={17} />
          {t.poseList}
        </button>
      </div>
      {pending && (
        <div className="pose-actions">
          {combined === null && (
            <p className="notice" role="alert">
              {t.tooLong}
            </p>
          )}
          <button
            className="primary"
            disabled={combined === null}
            onClick={() => {
              if (combined !== null) {
                edit(combined);
                resolve(false);
              }
            }}
          >
            <Check size={17} />
            {phrase ? t.insert : t.insertSymbol + " " + symbols[pending]}
          </button>
          <button className="secondary" onClick={() => resolve(false)}>
            <X size={16} />
            {t.dismissPose}
          </button>
        </div>
      )}
      {pose?.phase === "blocked" && (
        <div className="pose-actions">
          <button className="test" onClick={() => resolve(true)}>
            <RotateCcw size={16} />
            {t.repeatPose}
          </button>
        </div>
      )}
      <div className="sign-state">
        <span>UzSL</span> <span>{t.noModel}</span>
      </div>
      <dialog className="pose-dialog" ref={dialog} aria-labelledby="pose-title">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save(
              Object.fromEntries(
                poses.map((id) => [id, draft[id]?.trim() || ""]),
              ),
            );
            dialog.current?.close();
          }}
        >
          <div className="row">
            <h2 id="pose-title">{t.poseTitle}</h2>
            <button
              type="button"
              className="icon ml-auto"
              aria-label={t.close}
              onClick={() => dialog.current?.close()}
            >
              <X size={20} />
            </button>
          </div>
          <p>{t.poseHelp}</p>
          {poses.map((id) => (
            <label key={id} className="pose-line">
              <span aria-hidden="true">{symbols[id]}</span>
              <span>{t.poseNames[id]}</span>
              <input
                type="text"
                name={id}
                maxLength={120}
                value={draft[id] ?? ""}
                autoComplete="off"
                spellCheck={false}
                placeholder={t.yourPhrase}
                onChange={(event) =>
                  setDraft({ ...draft, [id]: event.target.value })
                }
              />
            </label>
          ))}
          <div className="pose-save">
            <button
              type="button"
              className="secondary"
              onClick={() => dialog.current?.close()}
            >
              {t.cancel}
            </button>
            <button className="primary">
              <Check size={17} />
              {t.applyPoses}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
