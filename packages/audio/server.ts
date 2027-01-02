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
// Shared by every endpoint that passes one short text to an outside service.
export function textHandler<Provider>(
  provider: () => Provider | null,
  respond: (
    provider: Provider,
    text: string,
    signal: AbortSignal,
  ) => Promise<Response>,
  perMinute: number,
) {
  // A process-wide cap also covers changing IPs. On a serverless host every
  // instance has its own, so a hard limit must come from the service account.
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
    const service = provider();
    if (!service) return empty(503);
    if (Date.now() - windowStart >= 60000) {
      windowStart = Date.now();
      requests = 0;
    }
    if (++requests > perMinute) return empty(429);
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
      const result = await respond(service, text, req.signal);
      result.headers.set("Cache-Control", "no-store");
      return result;
    } catch {
      return empty(502);
    }
  };
}

export function speechHandler(provider: () => SpeechProvider | null) {
  return textHandler(
    provider,
    async (speech, text, signal) =>
      new Response(await speech.synthesize(text, signal), {
        headers: { "Content-Type": "audio/mpeg" },
      }),
    15,
  );
}

// A static page cannot read the server settings, so it asks once on load.
// Only whether a service is set up is public, never its key or settings.
export function serviceStatus(provider: () => unknown) {
  return () =>
    Response.json(
      { ready: !!provider() },
      { headers: { "Cache-Control": "no-store" } },
    );
}
