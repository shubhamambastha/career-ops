import os from "node:os";
import { resolveCliOrFallback } from "@/lib/clis";
import { spawnHeadlessCli } from "@/lib/spawn-cli.mjs";
import { spillOversizedPrompt } from "@/lib/oversized-prompt.mjs";
import { scopeFrom } from "@/lib/claude-invocation.mjs";
import { CAPS } from "@/lib/worker-capabilities.mjs";
import { parseRateLimitLine, type ClaudeLimits } from "@/lib/claude-limits.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Real plan limits: start a one-word `claude -p` run and stop it as soon as
// Claude Code reports the account's rate_limit_event (sent before the reply),
// so a refresh costs almost nothing. No tools, no MCP, run outside the repo.
const SCOPE = scopeFrom("Read");

export async function POST() {
  const resolved = resolveCliOrFallback("claude");
  if (!resolved || resolved.spec.id !== "claude") {
    return Response.json({ error: "Claude Code isn't installed, so plan limits can't be read." }, { status: 404 });
  }
  const buildArgs = (prompt: string) => [
    "-p", prompt,
    "--output-format", "stream-json", "--verbose",
    "--model", "haiku",
    "--strict-mcp-config",
    "--allowedTools", SCOPE.allowed,
    "--disallowedTools", SCOPE.disallowed,
  ];
  const fencing = { cliId: "claude", capabilities: CAPS.localReadOnly };
  let child;
  let spill: ReturnType<typeof spillOversizedPrompt> | undefined;
  try {
    // The prompt is one word, so this never spills; upstream requires every CLI route to go through it.
    spill = spillOversizedPrompt({ prompt: "ok", buildArgs, binPath: resolved.binPath, fencing, root: os.tmpdir() });
    child = spawnHeadlessCli(resolved.binPath, spill.args, { cwd: os.tmpdir(), env: process.env }, fencing);
  } catch (e) {
    spill?.cleanup?.();
    return Response.json({ error: e instanceof Error ? e.message : "failed to start Claude Code" }, { status: 500 });
  }
  child.stdout.setEncoding("utf8");

  const limits = await new Promise<ClaudeLimits | null>((resolve) => {
    let buf = "";
    const done = (value: ClaudeLimits | null) => {
      clearTimeout(timer);
      try { child.kill("SIGTERM"); } catch { /* already gone */ }
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 45_000);
    child.stdout.on("data", (chunk: string) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf("\n")) !== -1) {
        const found = parseRateLimitLine(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        if (found) return done(found);
      }
    });
    child.on("error", () => done(null));
    child.on("close", () => done(parseRateLimitLine(buf.trim())));
  });
  spill?.cleanup?.();

  if (!limits) {
    return Response.json({ error: "Claude Code didn't report plan limits. Is it signed in with a Claude subscription?" }, { status: 502 });
  }
  return Response.json(limits);
}
