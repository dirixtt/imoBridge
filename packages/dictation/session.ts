import type {
  ClientMessage,
  ServerMessage,
} from "vosk-browser/dist/interfaces";
const versions = { uz: "uz-0.22", ru: "ru-0.22", en: "en-us-0.15" };
export type Locale = keyof typeof versions;
export type Phase =
  | "idle"
  | "preparingMic"
  | "allowMic"
  | "listening"
  | "finishing"
  | "review"
  | "micDenied"
  | "micMissing"
  | "micLost"
  | "micUnsupported"
  | "modelError"
  | "noSpeechHeard"
  | "micSlow";
export type Draft = { phase: Phase; text: string; partial: string };
export const empty: Draft = { phase: "idle", text: "", partial: "" };
export function insertDraft(existing: string, text: string) {
  const combined =
    existing + (existing && !/\s$/.test(existing) ? " " : "") + text.trim();
  return combined.length <= 500 ? combined : null;
}
function release(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => {
    track.onended = null;
    track.stop();
  });
}

// Each start owns its worker, input track and AudioContext. No browser speech
// service or remote fallback. Cached model data is managed by Vosk's IDBFS.
export class Session {
  private context?: AudioContext;
  private worker?: Worker;
  private input?: MediaStream;
  private node?: AudioWorkletNode;
  private timeout?: ReturnType<typeof setTimeout>;
  private flushTimer?: ReturnType<typeof setTimeout>;
  private pending = 0;
  private phase: Phase = "idle";
  private text = "";
  private partial = "";
  private closed = false;
  private finalSent = false;
  private update: (draft: Draft) => void;
  constructor(update: (draft: Draft) => void) {
    this.update = update;
  }
  private emit(phase: Phase) {
    if (this.closed) return;
    this.phase = phase;
    this.update({ phase, text: this.text, partial: this.partial });
  }
  private send(message: ClientMessage) {
    this.worker?.postMessage(
      message,
      message.action === "audioChunk" ? [message.data.buffer] : [],
    );
  }
  private closeAudio() {
    release(this.input);
    this.input = undefined;
    if (this.node) {
      this.node.port.onmessage = null;
      this.node.port.close();
      this.node.disconnect();
      this.node = undefined;
    }
    if (this.context) {
      void this.context.close().catch(() => {});
      this.context = undefined;
    }
  }
  cancel() {
    this.closed = true;
    clearTimeout(this.timeout);
    clearTimeout(this.flushTimer);
    this.closeAudio();
    this.worker?.terminate();
    this.worker = undefined;
  }
  private finish(phase: Phase) {
    this.partial = "";
    this.emit(phase);
    this.cancel();
  }
  async start(lang: Locale) {
    if (this.closed || this.phase !== "idle") return;
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.AudioContext ||
      !window.AudioWorkletNode
    )
      return this.finish("micUnsupported");
    this.emit("preparingMic");
    try {
      const context = (this.context = new AudioContext({ sampleRate: 16000 }));
      this.timeout = setTimeout(() => this.finish("modelError"), 90000);
      const modelUrl =
        "/dictation/vosk-model-small-" + versions[lang] + ".tar.gz";
      await Promise.all([
        context.resume(),
        context.audioWorklet.addModule("/microphone.js"),
      ]);
      if (this.closed) return;
      const worker = (this.worker = new Worker("/dictation/worker.js"));
      worker.onerror = () => this.finish("modelError");
      worker.onmessage = ({ data }: { data: ServerMessage | undefined }) => {
        if (!data || this.closed) return;
        if (data.event === "error") return this.finish("modelError");
        if (data.event === "load") {
          if (!data.result) return this.finish("modelError");
          if (this.phase === "preparingMic") void this.connect(context);
          return;
        }
        this.receive(data);
      };
      this.send({ action: "set", key: "logLevel", value: -2 });
      this.send({ action: "load", modelUrl });
    } catch {
      this.finish("modelError");
    }
  }
  private async connect(context: AudioContext) {
    clearTimeout(this.timeout);
    this.emit("allowMic");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      if (this.closed) {
        release(stream);
        return;
      }
      this.input = stream;
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState === "ended") return this.finish("micLost");
      track.onended = () => this.finish("micLost");
      const sampleRate = context.sampleRate;
      this.send({ action: "create", recognizerId: "speech", sampleRate });
      const node = (this.node = new AudioWorkletNode(
        context,
        "imo-microphone",
      ));
      node.onprocessorerror = () => this.finish("micLost");
      node.port.onmessage = ({ data }: { data: Float32Array | null }) => {
        if (this.closed || this.finalSent) return;
        if (!data) {
          this.flush();
          return;
        }
        // Avoid unbounded audio queuing on an overloaded CPU.
        if (++this.pending > 48) return this.finish("micSlow");
        this.send({
          action: "audioChunk",
          recognizerId: "speech",
          sampleRate,
          data,
        });
      };
      context
        .createMediaStreamSource(stream)
        .connect(node)
        .connect(context.destination);
      this.emit("listening");
      this.timeout = setTimeout(() => this.stop(), 60000);
    } catch (error) {
      const name = (error as Error).name;
      this.finish(
        name === "NotAllowedError" || name === "SecurityError"
          ? "micDenied"
          : name === "NotFoundError"
            ? "micMissing"
            : "micLost",
      );
    }
  }
  stop() {
    if (this.closed || this.phase !== "listening") return;
    this.emit("finishing");
    clearTimeout(this.timeout);
    release(this.input);
    this.input = undefined;
    this.node?.port.postMessage("flush");
    this.flushTimer = setTimeout(() => this.flush(), 500);
    this.timeout = setTimeout(() => this.finish("micSlow"), 15000);
  }
  private flush() {
    if (this.closed || this.finalSent) return;
    this.finalSent = true;
    this.closeAudio();
    this.send({ action: "retrieveFinalResult", recognizerId: "speech" });
  }
  private receive(
    message: Extract<ServerMessage, { event: "partialresult" | "result" }>,
  ) {
    // Vosk acknowledges every PCM block in FIFO order. The extra result after
    // all those acknowledgments belongs to retrieveFinalResult.
    const final = this.finalSent && this.pending === 0;
    if (this.pending > 0) this.pending--;
    if (message.event === "partialresult") {
      this.partial = message.result.partial.trim();
    } else {
      const words = message.result.text.trim();
      if (words) this.text = [this.text, words].filter(Boolean).join(" ");
      this.partial = "";
    }
    if (final) return this.finish(this.text ? "review" : "noSpeechHeard");
    this.emit(this.phase);
    if (this.text.length + this.partial.length >= 470) this.stop();
  }
}
