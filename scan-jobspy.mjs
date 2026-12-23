#!/usr/bin/env node

/**
 * scan-jobspy.mjs — keyword scan of LinkedIn / Indeed / Glassdoor / Google /
 * ZipRecruiter / Naukri / ... through JobSpy (python-jobspy, run in .venv-jobspy).
 *
 * Reads `jobspy:` from portals.yml, runs jobspy_runner.py once per search, and
 * passes every posting through the same gate scan-seek.mjs uses (title_filter,
 * location_filter, blacklist, seen URLs, same company+role). New postings go to
 * data/pipeline.md and scan-history. These are aggregator listings: the
 * pipeline mode confirms each one at the employer before evaluating it.
 *
 * portals.yml:
 *   jobspy:
 *     defaults: { site_name: [indeed, linkedin], results_wanted: 30, hours_old: 72 }
 *     searches:
 *       - { search_term: "frontend engineer", location: "Bangalore", country_indeed: india }
 *
 * Every key in defaults/searches is passed to jobspy.scrape_jobs as-is.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadYaml } from './lib/yaml-document.mjs';
import { appendToPipeline, appendToScanHistory, PORTALS_PATH } from './scan.mjs';
import { createLocalGate, formatLocalSkips, writeRunLog } from './scan-local-lib.mjs';
import { localToday } from './lib/local-today.mjs';
import { printScanSummaryHeader } from './lib/scan-summary-marker.mjs';
import { validateFlags } from './lib/cli-flags.mjs';
import { getCareerOpsRoot } from './path-resolver.mjs';
import { isMainModule } from './lib/is-main-module.mjs';

const run = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PYTHON = process.env.JOBSPY_PYTHON || path.join(HERE, '.venv-jobspy/bin/python');
const RUNNER = path.join(HERE, 'jobspy_runner.py');

const USAGE = `Usage:
  node scan-jobspy.mjs [--dry-run] [--save-jds]

Runs each portals.yml jobspy.searches entry through JobSpy and appends new,
filtered postings to data/pipeline.md. --dry-run prints them without writing.
--save-jds also writes the new offers with their job text (where the site gave
one) to data/jobspy-last.json, for triage. Untrusted external text.
Setup: python3 -m venv .venv-jobspy && .venv-jobspy/bin/pip install python-jobspy`;

/** One JobSpy row → the offer shape the gate and pipeline expect. */
export function toOffer(row) {
  const lo = row.min_amount, hi = row.max_amount;
  const salary = lo || hi
    ? `${row.currency || ''} ${[lo, hi].filter(Boolean).join('-')}${row.interval ? ` /${row.interval}` : ''}`.trim()
    : '';
  return {
    // The employer's own link when JobSpy found one; the aggregator page otherwise.
    url: row.job_url_direct || row.job_url,
    title: row.title || '',
    company: row.company || '',
    location: row.location || (row.is_remote ? 'Remote' : ''),
    salary,
    postedAt: typeof row.date_posted === 'string' ? row.date_posted.slice(0, 10) : '',
    source: `jobspy-${row.site}`,
  };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  if (!existsSync(PYTHON)) {
    console.error(`JobSpy venv not found at ${PYTHON}.\n${USAGE.split('\n').at(-1)}`);
    process.exit(1);
  }
  const portals = existsSync(PORTALS_PATH) ? loadYaml(readFileSync(PORTALS_PATH, 'utf-8')) || {} : {};
  const { defaults = {}, searches = [] } = portals.jobspy || {};
  if (!searches.length) {
    console.error('No jobspy.searches in portals.yml. See the header of scan-jobspy.mjs.');
    process.exit(1);
  }

  const gate = createLocalGate({ config: portals });
  const added = [];
  const jds = [];
  let found = 0;
  let errors = 0;

  for (const search of searches) {
    const kwargs = { ...defaults, ...search };
    console.log(`🔍 ${kwargs.search_term} @ ${kwargs.location || 'anywhere'} [${[].concat(kwargs.site_name || 'all').join(', ')}]`);
    let rows;
    try {
      const { stdout } = await run(PYTHON, [RUNNER, JSON.stringify(kwargs)], { maxBuffer: 50 * 1024 * 1024, timeout: 5 * 60_000 });
      rows = JSON.parse(stdout);
    } catch (err) {
      errors++;
      console.warn(`⚠️  ${kwargs.search_term}: ${(err.stderr || err.message).trim().split('\n').at(-1)}`);
      continue;
    }
    found += rows.length;
    for (const row of rows) {
      const offer = toOffer(row);
      if (!offer.url || gate.check(offer)) continue;
      added.push(offer);
      jds.push({ ...offer, aggregatorUrl: row.job_url, description: row.description || '' });
      console.log(`  ✅ ${offer.company} — ${offer.title} (${offer.source})`);
    }
  }

  if (process.argv.includes('--save-jds')) {
    writeFileSync(path.join(getCareerOpsRoot(), 'data/jobspy-last.json'), JSON.stringify(jds, null, 1));
  }
  if (!dryRun) {
    if (added.length) {
      await appendToPipeline(added);
      await appendToScanHistory(added, localToday(), 'added');
    }
    await writeRunLog({ found, counts: gate.counts, newAdded: added.length, queries: searches.length, errors });
  }

  printScanSummaryHeader('JobSpy Scan', localToday());
  console.log(`Queries:            ${searches.length}`);
  console.log(`Postings fetched:   ${found}`);
  console.log(`New offers:         ${added.length}${dryRun ? ' (dry run, nothing written)' : ''}`);
  const skipped = formatLocalSkips(gate.counts);
  if (skipped) console.log(`Skipped:            ${skipped}`);
  if (errors) console.log(`Errors:             ${errors}`);
  if (errors === searches.length) process.exitCode = 2;
}

if (isMainModule(import.meta.url)) {
  validateFlags(process.argv.slice(2), ['--dry-run', '--save-jds', '--help', '-h'], USAGE);
  main().catch((err) => { console.error('Fatal:', err.message); process.exitCode = 1; });
}
