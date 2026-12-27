export type AudioStatus =
  | "idle"
  | "preparing"
  | "playing"
  | "ended"
  | "stopped"
  | "removed"
  | "failed"
  | "muted"
  | "speechError"
  | "routeError";
export type Source = (signal: AbortSignal) => Promise<Blob> | Blob;
export interface SpeechProvider {
  synthesize(text: string, signal: AbortSignal): Promise<Blob>;
}
export const azure: SpeechProvider = {
  async synthesize(text, signal) {
    const response = await fetch("/api/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal,
    });
    if (
      !response.ok ||
      !response.headers.get("content-type")?.startsWith("audio/")
    )
      throw Error();
    return response.blob();
  },
};
export function testTone() {
  const rate = 24000,
    count = rate * 0.65;
  const bytes = new ArrayBuffer(44 + count * 2);
  const view = new DataView(bytes);
  function label(start: number, value: string) {
    for (let i = 0; i < value.length; i++)
      view.setUint8(start + i, value.charCodeAt(i));
  }
  label(0, "RIFF");
  view.setUint32(4, 36 + count * 2, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) {
    const fade = Math.min(1, i / 500, (count - i) / 1200);
    view.setInt16(
      44 + i * 2,
      Math.round(2000 * fade * Math.sin((i * 2 * Math.PI * 440) / rate)),
      true,
    );
  }
  return new Blob([bytes], { type: "audio/wav" });
}

export function canRoute(media: HTMLMediaElement) {
  return typeof media.setSinkId === "function";
}
export class Player {
  private job?: AbortController;
  private element?: HTMLAudioElement;
  private url?: string;
  private muted = false;
  private sink: string | null = "";
  private notify: (message: AudioStatus) => void;
  private outputs: () => Promise<readonly string[]>;
  private create: () => HTMLAudioElement;
  constructor(
    notify: (message: AudioStatus) => void,
    outputs: () => Promise<readonly string[]>,
    create = () => new Audio(),
  ) {
    this.notify = notify;
    this.outputs = outputs;
    this.create = create;
  }
  choose(id: string) {
    this.sink = id;
    this.stop("idle");
  }
  mute(value: boolean) {
    this.muted = value;
    this.stop(value ? "muted" : "idle");
  }
  checkDevices(ids: readonly string[]) {
    if (this.sink && !ids.includes(this.sink)) {
      this.sink = null;
      this.stop("removed");
      return false;
    }
    return true;
  }
  stop(status: AudioStatus = "stopped") {
    this.job?.abort();
    this.job = undefined;
    if (this.element) {
      const audio = this.element;
      audio.onended = audio.onerror = audio.onpause = audio.onplaying = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      this.element = undefined;
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = undefined;
    this.notify(this.sink === null ? "removed" : this.muted ? "muted" : status);
  }
  async play(source: Source) {
    if (this.job || this.muted || this.sink === null) return;
    const id = this.sink;
    const job = (this.job = new AbortController());
    const active = () => this.job === job;
    this.notify("preparing");
    let error: AudioStatus = "speechError";
    try {
      const bytes = await source(job.signal);
      if (!active()) return;
      error = "routeError";
      const audio = (this.element = this.create());
      if (id) {
        if (!canRoute(audio)) throw Error();
        const ids = await this.outputs();
        if (!active() || !this.checkDevices(ids)) return;
        await audio.setSinkId(id);
        if (!active()) return;
        if (audio.sinkId !== id) throw Error();
      }
      error = "failed";
      audio.onerror = () => {
        if (active()) this.stop("failed");
      };
      audio.onended = () => {
        if (active()) this.stop("ended");
      };
      audio.onpause = () => {
        if (active() && !audio.ended) this.stop("stopped");
      };
      audio.onplaying = () => {
        if (active()) this.notify("playing");
      };
      this.url = URL.createObjectURL(bytes);
      audio.src = this.url;
      await audio.play();
    } catch {
      if (active()) this.stop(error);
    }
  }
}
