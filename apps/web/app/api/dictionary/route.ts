import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { join } from "node:path";
import { clipUrl } from "@bridge/dictionary/clip";
import { isCatalog, origin, pathPattern } from "@bridge/dictionary/catalog";

const run = promisify(execFile);
const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const empty = (status: number) => new Response(null, { status, headers });
async function download(url: string, limit: number, signal: AbortSignal) {
  const { stdout } = await run(
    "curl",
    [
      "-q",
      "-fsS",
      "--proto",
      "=https",
      "--max-time",
      "25",
      "--max-filesize",
      String(limit),
      url,
    ],
    {
      encoding: "buffer",
      maxBuffer: limit,
      timeout: 27000,
      signal,
      windowsHide: true,
    },
  );
  return stdout;
}
let active = 0;
let since = 0;
let count = 0;
export async function POST(request: Request) {
  const host = request.headers.get("host");
  const site = request.headers.get("sec-fetch-site");
  if (
    !host ||
    request.headers.get("origin") !==
      new URL(request.url).protocol + "//" + host ||
    (site && site !== "same-origin")
  )
    return empty(403);
  const key = request.headers.get("x-imobridge-sign") ?? "";
  if (key.length > 240 || !pathPattern.test(key)) return empty(400);
  if (Date.now() - since > 60000) {
    count = 0;
    since = Date.now();
  }
  if (active >= 2 || ++count > 20) return empty(429);
  active++;
  try {
    const current = process.cwd();
    const file = await readFile(join(current, "public", "sharoit.json"), "utf8")
      .catch(() =>
        readFile(
          join(current, "apps", "web", "public", "sharoit.json"),
          "utf8",
        ),
      )
      .catch((error) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
    if (file === null) return empty(404);
    const catalog = JSON.parse(file);
    if (
      !isCatalog(catalog) ||
      !catalog.groups.some((g) =>
        g.items.some((item) => g.slug + "/" + item.slug === key),
      )
    )
      return empty(404);
    const html = await download(origin + "/" + key, 1500000, request.signal);
    const url = clipUrl(html.toString("utf8"));
    if (!url) return empty(404);
    const video = await download(url, 20 * 1024 * 1024, request.signal);
    if (video.toString("ascii", 4, 8) !== "ftyp") return empty(502);
    return new Response(new Uint8Array(video), {
      headers: { ...headers, "Content-Type": "video/mp4" },
    });
  } catch {
    return empty(502);
  } finally {
    active--;
  }
}
