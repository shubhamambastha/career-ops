# Helper: everyday commands

Quick reference for this setup. Run everything from the project folder:

```bash
cd ~/Documents/code/career-ops
```

## Web app

Start it, then open http://localhost:4100. Press Ctrl+C to stop it.

```bash
GATEWAY_PORT=4100 npm --prefix web run gateway
```

After changing anything in `web/`, rebuild, then restart the app:

```bash
npm --prefix web run build
```

Developer mode (reloads as you edit, no login, opens the main profile) at http://localhost:4110:

```bash
npm --prefix web run dev -- -p 4110
```

If a port is already in use, see what is using it:

```bash
lsof -nP -iTCP:4100 -sTCP:LISTEN
```

Restarting the app signs everyone out.

## Users and passwords

List the users:

```bash
node web/gateway.mjs list
```

Add a user, or reset a password (same command; it asks for the password, and existing data is kept):

```bash
node web/gateway.mjs add-user rajlaxmi
```

Restart the app after adding a new user. A password reset works straight away.

## Choose whose data a command uses

The commands below use the main profile by default. To use Rajlaxmi's data, run this first. It lasts until you close that terminal:

```bash
export CAREER_OPS_ROOT="$PWD/users/rajlaxmi"
```

Go back to the main profile:

```bash
unset CAREER_OPS_ROOT
```

Check that the setup is complete, and which data folder is in use (`data_root`):

```bash
node doctor.mjs --json
```

## Find jobs

Scan the company job boards (add `--dry-run` to preview without saving):

```bash
node scan.mjs
```

Scan LinkedIn, Indeed, Naukri and others through JobSpy (also takes `--dry-run`):

```bash
node scan-jobspy.mjs
```

Check whether a posting is still listed:

```bash
node check-liveness.mjs "PASTE_JOB_URL"
```

"Active" on Internshala, LinkedIn or Naukri only means the ad is still up. Confirm the job on the employer's own site before applying.

## Track applications

Look up a job by company, role or number:

```bash
node find.mjs intrepo
```

Change a job's status, using its report number (add `--dry-run` to preview):

```bash
node set-status.mjs --report 4 Applied --note "Applied on company site"
```

Statuses: Evaluated, Speculative, Applied, Responded, Assessment, Interview, Offer, Hired, Rejected, Discarded, SKIP.

Check the tracker for problems:

```bash
node verify-pipeline.mjs
```

## Ask Claude Code

These need the AI, so type them in Claude Code, not the terminal. Say whose profile to use.

| Type this | What it does |
|---|---|
| `/career-ops` + a job link | Score the job, then make a report and resume |
| `/career-ops pipeline` | Process the jobs waiting in the queue |
| `/career-ops pdf` | Make a resume PDF |
| `/career-ops apply` | Draft application answers (you press Submit yourself) |
| `/career-ops interview-prep` | Prepare for an interview |

## Update from the original project

See what's new without changing anything:

```bash
./sync-upstream.sh --dry
```

Merge it in (commit your own changes first):

```bash
./sync-upstream.sh
```

## Where things are

Rajlaxmi's files are in `users/rajlaxmi/`; the main profile uses the same names in the project folder.

| File | What it holds |
|---|---|
| `cv.md` | Resume text |
| `config/profile.yml` | Contact details, targets, links |
| `portals.yml` | Companies and searches to scan |
| `data/applications.md` | Tracker (change it with `set-status.mjs`) |
| `data/pipeline.md` | Jobs waiting to be scored |
| `reports/` | Job evaluations |
| `output/` | Resume PDFs |
