import { test } from "node:test";
import assert from "node:assert/strict";
import { loadYaml } from "../../src/lib/core/yaml-document.mjs";
import { jobspyRevision, mergeJobspyForm, parseJobspySummary, patchJobspyText, readJobspyForm } from "../../src/lib/jobspy-config.mjs";

const SOURCE = `# mine
title_filter:
  positive: [Engineer] # keep

# job boards
jobspy:
  defaults:
    site_name: [indeed, linkedin]
    country_indeed: india
    results_wanted: 25
    distance: 10
  searches:
    - { search_term: "Backend", location: "India", hours_old: 24 }
    - { search_term: "Lead", location: "Pune" }

# companies
tracked_companies: []
`;
const doc = loadYaml(SOURCE);

test("saving an untouched form changes no value", () => {
  const { block } = mergeJobspyForm(doc, readJobspyForm(doc));
  assert.deepEqual(block, doc.jobspy);
});

test("an edit replaces only the jobspy block and keeps keys the form does not own", () => {
  const form = readJobspyForm(doc);
  form.sites = ["naukri"];
  form.searches = [{ ...form.searches[0], search_term: 'Node: "senior" #1' }, { from: null, search_term: "New", location: "", proxies: "http://x" }];
  const { block } = mergeJobspyForm(doc, form);
  const text = patchJobspyText(SOURCE, block);
  assert.deepEqual(loadYaml(text).jobspy, {
    defaults: { site_name: ["naukri"], country_indeed: "india", results_wanted: 25, distance: 10 },
    searches: [{ search_term: 'Node: "senior" #1', location: "India", hours_old: 24 }, { search_term: "New" }],
  });
  assert.ok(text.startsWith(SOURCE.slice(0, SOURCE.indexOf("jobspy:"))));
  assert.ok(text.endsWith("\n\n# companies\ntracked_companies: []\n"));
  assert.notEqual(jobspyRevision(loadYaml(text)), form.revision);
});

test("a file without the block gets one, CRLF kept", () => {
  const source = "title_filter:\r\n  positive: [A]\r\n";
  const { block } = mergeJobspyForm(loadYaml(source), { sites: ["indeed"], searches: [{ search_term: "X" }] });
  const text = patchJobspyText(source, block);
  assert.ok(text.startsWith(source));
  assert.ok(!/[^\r]\n/.test(text));
});

test("a shape the text edit cannot place is refused, not guessed", () => {
  assert.equal(patchJobspyText('"jobspy": {}\nother: 1\n', { searches: [] }), null);
});

test("bad input is refused", () => {
  const ok = readJobspyForm(doc);
  for (const patch of [{ sites: [] }, { sites: ["evil"] }, { results: 0 }, { hours: 1.5 }, { results: "9" }, { searches: [{ search_term: " " }] }, { searches: Array(21).fill({ search_term: "x" }) }]) {
    assert.ok(mergeJobspyForm(doc, { ...ok, ...patch }).error, JSON.stringify(patch).slice(0, 60));
  }
});

test("the summary is read from the scanner's own lines", () => {
  assert.deepEqual(parseJobspySummary("Queries:            3\nPostings fetched:   40\nNew offers:         7\nErrors:             1\n"), { found: 40, added: 7, errors: 1 });
  assert.equal(parseJobspySummary("🔍 x\n"), null);
});
