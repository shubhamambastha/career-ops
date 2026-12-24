import assert from "node:assert/strict";
import { test } from "node:test";
import { parseGateApprovals } from "../../src/lib/gate-approval.mjs";
import { buildPrompt } from "../../src/lib/run-prompts.mjs";
import { evaluationGateForJob, evaluationNeedsReview, isClearableJob, jobStateLabel } from "../../src/lib/job-gate.mjs";

const stop = { reason: "dealbreaker", message: "Breaks your rule: no relocation." };
const args = { kind: "evaluate", input: "https://example.test/1", memory: "", today: "2026-01-01" };

test("only a well-formed approval is accepted, and an agency stop needs an answer", () => {
  assert.deepEqual(parseGateApprovals(undefined), { ok: true, approvals: [] });
  assert.deepEqual(parseGateApprovals([stop]), { ok: true, approvals: [stop] });
  for (const bad of [null, "yes", [null], [{ ...stop, reason: "anything" }], [{ ...stop, message: " " }], [{ ...stop, message: "x".repeat(1201) }], [{ ...stop, answer: 1 }], Array(6).fill(stop)]) {
    assert.equal(parseGateApprovals(bad).ok, false);
  }
  const agency = { reason: "agency_confirmation", message: "Which agency?" };
  assert.equal(parseGateApprovals([{ ...agency, answer: "  " }]).ok, false);
  assert.equal(parseGateApprovals([{ ...agency, answer: " Acme " }]).approvals[0].answer, "Acme");
});

test("both evaluation prompts carry the approval, and an ordinary run carries none", () => {
  for (const evaluationInstructions of [null, "selected instructions"]) {
    assert.doesNotMatch(buildPrompt({ ...args, evaluationInstructions }), /USER APPROVAL/);
    const prompt = buildPrompt({ ...args, evaluationInstructions, gateApprovals: [stop] });
    assert.match(prompt, /evaluate anyway/);
    assert.ok(prompt.includes(JSON.stringify({ approved_stops: [stop] })));
  }
});

test("a decided stop leaves the review queue but keeps its reason", () => {
  const gated = { kind: "evaluate", status: "gated", gate: { ...stop, confirmationRequired: true }, steps: [], text: "" };
  assert.equal(evaluationNeedsReview(gated), true);
  assert.equal(isClearableJob(gated), false);
  for (const [reviewed, label] of [["approved", "Approved"], ["rejected", "Skipped"]]) {
    const job = { ...gated, reviewed };
    assert.equal(evaluationNeedsReview(job), false);
    assert.equal(isClearableJob(job), true);
    assert.equal(jobStateLabel(job), label);
    assert.equal(evaluationGateForJob(job).message, stop.message);
  }
});
