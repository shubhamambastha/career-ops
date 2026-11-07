/**
 * claude-limits.mjs — the account's real plan limits, as Claude Code reports
 * them. Every `claude -p --output-format stream-json` run emits a
 * `rate_limit_event` carrying the 5-hour and 7-day utilization and reset times;
 * this reads one out of a stream line. Plain module so it is testable as a value.
 */

/**
 * @typedef {{utilization: number, resetsAt: number | null, status: string}} LimitWindow
 * @typedef {{fiveHour: LimitWindow | null, sevenDay: LimitWindow | null, checkedAt: number}} ClaudeLimits
 */

function windowOf(w) {
  if (!w || typeof w !== "object" || typeof w.utilization !== "number") return null;
  return {
    utilization: Math.min(1, Math.max(0, w.utilization)),
    resetsAt: typeof w.resetsAt === "number" ? w.resetsAt : null,
    status: typeof w.status === "string" ? w.status : "unknown",
  };
}

/**
 * @param {string} line - One stream-json line.
 * @param {number} [now]
 * @returns {ClaudeLimits | null} null when the line is not a usable rate_limit_event.
 */
export function parseRateLimitLine(line, now = Date.now()) {
  let ev;
  try {
    ev = JSON.parse(line);
  } catch {
    return null;
  }
  if (ev?.type !== "rate_limit_event") return null;
  const windows = ev.rate_limit_info?.unifiedWindows;
  const fiveHour = windowOf(windows?.five_hour);
  const sevenDay = windowOf(windows?.seven_day);
  return fiveHour || sevenDay ? { fiveHour, sevenDay, checkedAt: now } : null;
}
