// Run:  node --test tests/lib/claude-limits.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRateLimitLine } from "../../src/lib/claude-limits.mjs";

// Shape captured from a real Claude Code 2.1 stream-json run.
const REAL = JSON.stringify({
  type: "rate_limit_event",
  rate_limit_info: {
    status: "allowed_warning",
    rateLimitType: "five_hour",
    utilization: 0.9,
    unifiedWindows: {
      five_hour: { utilization: 0.9, resetsAt: 1794041400, status: "allowed_warning", surpassedThreshold: 0.9 },
      seven_day: { utilization: 0.59, resetsAt: 1794150000, status: "allowed" },
    },
  },
});

test("reads both plan windows from a rate_limit_event", () => {
  assert.deepEqual(parseRateLimitLine(REAL, 1), {
    fiveHour: { utilization: 0.9, resetsAt: 1794041400, status: "allowed_warning" },
    sevenDay: { utilization: 0.59, resetsAt: 1794150000, status: "allowed" },
    checkedAt: 1,
  });
});

test("ignores other events, junk and windowless events", () => {
  assert.equal(parseRateLimitLine('{"type":"result"}'), null);
  assert.equal(parseRateLimitLine("not json"), null);
  assert.equal(parseRateLimitLine('{"type":"rate_limit_event","rate_limit_info":{}}'), null);
});

test("clamps utilization into 0..1", () => {
  const line = JSON.stringify({ type: "rate_limit_event", rate_limit_info: { unifiedWindows: { five_hour: { utilization: 1.4 } } } });
  assert.equal(parseRateLimitLine(line)?.fiveHour?.utilization, 1);
  assert.equal(parseRateLimitLine(line)?.sevenDay, null);
});
