import { Radar } from "lucide-react";
import path from "node:path";
import { JobspySection } from "@/components/jobspy-section";
import { PortalsView } from "@/components/portals-view";
import { careerOpsRoot, portalsConfigPath } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { readJobspyForm, type JobspyForm } from "@/lib/jobspy-config.mjs";
import { loadPortalsDocument, watchedCompanies, type WatchedCompany } from "@/lib/portals-config.mjs";
import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";

export const dynamic = "force-dynamic";

function readWatched(): { watched: WatchedCompany[]; jobspy: JobspyForm | null; missing: boolean; error: string | null } {
  const root = careerOpsRoot();
  try {
    // The template ships with the code, which a data-only CAREER_OPS_ROOT does not hold.
    const template = path.join(resolveCodeRoot(process.cwd(), process.env), "templates", "portals.example.yml");
    const { doc, seeded } = loadPortalsDocument(portalsConfigPath(root), template);
    return { watched: seeded ? [] : watchedCompanies(doc), jobspy: seeded ? null : readJobspyForm(doc), missing: seeded, error: null };
  } catch (e) {
    return { watched: [], jobspy: null, missing: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export default async function PortalsPage() {
  const t = await getT();
  const { watched, jobspy, missing, error } = readWatched();
  // Name the file the page reads, which CAREER_OPS_PORTALS can move.
  const target = process.env.CAREER_OPS_PORTALS?.trim() ? portalsConfigPath(careerOpsRoot()) : "portals.yml";
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="flex items-center gap-3">
        <Radar className="size-6 text-brand-text" />
        <h1 className="font-display text-2xl tracking-tight text-landing">{t("Portals")}</h1>
      </div>
      <p className="mt-1.5 max-w-xl text-sm text-muted">
        {t("The companies career-ops watches for new roles. Run a health check to catch company boards that have quietly broken — a broken link means that company silently disappears from every future scan.")}
      </p>
      <p className="mt-1.5 text-xs text-faint">
        {rich(t("Backed by <code>portals.yml</code> — edit it directly or ask the assistant."), {
          code: (c) => <code className="text-muted">{c}</code>,
        })}
      </p>
      {jobspy && (
        <a href="#jobspy" className="mt-3 inline-block text-sm font-medium text-brand-text hover:underline">
          {t("Job site search (JobSpy)")} ↓
        </a>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-600 dark:text-rose-400">
          {rich(t("Could not read <code>portals.yml</code>: {error}"), {
            code: (c) => <code>{c}</code>,
            error,
          })}
        </p>
      )}
      <div className="mt-6">
        <PortalsView watched={watched} missing={missing} target={target} />
      </div>
      {jobspy && (
        <section id="jobspy" aria-labelledby="jobspy-heading" className="mt-10 scroll-mt-20 border-t border-border pt-8">
          <h2 id="jobspy-heading" className="font-display text-xl tracking-tight text-landing">{t("Job site search (JobSpy)")}</h2>
          <p className="mb-5 mt-1.5 max-w-xl text-sm text-muted">
            {t("Search LinkedIn, Indeed, Naukri and other job sites by keyword. New postings that pass your title and location filters go to your pipeline.")}
          </p>
          <JobspySection initial={jobspy} />
        </section>
      )}
    </div>
  );
}
