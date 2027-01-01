import type { SpeechProvider } from "./playback.js";

export function getProvider(): SpeechProvider | null {
  const key = process.env.AZURE_SPEECH_KEY?.trim();
  const region = process.env.AZURE_SPEECH_REGION?.trim();
  if (!key || !region || !/^[a-z0-9]{2,32}$/.test(region)) return null;
  return {
    async synthesize(text, signal) {
      const escaped = text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
      const result = await fetch(
        "https://" + region + ".tts.speech.microsoft.com/cognitiveservices/v1",
        {
          method: "POST",
          signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
          cache: "no-store",
          redirect: "error",
          headers: {
            "Ocp-Apim-Subscription-Key": key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
            "User-Agent": "imoBridge",
          },
          body:
            '<speak version="1.0" xml:lang="uz-UZ"><voice name="uz-UZ-MadinaNeural">' +
            escaped +
            "</voice></speak>",
        },
      );
      if (
        !result.ok ||
        !result.headers.get("content-type")?.startsWith("audio/")
      )
        throw Error();
      const audio = await result.blob();
      if (!audio.size) throw Error();
      return audio;
    },
  };
}
export function speechHandler(provider: () => SpeechProvider | null) {
  // A process-wide cap also covers changing IPs. On a serverless host every
  // instance has its own, so a hard limit must come from the Azure tier.
  let windowStart = 0,
    requests = 0;
  return async function handle(req: Request) {
    const empty = (status: number) =>
      new Response(null, { status, headers: { "Cache-Control": "no-store" } });
    const target = new URL(req.url);
    // Next dev may normalize a loopback URL to localhost. Check the original Host.
    const host = req.headers.get("host") ?? target.host;
    const site = req.headers.get("sec-fetch-site");
    if (
      (site && site !== "same-origin" && site !== "none") ||
      (req.headers.has("origin") &&
        URL.parse(req.headers.get("origin")!)?.host !== host)
    )
      return empty(403);
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
      return empty(415);
    const speech = provider();
    if (!speech) return empty(503);
    if (Date.now() - windowStart >= 60000) {
      windowStart = Date.now();
      requests = 0;
    }
    if (++requests > 15) return empty(429);
    const reader = req.body?.getReader();
    if (!reader) return empty(400);
    let text: string;
    try {
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let raw = "",
        size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 4096) {
          void reader.cancel();
          return empty(413);
        }
        raw += decoder.decode(value, { stream: true });
      }
      const parsed = JSON.parse(raw + decoder.decode());
      if (
        typeof parsed?.text !== "string" ||
        !parsed.text.trim() ||
        parsed.text.length > 500
      )
        return empty(400);
      text = parsed.text;
    } catch {
      return empty(400);
    }
    try {
      const clip = await speech.synthesize(text, req.signal);
      return new Response(clip, {
        headers: { "Cache-Control": "no-store", "Content-Type": "audio/mpeg" },
      });
    } catch {
      return empty(502);
    }
  };
}

// A static page cannot read the server settings, so it asks once on load.
// Only whether speech is set up is public, never the key or region.
export function speechStatus(provider: () => SpeechProvider | null) {
  return () =>
    Response.json(
      { ready: !!provider() },
      { headers: { "Cache-Control": "no-store" } },
    );
}
