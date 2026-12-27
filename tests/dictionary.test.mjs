import test from "node:test";
import assert from "node:assert/strict";
import {
  findTerms,
  indexTerms,
  normalizeTerm,
  isCatalog,
  origin,
} from "../packages/dictionary/catalog.ts";
import { clipUrl } from "../packages/dictionary/clip.ts";

// Artificial test records. No third-party recordings or real participants.
const one = { slug: "1-one", uz: "Sinov", ru: "Проверка", en: "Check" };
const two = { slug: "2-two", uz: "Sinov ikki", ru: "Пример", en: "Example" };
const fixture = {
  source: origin,
  date: "2026-01-01",
  groups: [
    { ...one, items: [two, one] },
    { ...two, items: [one] },
  ],
};
test("dictionary search handles variants, all three languages, category and duplicate labels", () => {
  const rows = indexTerms(fixture.groups);
  assert.equal(normalizeTerm("Özbek işora"), normalizeTerm("O‘zbek ishora"));
  assert.equal(normalizeTerm("O'ZBEK"), normalizeTerm("oʻzbek"));
  assert.equal(findTerms(rows, "", "SINOV")[0].path, "1-one/1-one");
  assert.equal(findTerms(rows, "", "пРоверКа").length, 2);
  assert.equal(findTerms(rows, "2-two", "Check").length, 1);
  assert.equal(findTerms(rows, "2-two", "Example").length, 0);
});
test("dictionary rejects malformed or external links", () => {
  assert.equal(isCatalog(fixture), true);
  assert.equal(isCatalog({ ...fixture, source: "https://example.org" }), false);
  assert.equal(isCatalog({ ...fixture, groups: [] }), false);
  assert.equal(
    isCatalog({
      ...fixture,
      groups: [{ ...one, items: [{ ...one, slug: "../jump" }] }],
    }),
    false,
  );
});
test("video resolver only permits the publisher’s MP4 directory", () => {
  const base = "https://dkn3dg181el03.cloudfront.net/uzsl/public/dictionary/";
  const allowed = base + "1-a/2-demo/2-demo_test.mp4";
  const tag = (url) => '<video src="' + url + '"></video>';
  assert.equal(clipUrl(tag(allowed)), allowed);
  for (const value of [
    "https://example.org/a.mp4",
    allowed + "?a=1",
    base + "../outside.mp4",
    base + "fake.html",
    base + "%2f.mp4",
  ])
    assert.equal(clipUrl(tag(value)), null);
  assert.equal(clipUrl("No example"), null);
});
