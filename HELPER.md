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

## Run it on the home server (Ubuntu 26.04)

This lets you open the web app from your phone. Not yet tested on a real server, so check each step as you go.

### 1. Copy the project from the Mac

Stop the web app first, then replace `USER@SERVER` with your server login. Don't use `git clone`: it leaves out the resume, profile, tracker and reports.

```bash
rsync -av --exclude node_modules --exclude .next --exclude .venv-jobspy --exclude .claude/worktrees ~/Documents/code/career-ops/ USER@SERVER:career-ops/
```

**Do this copy only once.** Running it again would overwrite newer server data with the Mac's older files. From here on, track jobs only on the server.

Run everything below **on the server**, over SSH as your normal user, not root.

### 2. Install the tools

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs git xvfb xauth python3-venv
curl -fsSL https://claude.ai/install.sh | bash
curl -fsSL https://tailscale.com/install.sh | sh
```

### 3. Log in to Claude

Open a new SSH session and run `claude`. Open the link it shows on any device, paste the code back, then exit.

### 4. Install and build

Use `npm install` in the main folder, not `npm ci`, which fails if `package-lock.json` is out of date.

```bash
cd ~/career-ops
npm install
npx playwright install --with-deps chromium
npm --prefix web ci
npm --prefix web run build
python3 -m venv .venv-jobspy
.venv-jobspy/bin/pip install python-jobspy
```

Check that the browser works (no error means it does):

```bash
npx playwright screenshot https://example.com /tmp/test.png
```

### 5. Fix the profile paths

The profiles still point to Mac folders. This corrects the main one and asks for a password, so choose a long one:

```bash
node web/gateway.mjs add-user shubham --root ~/career-ops
```

Remove Rajlaxmi's entry from `users/users.json` for now: both profiles would use the server's single Claude login. The data in `users/rajlaxmi/` stays in place.

### 6. Start it automatically

```bash
sudo tee /etc/systemd/system/career-ops.service >/dev/null <<EOF
[Unit]
Description=career-ops
After=network-online.target
Wants=network-online.target

[Service]
User=$USER
WorkingDirectory=$HOME/career-ops
Environment=GATEWAY_PORT=4100
Environment=PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=/usr/bin/xvfb-run -a /usr/bin/node web/gateway.mjs start
Restart=on-failure

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now career-ops
```

### 7. Connect the phone

```bash
sudo tailscale up
sudo tailscale serve --bg 4100
```

The second command prints a private `https://…ts.net` address (it may first ask you to enable HTTPS). Install Tailscale on the phone, sign in to the same account and open that address.

Don't use router port forwarding: the login page doesn't limit password guesses.

### 8. Check that it works

Check the setup, then evaluate one job from the phone to test everything together:

```bash
node doctor.mjs
```

If something fails, watch the app's logs:

```bash
journalctl -u career-ops -f
```

### Update the server later

Commit and push `dev` from the Mac, then run this on the server. It needs its own GitHub access, such as an SSH key.

```bash
cd ~/career-ops
git pull origin dev
npm install
npm --prefix web ci
npm --prefix web run build
sudo systemctl restart career-ops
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
