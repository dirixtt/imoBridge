import { useRef, useState } from "react";
import {
  AudioLines,
  ChevronDown,
  Phone,
  Download,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { testTone } from "@bridge/audio/playback";
import type { Words } from "@/locales";
import type { useAudio } from "./use-audio";

type Props = { audio: ReturnType<typeof useAudio>; t: Words };
export function OutputSelect({ audio, t }: Props) {
  const { list, picker, supported, choose, route } = audio;
  return (
    <label className="device">
      <Volume2 size={19} />
      <select
        value={route ?? "lost"}
        disabled={!supported}
        aria-label={t.speaker}
        onChange={(e) => void choose(e.target.value)}
      >
        {route === null && (
          <option disabled value="lost">
            {t.choose}
          </option>
        )}
        <option value="">{t.default}</option>
        {list.map((d, i) => (
          <option value={d.deviceId} key={d.deviceId}>
            {d.label || t.speaker + " " + (i + 1)}
          </option>
        ))}
        {picker && <option value="picker">{t.another}</option>}
      </select>
      <ChevronDown size={17} />
    </label>
  );
}
const clients = {
  telegramMic: "Telegram Desktop",
  meetMic: "Google Meet",
  zoomMic: "Zoom Web",
};
const outcomes = {
  unverified: "Unverified",
  heardOnce: "Heard once",
  heardNone: "Not heard",
  repeatEcho: "Repeated or echo",
};
type Client = keyof typeof clients;
type Outcome = keyof typeof outcomes;

function Trial({ audio, t, client }: Props & { client: Client }) {
  const { list, route, status, player, busy, blocked } = audio;
  const selected = list.find((d) => d.deviceId === route);
  const [confirmed, confirm] = useState(false);
  const [at, setAt] = useState("");
  const [result, setResult] = useState<Outcome>("unverified");
  const cable = /\bcable input\b/i.test(selected?.label ?? "");
  const completed = !!at && status === "ended";
  function play() {
    if (blocked || !selected || !(cable || confirmed)) return;
    setResult("unverified");
    setAt(new Date().toISOString());
    void player.play(testTone);
  }
  function download() {
    if (!completed) return;
    // Exclude raw device IDs, labels, transcripts and recordings.
    const report = [
      "# imoBridge · manual tone trial",
      "",
      "Started (UTC) — " + at,
      "Client selected by tester — " + clients[client],
      "App output — " +
        (cable
          ? "CABLE Input label matched"
          : "CABLE Input manually confirmed"),
      "Call microphone — CABLE Output requested, not verified by browser",
      "Local 650 ms tone — playback ended",
      "Listener report entered by tester — " + outcomes[result],
      "",
      "No speech or sign recognition was tested. No call was monitored.",
      "Record OS, versions, camera state, latency and failures separately in docs/call-tests.md.",
    ].join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([report], { type: "text/markdown;charset=utf-8" }),
    );
    link.download =
      "imoBridge-" +
      clients[client].replaceAll(" ", "-") +
      "-" +
      Date.now() +
      ".md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <>
      {selected && !cable && (
        <div className="route-warning">
          {t.needCable}
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => {
                confirm(e.target.checked);
                setAt("");
              }}
            />
            {t.sinkConfirm}
          </label>
        </div>
      )}
      <p>{t.checkNotice}</p>
      <div className="flex flex-wrap gap-2">
        <button
          className="primary grow"
          disabled={blocked || !selected || !(confirmed || cable)}
          onClick={play}
        >
          <AudioLines size={18} />
          {t.playCheck}
        </button>
        <button
          className="mute"
          aria-pressed={audio.muted}
          onClick={audio.mute}
          aria-label={audio.muted ? t.unmute : t.mute}
        >
          {audio.muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
          <span>{audio.muted ? t.unmute : t.mute}</span>
        </button>
      </div>
      <div className="feedback" role="status">
        {completed
          ? t.localOnly
          : at ||
              status === "removed" ||
              status === "muted" ||
              status === "routeError"
            ? t[status]
            : ""}
      </div>
      {completed && (
        <>
          <label className="call-select">
            {t.listenerResult}
            <select
              value={result}
              onChange={(e) => setResult(e.target.value as Outcome)}
            >
              {(Object.keys(outcomes) as Outcome[]).map((id) => (
                <option key={id} value={id}>
                  {t[id]}
                </option>
              ))}
            </select>
          </label>
          {result === "heardNone" && <p>{t.troubleshootMute}</p>}
          {result === "repeatEcho" && <p>{t.troubleshootEcho}</p>}
          <button className="test w-full mt-3" onClick={download}>
            <Download size={16} />
            {t.reportDownload}
          </button>
        </>
      )}
    </>
  );
}
export function CallCheck({
  audio,
  t,
  micActive,
}: Props & { micActive: boolean }) {
  const [client, setClient] = useState<Client>("telegramMic");
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className="call-open"
        aria-label={t.how}
        title={t.how}
        aria-haspopup="dialog"
        disabled={micActive || audio.busy}
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <Phone size={22} />
        <span>{t.callTab}</span>
      </button>
      <dialog
        className="call-check"
        ref={dialog}
        aria-labelledby="call-check-title"
        onClose={() => {
          if (audio.busy) audio.player.stop();
          setOpen(false);
        }}
      >
        {open && (
          <>
            <div className="row">
              <h2 id="call-check-title">{t.callCheck}</h2>
              <button
                className="icon ml-auto"
                aria-label={t.close}
                onClick={() => dialog.current?.close()}
              >
                <X size={20} />
              </button>
            </div>
            <label className="call-select">
              {t.destination}
              <select
                value={client}
                disabled={audio.busy}
                onChange={(e) => setClient(e.target.value as Client)}
              >
                {(Object.keys(clients) as Client[]).map((id) => (
                  <option key={id} value={id}>
                    {clients[id]}
                  </option>
                ))}
              </select>
            </label>
            <p>{t[client]}</p>
            <p>{t.cableGuide}</p>
            <OutputSelect audio={audio} t={t} />
            {!audio.supported ? (
              <p className="notice">{t.fallback}</p>
            ) : (
              !audio.list.length &&
              !audio.picker && <p className="notice">{t.labels}</p>
            )}
            <Trial
              key={JSON.stringify([client, audio.route])}
              client={client}
              audio={audio}
              t={t}
            />
          </>
        )}
      </dialog>
    </>
  );
}
