import path from "node:path";
import { careerOpsRoot, portalsConfigPath } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { jobspyRevision, mergeJobspyForm, patchJobspyText, readJobspyForm } from "@/lib/jobspy-config.mjs";
import { readJsonObject } from "@/lib/json-body";
import { loadPortalsDocument, PortalsConfigError } from "@/lib/portals-config.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Saves the `jobspy:` block of portals.yml and nothing else in the file.
export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });

  const file = portalsConfigPath(careerOpsRoot());
  try {
    const template = path.join(resolveCodeRoot(process.cwd(), process.env), "templates", "portals.example.yml");
    const { doc, source, seeded } = loadPortalsDocument(file, template);
    // Seeding here would switch on the template's example companies and filters.
    if (seeded) return Response.json({ error: "There is no portals.yml yet. Set up your portals first." }, { status: 409 });
    if (body.revision !== jobspyRevision(doc)) {
      return Response.json({ error: "portals.yml changed since this page loaded. Reload the page and try again." }, { status: 409 });
    }
    const { block, error } = mergeJobspyForm(doc, body);
    if (!block) return Response.json({ error }, { status: 400 });
    const text = patchJobspyText(source, block);
    if (text === null) {
      return Response.json({ error: "Could not update the jobspy block safely. Edit portals.yml by hand." }, { status: 409 });
    }
    if (text !== source) atomicWriteWithBackup(file, text);
    return Response.json({ ok: true, form: readJobspyForm({ ...doc, jobspy: block }) });
  } catch (e) {
    const invalid = e instanceof PortalsConfigError && e.kind === "invalid-user-config";
    return Response.json({ error: e instanceof Error ? e.message : "write failed" }, { status: invalid ? 409 : 500 });
  }
}
