"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Play } from "lucide-react";
import { useJobs } from "@/components/jobs/job-store";
import { PageFrame } from "@/components/page-frame";
import { CAREER_MODES, findCareerMode } from "@/lib/career-modes.mjs";

const fieldClass =
  "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-brand/50 focus:outline-none";

const GROUPS = [...new Set(CAREER_MODES.map((m) => m.group))];

// Runs any career-ops mode the web has no dedicated worker for, draft-only
// (worker kind "mode"). The output lands in the run log under Workers.
export function StudioView() {
  const params = useSearchParams();
  const router = useRouter();
  const { startJob } = useJobs();
  const [modeId, setModeId] = useState(findCareerMode(params.get("mode"))?.id ?? CAREER_MODES[0].id);
  const [report, setReport] = useState(/^\d{1,5}$/.test(params.get("report") ?? "") ? params.get("report")! : "");
  const [text, setText] = useState("");
  const mode = findCareerMode(modeId)!;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = mode.report ? report.trim() : "";
    const id = startJob({
      title: `${mode.label}${r ? ` · #${r}` : ""}`,
      subtitle: "career-ops mode · draft only",
      kind: "mode",
      input: `${mode.id}${r ? ` #${r}` : ""}`,
      page: "/studio",
      brief: { mode: mode.id, text, report: r },
    });
    if (id) router.push(`/jobs/${id}`);
  };

  return (
    <PageFrame className="max-w-2xl">
      <h1 className="font-display text-2xl tracking-tight text-landing">AI Studio</h1>
      <p className="mt-1 text-sm text-muted">
        Run any other career-ops mode with your AI CLI. Draft only: it never writes files or sends anything. Proposed
        changes and commands appear in the run log for you to apply.
      </p>

      <form onSubmit={submit} className="mt-6 space-y-4">
        <label className="block text-sm">
          <span className="text-foreground">Mode</span>
          <select value={modeId} onChange={(e) => setModeId(e.target.value)} className={fieldClass}>
            {GROUPS.map((g) => (
              <optgroup key={g} label={g}>
                {CAREER_MODES.filter((m) => m.group === g).map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <span className="mt-1 block text-xs text-muted">{mode.description}</span>
        </label>

        {mode.report && (
          <label className="block text-sm">
            <span className="text-foreground">Application # (optional)</span>
            <input
              value={report}
              onChange={(e) => setReport(e.target.value)}
              inputMode="numeric"
              pattern="\d{1,5}"
              placeholder="e.g. 42"
              className={fieldClass}
            />
          </label>
        )}

        <label className="block text-sm">
          <span className="text-foreground">{mode.inputLabel}</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} required={mode.inputRequired} rows={6} className={fieldClass} />
        </label>

        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-1.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          <Play className="size-3.5" /> Run
        </button>
      </form>
    </PageFrame>
  );
}
