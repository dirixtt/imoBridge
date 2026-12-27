export type Term = { slug: string; uz: string; ru: string; en: string };
export type Group = Term & { items: Term[] };
export type Catalog = { source: string; date: string; groups: Group[] };
export const origin = "https://imo-ishora.uz/dictionary";
export const pathPattern = /^\d+-[a-z0-9-]+\/\d+-[a-z0-9-]+$/;
export function isCatalog(data: unknown): data is Catalog {
  if (
    !data ||
    typeof data !== "object" ||
    !("source" in data) ||
    data.source !== origin ||
    !("groups" in data) ||
    !Array.isArray(data.groups) ||
    !data.groups.length
  )
    return false;
  const named = (term: Term) =>
    term &&
    typeof term.uz === "string" &&
    term.uz.trim() &&
    typeof term.ru === "string" &&
    typeof term.en === "string";
  return data.groups.every(
    (group: Group) =>
      named(group) &&
      Array.isArray(group.items) &&
      group.items.length &&
      group.items.every(
        (term) => named(term) && pathPattern.test(group.slug + "/" + term.slug),
      ),
  );
}
export function normalizeTerm(text: string) {
  return text
    .toLowerCase()
    .replace(/ş/g, "sh")
    .replace(/ç/g, "ch")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ё/g, "е")
    .replace(/[ʻʼ‘’'\x60´]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
export function indexTerms(groups: Group[]) {
  return groups.flatMap((group) =>
    group.items.map((item) => ({
      item,
      group,
      path: group.slug + "/" + item.slug,
      keys: [item.uz, item.ru, item.en].map(normalizeTerm),
    })),
  );
}
export function findTerms(
  index: ReturnType<typeof indexTerms>,
  category: string,
  query: string,
) {
  const key = normalizeTerm(query);
  const result = index.filter(
    (row) => !category || row.group.slug === category,
  );
  if (!key) return result;
  const rank = (keys: string[]) =>
    keys.includes(key) ? 0 : keys.some((s) => s.startsWith(key)) ? 1 : 2;
  return result
    .filter((row) => row.keys.some((s) => s.includes(key)))
    .sort((a, b) => rank(a.keys) - rank(b.keys));
}
