// The `jobspy:` block of portals.yml, as the Portals page edits it.
// scan-jobspy.mjs passes every key in it to JobSpy as-is, so the form owns only
// the keys below and every other key is kept from the file, never taken from
// the request.
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import * as yaml from "js-yaml";
import { loadYaml } from "./core/yaml-document.mjs";
import { isMapping } from "./portals-config.mjs";
import { JOBSPY_SITES } from "./jobspy-sites.mjs";

const LIMITS = { searches: 20, text: 200, results: 200, hours: 24 * 90 };

/**
 * @typedef {{ from: number | null, search_term: string, location: string, extras: string[] }} JobspySearch
 * @typedef {{ sites: string[], country: string, results: number | null, hours: number | null, searches: JobspySearch[], revision: string }} JobspyForm
 */

const blockOf = (doc) => (isMapping(doc.jobspy) ? doc.jobspy : {});
const searchesOf = (block) => (Array.isArray(block.searches) ? block.searches.filter(isMapping) : []);

/** Identifies the block the form was read from, so a save never lands on a newer one. */
export function jobspyRevision(doc) {
  return createHash("sha256").update(JSON.stringify(doc.jobspy ?? null)).digest("hex").slice(0, 16);
}

/**
 * @param {Record<string, unknown>} doc Parsed portals.yml.
 * @returns {JobspyForm}
 */
export function readJobspyForm(doc) {
  const block = blockOf(doc);
  const configured = isMapping(doc.jobspy);
  const defaults = isMapping(block.defaults) ? block.defaults : {};
  const known = JOBSPY_SITES.map((s) => s.id);
  // An absent site_name means every site to JobSpy.
  const sites = defaults.site_name == null ? (configured ? known : ["indeed", "linkedin"]) : [].concat(defaults.site_name).map(String);
  const number = (value, fallback) => (Number.isFinite(value) ? value : configured ? null : fallback);
  return {
    sites,
    country: String(defaults.country_indeed ?? ""),
    results: number(defaults.results_wanted, 25),
    hours: number(defaults.hours_old, 72),
    searches: searchesOf(block).map((s, from) => ({
      from,
      search_term: String(s.search_term ?? ""),
      location: String(s.location ?? ""),
      extras: Object.keys(s).filter((k) => k !== "search_term" && k !== "location"),
    })),
    revision: jobspyRevision(doc),
  };
}

const text = (value) => (typeof value === "string" ? value.trim().slice(0, LIMITS.text) : "");
const put = (target, key, value) => {
  if (value === "" || value === null) delete target[key];
  else target[key] = value;
};

/** A whole number in range, null when blank, undefined when invalid. */
function count(value, max) {
  if (value === null || value === undefined || value === "") return null;
  return Number.isInteger(value) && value >= 1 && value <= max ? value : undefined;
}

/**
 * The new `jobspy` block for a submitted form, or the reason it is refused.
 *
 * @param {Record<string, unknown>} doc
 * @param {Record<string, unknown>} body
 * @returns {{ block: Record<string, unknown>, error?: undefined } | { error: string, block?: undefined }}
 */
export function mergeJobspyForm(doc, body) {
  const current = blockOf(doc);
  const defaults = isMapping(current.defaults) ? { ...current.defaults } : {};
  // A site the page does not know (a newer JobSpy) is accepted only if the file already has it.
  const allowed = new Set([...JOBSPY_SITES.map((s) => s.id), ...readJobspyForm(doc).sites]);
  const sites = Array.isArray(body.sites) ? [...new Set(body.sites)] : [];
  if (!sites.length) return { error: "Choose at least one job site." };
  if (!sites.every((s) => allowed.has(s))) return { error: "Unknown job site." };
  const results = count(body.results, LIMITS.results);
  if (results === undefined) return { error: `Results per search must be a whole number from 1 to ${LIMITS.results}.` };
  const hours = count(body.hours, LIMITS.hours);
  if (hours === undefined) return { error: `Posted within must be a whole number of hours from 1 to ${LIMITS.hours}.` };

  const rows = Array.isArray(body.searches) ? body.searches : [];
  if (rows.length > LIMITS.searches) return { error: `Use at most ${LIMITS.searches} searches.` };
  const existing = searchesOf(current);
  const searches = [];
  for (const row of rows) {
    if (!isMapping(row) || !text(row.search_term)) return { error: "Every search needs a job title or keywords." };
    const search = { ...(Number.isInteger(row.from) ? existing[row.from] : undefined) };
    search.search_term = text(row.search_term);
    put(search, "location", text(row.location));
    searches.push(search);
  }

  defaults.site_name = sites;
  put(defaults, "country_indeed", text(body.country));
  put(defaults, "results_wanted", results);
  put(defaults, "hours_old", hours);
  return { block: { ...current, defaults, searches } };
}

/**
 * portals.yml text with only the `jobspy:` block replaced; every line outside it
 * stays byte-for-byte. Null when the result would not parse to exactly that
 * change (an unusual file shape), so the caller can refuse instead of guessing.
 *
 * @param {string} source
 * @param {Record<string, unknown>} block
 * @returns {string | null}
 */
export function patchJobspyText(source, block) {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const dumped = yaml.dump({ jobspy: block }, { lineWidth: -1, noRefs: true, flowLevel: 3 }).trimEnd().split("\n");
  const head = lines.findIndex((l) => /^jobspy\s*:/.test(l));
  if (head < 0) {
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    lines.push("", ...dumped, "");
  } else {
    let end = head + 1;
    while (end < lines.length && !/^[^\s#-]/.test(lines[end])) end++;
    // Blank lines and comments after the block introduce whatever comes next.
    while (end > head + 1 && /^\s*(#|$)/.test(lines[end - 1])) end--;
    lines.splice(head, end - head, ...dumped);
  }
  const next = lines.join(eol);
  try {
    return isDeepStrictEqual(loadYaml(next), { ...loadYaml(source), jobspy: block }) ? next : null;
  } catch {
    return null;
  }
}

/**
 * The totals scan-jobspy.mjs prints at the end of a run; null when it never got there.
 *
 * @param {string} stdout
 * @returns {{ found: number, added: number, errors: number } | null}
 */
export function parseJobspySummary(stdout) {
  const value = (label) => {
    const m = stdout.match(new RegExp(`^${label}:\\s+(\\d+)`, "m"));
    return m ? Number(m[1]) : null;
  };
  const found = value("Postings fetched");
  const added = value("New offers");
  return found === null || added === null ? null : { found, added, errors: value("Errors") ?? 0 };
}
