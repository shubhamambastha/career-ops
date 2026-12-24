"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle, Play, X } from "lucide-react";
import { useT } from "@/components/i18n-provider";
import { usePipeline } from "@/components/pipeline/pipeline-provider";
import { approvalNeedsAnswer, MAX_APPROVAL_ANSWER } from "@/lib/gate-approval.mjs";
import { queueInboxSkip } from "@/lib/inbox-skip-client.mjs";
import { jobResultTargets } from "@/lib/job-result-actions.mjs";
import { useJobs, type Job, type JobGate } from "./job-store";

const secondary = "inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover disabled:opacity-50";

/** The user's decision on a stopped evaluation, with no assistant involved. */
export function GateReviewActions({ job, gate }: { job: Job; gate: JobGate }) {
  const t = useT();
  const router = useRouter();
  const { startJob, markReviewed } = useJobs();
  const { inbox, loading, refetch } = usePipeline();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const deciding = useRef(false);
  const skipChain = useRef(new Map<string, Promise<void>>());

  if (job.reviewed) {
    return (
      <p role="status" className="mt-3 text-sm font-medium text-foreground">
        {job.reviewed === "approved" ? t("You approved this. A new evaluation was started.") : t("You skipped this job.")}
      </p>
    );
  }

  const needsAnswer = approvalNeedsAnswer(gate.reason);

  function approve() {
    if (deciding.current || !job.input) return;
    deciding.current = true;
    const reply = answer.trim();
    const id = startJob({
      title: job.title,
      subtitle: job.subtitle,
      kind: "evaluate",
      input: job.input,
      page: job.page,
      evaluationSections: job.evaluationSections,
      gateApprovals: [...(job.gateApprovals ?? []), { reason: gate.reason, message: gate.message, ...(reply ? { answer: reply } : {}) }],
    });
    if (!id) {
      deciding.current = false;
      return;
    }
    markReviewed(job.id, "approved");
    router.push(`/jobs/${id}`);
  }

  async function reject() {
    if (deciding.current) return;
    deciding.current = true;
    setBusy(true);
    setError("");
    try {
      // A pasted JD's `local:` reference is not a posting URL, so match it exactly.
      const url = jobResultTargets(job, [], inbox).skipUrl ?? inbox.find((item) => !item.done && item.url === job.input)?.url;
      if (url) await queueInboxSkip(skipChain.current, url, true);
      markReviewed(job.id, "rejected");
      refetch();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Could not save the change. Please try again."));
    } finally {
      setBusy(false);
      deciding.current = false;
    }
  }

  return (
    <form className="mt-4" onSubmit={(e) => { e.preventDefault(); approve(); }}>
      {gate.reason !== "dealbreaker" && (
        <label className="mb-3 block text-sm">
          <span className="font-medium text-foreground">
            {needsAnswer ? t("Which agency is this through? Write “direct” if there is none.") : t("Your answer (optional)")}
          </span>
          <input
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            maxLength={MAX_APPROVAL_ANSWER}
            required={needsAnswer}
            className="mt-1 block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busy || !job.input || (needsAnswer && !answer.trim())}
          className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-2 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          <Play className="size-4" aria-hidden="true" /> {t("Evaluate anyway")}
        </button>
        <button type="button" onClick={() => void reject()} disabled={busy || loading} className={secondary}>
          <X className="size-4" aria-hidden="true" /> {busy ? t("Saving…") : t("Skip this job")}
        </button>
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("co-assistant"))} className={secondary}>
          <MessageCircle className="size-4" aria-hidden="true" /> {t("Ask the assistant")}
        </button>
      </div>
      <p className="mt-2 text-xs text-muted">
        {t("Evaluate anyway starts a new AI run.")}
        {gate.reason === "needs_confirmation" && ` ${t("If the posting is closed or could not be read, it will stop again. Paste the job description on the home page instead.")}`}
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{error}</p>}
    </form>
  );
}
