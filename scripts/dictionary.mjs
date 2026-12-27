// Public dictionary metadata for private local use. Never evaluate page scripts.
import { execFileSync } from "node:child_process";
import { writeFileSync, renameSync, mkdirSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

const base = "https://imo-ishora.uz/dictionary";
function read(url) {
  return execFileSync(
    "curl",
    [
      "-q",
      "-fsS",
      "--max-time",
      "35",
      "--retry",
      "2",
      "--max-filesize",
      "8000000",
      url,
    ],
    { encoding: "utf8", maxBuffer: 8000000 },
  );
}
function parse(html, key) {
  const data = Array.from(
    html.matchAll(/<script>self\.__next_f\.push\((.*?)\)<\/script>/gs),
    (match) => JSON.parse(match[1])[1],
  )
    .filter((item) => typeof item === "string")
    .join("");
  const at = data.indexOf('"' + key + '":[');
  const end = data.indexOf("}]", at);
  if (at < 0 || end < at)
    throw Error("Dictionary source changed. Keeping previous local snapshot.");
  return JSON.parse(data.slice(data.indexOf("[", at), end + 2));
}
function entry(item) {
  const slug = item.slug ? item.id + "-" + item.slug : item.storage_slug;
  if (!/^\d+-[a-z0-9-]+$/.test(slug))
    throw Error("Unexpected dictionary slug: " + slug);
  const names = [item.title, item.title_secondary, item.title_tertiary].map(
    (x) => (typeof x === "string" ? x.trim() : ""),
  );
  if (!names[0] || names.some((name) => name.length > 250))
    throw Error("Check title for " + slug);
  return { slug, uz: names[0], ru: names[1], en: names[2] };
}
const sitemap = read("https://imo-ishora.uz/sitemap.xml");
const links = new Set(
  Array.from(
    sitemap.matchAll(
      /<loc>https:\/\/imo-ishora\.uz\/dictionary\/([^/<]+\/[^/<]+)<\/loc>/g,
    ),
    (m) => m[1],
  ),
);
const home = read(base);
const categories = parse(home, "categories")
  .filter((x) => x.status === 1)
  .map(entry);
const groups = [];
const seen = new Set();
for (const category of categories) {
  if (!home.includes('href="/dictionary/' + category.slug + '"'))
    throw Error("Category unavailable");
  await wait(550);
  const html = read(base + "/" + category.slug);
  const indexed = new Map(
    Array.from(
      html.matchAll(/href="\/dictionary\/([a-z0-9-]+)\/((\d+)-[a-z0-9-]+)"/g),
    )
      .filter((m) => m[1] === category.slug)
      .map((m) => [Number(m[3]), m[2]]),
  );
  const items = parse(html, "concepts")
    .filter((x) => x.status === 1)
    .map((x) => ({ ...entry(x), slug: indexed.get(x.id) }));
  for (const item of items) {
    const path = category.slug + "/" + item.slug;
    if (!html.includes('href="/dictionary/' + path + '"') || seen.has(path))
      throw Error("Check source links: " + path);
    seen.add(path);
  }
  console.log(category.slug, items.length);
  groups.push({ ...category, items });
}
if (
  !links.size ||
  links.size !== seen.size ||
  [...links].some((path) => !seen.has(path))
)
  throw Error("Source/sitemap mismatch. Keeping previous local snapshot.");
const output = "apps/web/public/sharoit.json";
mkdirSync("apps/web/public", { recursive: true });
writeFileSync(
  output + ".part",
  JSON.stringify({
    source: base,
    date: new Date().toISOString().slice(0, 10),
    groups,
  }) + "\n",
);
renameSync(output + ".part", output);
console.log("Checked", seen.size, "dictionary entries. No videos downloaded.");
