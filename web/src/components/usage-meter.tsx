"use client";

import { useEffect, useState } from "react";
import { Gauge, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/components/i18n-provider";
import { intlLocale, type T } from "@/lib/i18n";

type PlanRow = { label: string; percent: number; resets: string | null };
type Usage = { window5h: { tokens: number }; window7d: { tokens: number }; plan?: { rows: PlanRow[] } | null };
// Fork: on-demand plan limits from /api/usage/limits (a tiny `claude -p` call).
type LimitWindow = { utilization: number; resetsAt: number | null; status: string };
type Limits = { fiveHour: LimitWindow | null; sevenDay: LimitWindow | null; checkedAt: number };

const LIMITS_KEY = "career-ops:plan-limits";

function resetLabel(resetsAt: number | null): string {
  if (!resetsAt) return "";
  const d = new Date(resetsAt * 1000);
  const sameDay = d.toDateString() === new Date().toDateString();
  return ` · resets ${sameDay ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { weekday: "short", hour: "numeric" })}`;
}

// "Current session" -> "Session", "Current week (all models)" -> "Week",
// "Current week (Fable)" -> "Week · Fable".
function planLabel(t: T, label: string): string {
  const m = label.replace(/^Current\s+/i, "").match(/^(\w+)\s*(?:\((.*)\))?$/);
  if (!m) return label;
  const rawHead = m[1][0].toUpperCase() + m[1].slice(1);
  const head = rawHead === "Session" ? t("Session") : rawHead === "Week" ? t("Week") : rawHead;
  return m[2] && !/^all models$/i.test(m[2]) ? `${head} · ${m[2]}` : head;
}

// Soft total-activity budgets, including Claude cache reads. Persisted
// `career-ops:usage-budget` values remain authoritative, so users who calibrated
// this brake signal to their plan keep their own ceilings.
const DEFAULT_BUDGET = { w5: 140_000_000, w7: 1_000_000_000 };

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return `${n}`;
}
function tone(pct: number): string {
  if (pct >= 85) return "bg-red-400";
  if (pct >= 60) return "bg-amber-400";
  return "bg-emerald-400";
}

export function UsageMeter() {
  const t = useT();
  const [data, setData] = useState<Usage | null>(null);
  const [cli, setCli] = useState<string | null>(null);
  const [budget, setBudget] = useState(DEFAULT_BUDGET);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [limitsError, setLimitsError] = useState<string | null>(null);

  const refreshLimits = async () => {
    setRefreshing(true);
    setLimitsError(null);
    try {
      const r = await fetch("/api/usage/limits", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Couldn't read plan limits");
      setLimits(d);
      try { localStorage.setItem(LIMITS_KEY, JSON.stringify(d)); } catch { /* ignore */ }
    } catch (e) {
      setLimitsError(e instanceof Error ? e.message : "Couldn't read plan limits");
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    try {
      const cfg = localStorage.getItem("career-ops:config");
      setCli(cfg ? JSON.parse(cfg).cliId || null : null);
      const b = localStorage.getItem("career-ops:usage-budget");
      if (b) setBudget({ ...DEFAULT_BUDGET, ...JSON.parse(b) });
      const l = localStorage.getItem(LIMITS_KEY);
      if (l) setLimits(JSON.parse(l));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/usage")
        .then((r) => r.json())
        .then((d) => {
          if (alive) setData(d);
        })
        .catch(() => {});
    load();
    const id = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  // The usage source is Claude's local logs; only meaningful when Claude is the CLI.
  if (cli && cli !== "claude") return null;
  if (!data && !limits) return null;

  // Real plan limits when the Claude CLI answered; otherwise the token estimate.
  // A manual refresh (fork) wins over both.
  const planRows = data?.plan?.rows ?? [];
  const tokens5h = data?.window5h?.tokens ?? 0;
  const tokens7d = data?.window7d?.tokens ?? 0;
  // A zero estimate still paints a 2% bar. Hide it until a plan or any tokens exist.
  if (!limits && planRows.length === 0 && tokens5h === 0 && tokens7d === 0) return null;
  const rows = limits
    ? [
        { label: t("5h"), w: limits.fiveHour },
        { label: t("7d"), w: limits.sevenDay },
      ].map(({ label, w }) => {
        const pct = Math.round((w?.utilization ?? 0) * 100);
        return { label, pct, text: w ? `${pct}%` : "—", title: w ? `${pct}% of your ${label} plan limit used${resetLabel(w.resetsAt)}` : "Not reported" };
      })
    : planRows.length
    ? planRows.map((r) => ({
        label: planLabel(t, r.label),
        pct: Math.min(100, Math.round(r.percent)),
        text: `${Math.round(r.percent)}%`,
        title: r.resets
          ? t("{percent}% of your plan limit used, resets {resets}", { percent: r.percent, resets: r.resets })
          : t("{percent}% of your plan limit used", { percent: r.percent }),
      }))
    : [
        { label: t("5h"), tokens: tokens5h, budget: budget.w5 },
        { label: t("7d"), tokens: tokens7d, budget: budget.w7 },
      ].map((r) => {
        const pct = Math.min(100, Math.round((r.tokens / r.budget) * 100));
        return {
          label: r.label,
          pct,
          text: `${fmt(r.tokens)} · ${pct}%`,
          title: t("{tokens} tokens in the last {window} (estimate; plan limits are unavailable)", {
            tokens: r.tokens.toLocaleString(intlLocale(t.locale)),
            window: r.label,
          }),
        };
      });

  return (
    <div className="border-t border-border pt-3">
      <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-faint">
        <Gauge className="size-3" /> {t("Usage")}
        <button
          type="button"
          onClick={refreshLimits}
          disabled={refreshing}
          title="Check real plan limits with Claude Code"
          aria-label="Refresh usage limits"
          className="ml-auto rounded p-0.5 text-faint transition-colors hover:text-foreground disabled:opacity-50"
        >
          <RefreshCw className={cn("size-3", refreshing && "motion-safe:animate-spin")} />
        </button>
      </div>
      <div className="space-y-2 px-1">
        {rows.map((r) => (
          <div key={r.label} title={r.title}>
            <div className="flex items-center justify-between text-[10px] text-faint">
              <span>{r.label}</span>
              <span className="tabular-nums">{r.text}</span>
            </div>
            <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-surface-hover">
              <div
                className={cn("h-full rounded-full transition-all", tone(r.pct))}
                style={{ width: `${Math.max(r.pct, 2)}%` }}
              />
            </div>
          </div>
        ))}
        {(limits || limitsError) && (
          <p className="text-[10px] text-faint" role="status">
            {limitsError ?? `Plan limits · checked ${new Date(limits!.checkedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
          </p>
        )}
      </div>
    </div>
  );
}
