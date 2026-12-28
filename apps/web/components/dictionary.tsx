import contract from "@bridge/recognition/uzsl-model.json";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  Plus,
  Search,
  Video,
  X,
} from "lucide-react";
import {
  findTerms,
  indexTerms,
  isCatalog,
  origin,
  type Catalog,
} from "@bridge/dictionary/catalog";
import { translations, type Language, type Words } from "@/locales";
import { insertDraft } from "@bridge/dictation/session";

const externalOnly = process.env.NEXT_PUBLIC_STATIC_DEMO === "1";

type Row = ReturnType<typeof indexTerms>[number];

function Example({ row, t }: { row: Row; t: Words }) {
  const [url, setUrl] = useState("");
  const [state, show] = useState<"idle" | "loading" | "failed">("idle");
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  async function load() {
    const job = new AbortController();
    task.current?.abort();
    task.current = job;
    show("loading");
    try {
      const res = await fetch("/api/dictionary", {
        method: "POST",
        headers: { "x-imobridge-sign": row.path },
        signal: job.signal,
      });
      if (!res.ok || res.headers.get("content-type") !== "video/mp4")
        throw Error();
      const clip = await res.blob();
      if (!job.signal.aborted) setUrl(URL.createObjectURL(clip));
    } catch {
      if (!job.signal.aborted) show("failed");
    }
  }
  return (
    <>
      <div className="dict-stage">
        {state === "failed" ? (
          <p role="alert">{t.dVideoError}</p>
        ) : url ? (
          <video
            aria-label={row.item.uz}
            src={url}
            playsInline
            muted
            controls
            autoPlay
            controlsList="nodownload"
            disablePictureInPicture
            onError={() => show("failed")}
          />
        ) : state === "loading" ? (
          <p role="status">{t.dLoading}</p>
        ) : (
          <button className="primary" onClick={load}>
            <Video size={18} />
            {t.dWatch}
          </button>
        )}
      </div>
      <div className="dict-source">
        <span>{t.dOnline}</span>
        <a
          href={origin + "/" + row.path}
          target="_blank"
          rel="noreferrer noopener"
        >
          SHAROIT PLYUS <ExternalLink size={14} />
        </a>
      </div>
    </>
  );
}

export function Dictionary({
  lang,
  message,
  edit,
  close,
}: {
  lang: Language;
  message: string;
  edit: (value: string) => void;
  close: () => void;
}) {
  const t = translations[lang];
  const dialog = useRef<HTMLDialogElement>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState(false);
  const [selected, select] = useState<Row | null>(null);
  const [query, search] = useState("");
  const [category, filter] = useState("");
  const [limit, more] = useState(24);
  const savedPosition = useRef(0);
  const last = useRef("");
  const list = useRef<HTMLDivElement>(null);
  const index = useMemo(() => {
    const first = ["229-salomlashish-229", "335-rahmat", "877-yordam"];
    const rank = (key: string) =>
      first.includes(key) ? first.indexOf(key) : first.length;
    return indexTerms(catalog?.groups ?? []).sort(
      (a, b) => rank(a.item.slug) - rank(b.item.slug),
    );
  }, [catalog]);
  const results = useMemo(
    () => findTerms(index, category, query),
    [index, category, query],
  );
  const next = selected ? insertDraft(message, selected.item.uz) : null;
  useEffect(() => {
    const job = new AbortController();
    dialog.current?.showModal();
    if (externalOnly) return;
    fetch("/sharoit.json", { signal: job.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!isCatalog(data)) throw Error();
        setCatalog(data);
      })
      .catch(() => {
        if (!job.signal.aborted) setError(true);
      });
    return () => job.abort();
  }, []);
  useEffect(() => {
    if (selected)
      dialog.current?.querySelector<HTMLButtonElement>(".dict-back")?.focus();
    else if (last.current && list.current) {
      list.current.scrollTop = savedPosition.current;
      list.current
        .querySelector<HTMLButtonElement>('[data-entry="' + last.current + '"]')
        ?.focus({ preventScroll: true });
    }
  }, [selected]);
  function reset() {
    last.current = "";
    more(24);
    if (list.current) list.current.scrollTop = 0;
  }
  return (
    <dialog
      className="dictionary"
      ref={dialog}
      aria-labelledby="dictionary-heading"
      onClose={close}
      onCancel={(event) => {
        if (selected) {
          event.preventDefault();
          select(null);
        }
      }}
    >
      <div className="row">
        <div>
          <h2 id="dictionary-heading">{t.dTitle}</h2>
          <div className="dict-credit">
            SHAROIT PLYUS{" "}
            {catalog && (
              <>
                {" "}
                · {index.length} {t.dTerms} · {catalog.groups.length}{" "}
                {t.dGroups}
              </>
            )}
          </div>
        </div>
        <button
          className="icon ml-auto"
          aria-label={t.close}
          onClick={() => dialog.current?.close()}
        >
          <X size={21} />
        </button>
      </div>
      {externalOnly || error ? (
        <p role={error ? "alert" : undefined}>
          {externalOnly ? t.dExternal : t.dMissing}{" "}
          <a href={origin} target="_blank" rel="noreferrer noopener">
            imo-ishora.uz
          </a>
        </p>
      ) : selected ? (
        <div className="dict-detail">
          <button className="dict-back" onClick={() => select(null)}>
            <ArrowLeft size={16} />
            {t.dBack}
          </button>
          <div className="dict-word">
            <h3 lang="uz">{selected.item.uz}</h3>
            <span>{selected.group[lang]}</span>
          </div>
          <div className="dict-translation">
            <span lang="ru">{selected.item.ru}</span> ·{" "}
            <span lang="en">{selected.item.en}</span>
          </div>
          <Example row={selected} t={t} />
          <div className="dict-foot">
            <span>
              {contract.labels.slice(1).includes(selected.item.uz)
                ? t.dSupported
                : t.dUnsupported}
            </span>
            <button
              className="primary"
              disabled={next === null}
              onClick={() => {
                if (next !== null) {
                  edit(next);
                  dialog.current?.close();
                }
              }}
            >
              <Plus size={17} />
              {t.insert}
            </button>
          </div>
          {next === null && <p role="alert">{t.tooLong}</p>}
        </div>
      ) : (
        <>
          <div className="dict-tools">
            <label>
              <Search size={17} />
              <input
                autoFocus
                type="search"
                maxLength={120}
                value={query}
                aria-label={t.dSearch}
                placeholder={t.dSearch}
                onChange={(event) => {
                  search(event.target.value);
                  reset();
                }}
              />
            </label>
            <select
              aria-label={t.dCategory}
              value={category}
              onChange={(event) => {
                filter(event.target.value);
                reset();
              }}
            >
              <option value="">{t.dAll}</option>
              {catalog?.groups.map((g) => (
                <option key={g.slug} value={g.slug}>
                  {g[lang]}
                </option>
              ))}
            </select>
          </div>
          <div className="dict-stats">
            <span role="status">
              {catalog ? results.length + " / " + index.length : t.dLoading}
            </span>
            <span>
              {t.dSupported} · {contract.labels.length - 1}
            </span>
          </div>
          <div className="dict-list" ref={list}>
            {catalog && !results.length && <p>{t.dEmpty}</p>}
            {results.slice(0, limit).map((row) => (
              <button
                key={row.path}
                data-entry={row.path}
                className="dict-result"
                onClick={() => {
                  last.current = row.path;
                  savedPosition.current = list.current?.scrollTop ?? 0;
                  select(row);
                }}
              >
                <span>
                  <strong lang="uz">{row.item.uz}</strong>
                  <small>
                    {lang === "uz"
                      ? row.item.ru + " · " + row.item.en
                      : row.item[lang]}
                  </small>
                </span>
                <span className="dict-group">
                  {contract.labels.slice(1).includes(row.item.uz)
                    ? t.dSupported
                    : row.group[lang]}
                </span>
                <ChevronRight size={17} />
              </button>
            ))}
            {limit < results.length && (
              <button
                className="test dict-more"
                onClick={() => more(limit + 24)}
              >
                {t.dMore}
              </button>
            )}
          </div>
        </>
      )}
    </dialog>
  );
}
