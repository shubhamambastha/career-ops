import { spawn } from "node:child_process";
import fs from "node:fs";
import { careerOpsRoot, rootScript } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { coreProfileEnv } from "@/lib/core/profile-path.mjs";
import { parseJobspySummary } from "@/lib/jobspy-config.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ponytail: per-process lock. Each profile has its own server process, so it is
// per profile; it does not see a scan started in a terminal.
let running = false;

// Runs the core's scan-jobspy.mjs and streams its progress as NDJSON: `log`
// lines, then one `done`. Streamed because several searches can outlast a
// browser's wait for a response. Closing the page does not stop the scan: a kill
// could land in the middle of its pipeline write.
export async function POST() {
  const script = rootScript("scan-jobspy");
  if (!fs.existsSync(script)) return Response.json({ error: "scan-jobspy.mjs not found in this checkout." }, { status: 404 });
  if (running) return Response.json({ error: "A JobSpy scan is already running." }, { status: 409 });
  running = true;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      let stdout = "";
      let stderr = "";
      let pending = "";
      let open = true;
      const send = (event: object) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          open = false; // the page went away
        }
      };
      const finish = (failure: string | null) => {
        if (!running) return;
        running = false;
        send({ type: "done", error: failure, summary: parseJobspySummary(stdout) });
        try {
          controller.close();
        } catch {
          /* already cancelled */
        }
      };

      try {
        const child = spawn(process.execPath, [script], {
          cwd: resolveCodeRoot(process.cwd(), process.env),
          env: coreProfileEnv(careerOpsRoot()),
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });
        child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
          stdout += chunk;
          const lines = (pending + chunk).split("\n");
          pending = lines.pop() ?? "";
          for (const line of lines) if (/^\s*(🔍|✅)/u.test(line)) send({ type: "log", line: line.trim() });
        });
        child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
          stderr = (stderr + chunk).slice(-8192);
          for (const line of chunk.split("\n")) if (line.startsWith("⚠️")) send({ type: "log", line: line.trim() });
        });
        child.once("error", (e) => finish(e.message));
        child.once("close", (code) => {
          const said = stderr.split("\n").filter((l) => l.trim() && !/^\s+at\s|^Node\.js v/.test(l)).slice(-2).join("\n");
          finish(code === 0 ? null : said || `scan-jobspy.mjs exited with code ${code}`);
        });
      } catch (e) {
        finish(e instanceof Error ? e.message : "Could not start the scan.");
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}
