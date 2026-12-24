"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Search, Trash2 } from "lucide-react";
import { useT } from "@/components/i18n-provider";
import type { JobspyForm } from "@/lib/jobspy-config.mjs";
import { JOBSPY_SITES } from "@/lib/jobspy-sites.mjs";

type Summary = { found: number; added: number; errors: number };
type RunEvent = { type: "log"; line: string } | { type: "done"; error: string | null; summary: Summary | null };

const INPUT =
  "w-full rounded-xl border border-border bg-surface-hover/60 px-3.5 py-2 text-sm text-foreground outline-none placeholder:text-faint focus:border-brand/60 focus:ring-2 focus:ring-brand/20";
const SECONDARY =
  "inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm text-muted transition-colors hover:border-brand/40 hover:text-foreground disabled:opacity-50 max-sm:min-h-[44px]";

const toNumber = (value: string) => (value === "" ? null : Number(value));

export function JobspySection({ initial }: { initial: JobspyForm }) {
  const t = useT();
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState<"save" | "scan" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const termRefs = useRef<(HTMLInputElement | null)[]>([]);

  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const edit = (patch: Partial<JobspyForm>) => setForm((f) => ({ ...f, ...patch }));
  const editSearch = (at: number, patch: Partial<JobspyForm["searches"][number]>) =>
    edit({ searches: form.searches.map((s, i) => (i === at ? { ...s, ...patch } : s)) });
  // A site only the file knows about still gets a checkbox.
  const sites = [
    ...JOBSPY_SITES,
    ...saved.sites.filter((id) => !JOBSPY_SITES.some((s) => s.id === id)).map((id) => ({ id, label: id })),
  ];

  async function save(): Promise<boolean> {
    const res = await fetch("/api/portals/jobspy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.form) {
      setError(body.error || t("Could not save the searches."));
      return false;
    }
    setForm(body.form);
    setSaved(body.form);
    return true;
  }

  async function scan() {
    const res = await fetch("/api/portals/jobspy/run", { method: "POST" });
    if (!res.ok || !res.body) {
      const body = await res.json().catch(() => ({}));
      setError(body.error || t("The scan could not start."));
      return;
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = "";
    let finished = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (pending + value).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const event = JSON.parse(line) as RunEvent;
        if (event.type === "log") setLog((l) => [...l, event.line]);
        else {
          finished = true;
          setSummary(event.summary);
          setError(event.error);
        }
      }
    }
    if (!finished) setError(t("The connection dropped before the scan finished. It may still be running."));
    router.refresh();
  }

  async function act(kind: "save" | "scan") {
    setBusy(kind);
    setError(null);
    if (kind === "scan") {
      setLog([]);
      setSummary(null);
    }
    try {
      if ((!dirty || (await save())) && kind === "scan") await scan();
    } catch {
      setError(t("The connection dropped. Try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void act("scan");
      }}
    >
      <fieldset disabled={busy !== null} className="min-w-0">
        <legend className="sr-only">{t("JobSpy searches")}</legend>
        {form.searches.length === 0 && (
          <p className="rounded-xl border border-dashed border-border bg-surface/30 p-4 text-sm text-muted">
            {t("No searches yet. Add a job title and a location to start.")}
          </p>
        )}
        <ul className="space-y-2">
          {form.searches.map((s, i) => (
            <li key={i}>
              <div className="flex gap-2 max-sm:flex-wrap">
                <input
                  ref={(el) => {
                    termRefs.current[i] = el;
                  }}
                  aria-label={t("Job title or keywords, search {n}", { n: i + 1 })}
                  placeholder={t("Job title or keywords")}
                  value={s.search_term}
                  onChange={(e) => editSearch(i, { search_term: e.target.value })}
                  required
                  maxLength={200}
                  className={INPUT}
                />
                <input
                  aria-label={t("Location, search {n}", { n: i + 1 })}
                  placeholder={t("Location")}
                  value={s.location}
                  onChange={(e) => editSearch(i, { location: e.target.value })}
                  maxLength={200}
                  className={`${INPUT} sm:max-w-48 max-sm:flex-1`}
                />
                <button
                  type="button"
                  onClick={() => edit({ searches: form.searches.filter((_, at) => at !== i) })}
                  aria-label={t("Remove search {n}", { n: i + 1 })}
                  className="shrink-0 rounded-xl px-2.5 text-muted transition-colors hover:bg-surface-hover hover:text-foreground max-sm:min-h-[44px] max-sm:min-w-[44px]"
                >
                  <Trash2 className="mx-auto size-4" />
                </button>
              </div>
              {s.extras.length > 0 && (
                <p className="mt-1 text-xs text-faint">{t("Also set in portals.yml: {keys}", { keys: s.extras.join(", ") })}</p>
              )}
            </li>
          ))}
        </ul>
        <button
          type="button"
          disabled={form.searches.length >= 20}
          onClick={() => {
            const at = form.searches.length;
            edit({ searches: [...form.searches, { from: null, search_term: "", location: form.searches[at - 1]?.location ?? "", extras: [] }] });
            requestAnimationFrame(() => termRefs.current[at]?.focus());
          }}
          className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-text disabled:opacity-50 max-sm:min-h-[44px]"
        >
          <Plus className="size-4" /> {t("Add search")}
        </button>

        <fieldset className="mt-5 min-w-0">
          <legend className="text-sm font-medium">{t("Job sites")}</legend>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            {sites.map(({ id, label }) => (
              <label key={id} className="inline-flex items-center gap-2 text-sm text-muted max-sm:min-h-[44px]">
                <input
                  type="checkbox"
                  checked={form.sites.includes(id)}
                  onChange={(e) => edit({ sites: e.target.checked ? [...form.sites, id] : form.sites.filter((x) => x !== id) })}
                  className="size-4 accent-brand"
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <label className="text-sm">
            <span className="mb-1.5 block font-medium">{t("Posted within (hours)")}</span>
            <input type="number" min={1} max={2160} value={form.hours ?? ""} onChange={(e) => edit({ hours: toNumber(e.target.value) })} className={INPUT} />
          </label>
          <label className="text-sm">
            <span className="mb-1.5 block font-medium">{t("Results per search")}</span>
            <input type="number" min={1} max={200} value={form.results ?? ""} onChange={(e) => edit({ results: toNumber(e.target.value) })} className={INPUT} />
          </label>
          <label className="text-sm">
            <span className="mb-1.5 block font-medium">{t("Indeed and Glassdoor country")}</span>
            <input value={form.country} onChange={(e) => edit({ country: e.target.value })} placeholder="usa" maxLength={200} className={INPUT} />
          </label>
        </div>
      </fieldset>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy !== null || form.searches.length === 0 || form.sites.length === 0}
          className="inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-50 max-sm:min-h-[44px]"
        >
          {busy === "scan" ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
          {busy === "scan" ? t("Scanning job sites…") : dirty ? t("Save and scan") : t("Scan job sites")}
        </button>
        {dirty && (
          <button type="button" disabled={busy !== null} onClick={() => void act("save")} className={SECONDARY}>
            {busy === "save" ? t("Saving…") : t("Save")}
          </button>
        )}
        {busy === "scan" && <span className="text-xs text-faint">{t("This can take a few minutes.")}</span>}
      </div>

      {error && (
        <p role="alert" className="mt-4 whitespace-pre-line break-words rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <div role="status">
        {summary && (
          <p className="mt-4 text-sm text-muted">
            {t("{found} postings found, {added} new added to your pipeline.", { found: summary.found, added: summary.added })}{" "}
            {summary.errors > 0 && <>{t.n(summary.errors, "{n} search failed.", "{n} searches failed.")} </>}
            {summary.added > 0 && (
              <Link href="/pipeline" className="font-medium text-brand-text hover:underline">
                {t("Open the pipeline")}
              </Link>
            )}
          </p>
        )}
      </div>
      {log.length > 0 && (
        <ul className="mt-3 max-h-64 space-y-1 overflow-y-auto rounded-xl border border-border bg-surface/40 p-3 text-xs text-muted">
          {log.map((line, i) => (
            <li key={i} className="break-words">
              {line}
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
