#!/usr/bin/env node
// gateway.mjs — multi-user login in front of the dashboard.
//
// Each user gets their own dashboard process with its own CAREER_OPS_ROOT, so
// CV, profile, tracker, reports and portals never mix: the isolation is the
// core's own data-root mechanism, not per-request checks scattered through the
// app. This gateway only authenticates and proxies to the logged-in user's port.
//
//   node gateway.mjs add-user <name> [--root <dir>]   create or reset a user
//   node gateway.mjs list                             list users
//   node gateway.mjs start                            run gateway + one app per user
//
// Users live in ../users/users.json (gitignored). Default root: ../users/<name>.
// GATEWAY_PORT (default 3000), GATEWAY_HOST (default 127.0.0.1; 0.0.0.0 for LAN).
// Needs a production build first: `npm run build`.

import { spawn } from "node:child_process";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webDir = dirname(fileURLToPath(import.meta.url));
const usersDir = process.env.GATEWAY_USERS_DIR || resolve(webDir, "..", "users");
const usersFile = join(usersDir, "users.json");
const BASE_PORT = 3101;
const COOKIE = "co_session";

const loadUsers = () => (existsSync(usersFile) ? JSON.parse(readFileSync(usersFile, "utf8")).users : []);
const saveUsers = (users) => {
  mkdirSync(usersDir, { recursive: true });
  writeFileSync(usersFile, JSON.stringify({ users }, null, 2) + "\n", { mode: 0o600 });
};

export function hashPassword(pw) {
  const salt = randomBytes(16).toString("hex");
  return `scrypt$${salt}$${scryptSync(pw, salt, 64).toString("hex")}`;
}
export function verifyPassword(pw, stored) {
  const [, salt, hex] = String(stored).split("$");
  if (!salt || !hex) return false;
  const want = Buffer.from(hex, "hex");
  const got = scryptSync(pw, salt, want.length);
  return timingSafeEqual(got, want);
}

async function promptHidden(label) {
  process.stdout.write(label);
  const { stdin } = process;
  if (!stdin.isTTY) {
    let buf = "";
    for await (const c of stdin) buf += c;
    return buf.split("\n")[0];
  }
  stdin.setRawMode(true);
  stdin.resume();
  let pw = "";
  return new Promise((done) => {
    stdin.on("data", function onData(ch) {
      for (const c of ch.toString("utf8")) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          return done(pw);
        }
        if (c === "\u0003") process.exit(130);
        if (c === "\u007f") pw = pw.slice(0, -1);
        else pw += c;
      }
    });
  });
}

async function addUser(name, rootArg) {
  if (!/^[a-z0-9_-]{1,32}$/i.test(name || "")) throw new Error("Usage: node gateway.mjs add-user <name> [--root <dir>]  (name: letters, digits, - _)");
  const users = loadUsers();
  const existing = users.find((u) => u.name === name);
  const root = rootArg ? resolve(rootArg) : existing?.root ?? join(usersDir, name);
  const pw = await promptHidden(`Password for ${name}: `);
  if (pw.length < 6) throw new Error("Password must be at least 6 characters.");
  mkdirSync(root, { recursive: true });
  const entry = { name, root, passwordHash: hashPassword(pw) };
  saveUsers(existing ? users.map((u) => (u.name === name ? entry : u)) : [...users, entry]);
  console.log(`${existing ? "Updated" : "Added"} ${name} → data root ${root}`);
}

// ponytail: in-memory sessions, so restarting the gateway logs everyone out. Persist to a file if that gets annoying.
const sessions = new Map(); // token -> { name, expires }
const SESSION_MS = 30 * 24 * 3600 * 1000;

const parseCookies = (h = "") =>
  Object.fromEntries(h.split(";").map((p) => p.trim().split("=")).filter(([k]) => k).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));

function sessionUser(req) {
  const s = sessions.get(parseCookies(req.headers.cookie)[COOKIE]);
  if (!s || s.expires < Date.now()) return null;
  return s.name;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · career-ops</title><style>
:root{--bg:#f7f6f3;--surface:#fff;--hover:#efeeea;--border:hsl(40 9% 86%);--fg:hsl(30 10% 11%);--muted:hsl(35 9% 34%);--err:#b91c1c;color-scheme:light}
@media(prefers-color-scheme:dark){:root{--bg:#0a0a0a;--surface:#161616;--hover:#232323;--border:#262626;--fg:#fafafa;--muted:#a1a1aa;--err:#f87171;color-scheme:dark}}
*{box-sizing:border-box}body{font-family:system-ui,sans-serif;background:var(--bg);color:var(--fg);display:grid;place-items:center;min-height:100vh;margin:0;padding:1.5rem}
main{width:min(26rem,100%);display:grid;gap:1.25rem;justify-items:center;text-align:center}
h1{font:400 2rem Georgia,serif;margin:0}ul{list-style:none;margin:0;padding:0;width:100%;display:grid;gap:.6rem}
.card{display:flex;align-items:center;gap:.9rem;padding:.8rem 1rem;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:inherit;text-decoration:none;text-align:left;overflow-wrap:anywhere}
.card:hover{background:var(--hover)}.card small{margin-left:auto;color:var(--muted);white-space:nowrap}
.av{flex:none;display:grid;place-items:center;width:2.5rem;height:2.5rem;border-radius:50%;background:hsl(26 73% 51%);color:hsl(24 30% 12%);font-weight:600;text-transform:uppercase}
form{width:100%;display:grid;gap:.8rem;text-align:left}label{display:grid;gap:.35rem;font-size:.9rem;color:var(--muted)}
input,button{font:inherit;padding:.7rem .8rem;border-radius:8px;width:100%}input{border:1px solid var(--border);background:var(--surface);color:var(--fg)}
button{background:hsl(26 73% 51%);color:hsl(24 30% 12%);border:0;cursor:pointer;font-weight:600}.err{color:var(--err);font-size:.9rem;margin:0}.link{color:var(--muted);font-size:.9rem}
:focus-visible{outline:2px solid hsl(26 73% 51%);outline-offset:2px}</style></head><body><main>${body}</main></body></html>`;

const avatar = (name) => `<span class="av" aria-hidden="true">${esc(name[0])}</span>`;

// The profile already signed in goes straight back in; any other asks for its password.
export const pickerPage = (names, current) =>
  page("Choose a profile", `<h1>Who’s using career-ops?</h1><ul>${names
    .map((n) => `<li><a class="card" href="${n === current ? "/" : `/login?user=${encodeURIComponent(n)}`}">${avatar(n)}<span>${esc(n)}</span>${n === current ? "<small>Signed in</small>" : ""}</a></li>`)
    .join("")}</ul>${current ? '<a class="link" href="/logout">Log out</a>' : ""}`);

export const passwordPage = (name, error = "") =>
  page("Sign in", `${avatar(name)}<h1>${esc(name)}</h1><form method="post" action="/login">
<input type="text" name="user" value="${esc(name)}" autocomplete="username" readonly hidden>
<label>Password<input name="password" type="password" autocomplete="current-password" autofocus required></label>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}<button>Sign in</button></form><a class="link" href="/login">Choose another profile</a>`);

const HTML = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" };

async function readForm(req) {
  let body = "";
  for await (const c of req) {
    body += c;
    if (body.length > 10_000) break;
  }
  return Object.fromEntries(new URLSearchParams(body));
}

// Cross-site form posts to /login or /logout are refused, like the app's own guard does.
function sameOrigin(req) {
  const site = req.headers["sec-fetch-site"];
  if (site) return site === "same-origin" || site === "none";
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function proxy(req, res, port) {
  const headers = { ...req.headers, host: `localhost:${port}` };
  // The app's origin guard compares Origin with Host; the gateway already checked
  // the browser's origin is its own, so re-point it at the upstream host.
  if (headers.origin && sameOrigin(req)) headers.origin = `http://localhost:${port}`;
  const up = http.request({ host: "127.0.0.1", port, method: req.method, path: req.url, headers }, (r) => {
    const h = { ...r.headers };
    if (typeof h.location === "string") h.location = h.location.replace(`http://localhost:${port}`, "");
    res.writeHead(r.statusCode ?? 502, h);
    r.pipe(res);
  });
  up.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end("Your dashboard is still starting (or crashed). Refresh in a few seconds.");
  });
  req.pipe(up);
}

function start() {
  const users = loadUsers();
  if (!users.length) throw new Error("No users yet. Add one: node gateway.mjs add-user <name>");
  if (!existsSync(join(webDir, ".next", "BUILD_ID"))) throw new Error("No production build. Run `npm run build` in web/ first.");

  const ports = new Map();
  const children = users.map((u, i) => {
    const port = BASE_PORT + i;
    ports.set(u.name, port);
    mkdirSync(u.root, { recursive: true });
    const child = spawn(process.execPath, [join(webDir, "server.mjs"), "start", "-p", String(port)], {
      cwd: webDir,
      // Each instance binds loopback only; the gateway is the one door in.
      env: { ...process.env, CAREER_OPS_ROOT: u.root, CAREER_OPS_GATEWAY_USER: u.name, CAREER_OPS_WEB_ALLOWED_HOSTS: "" },
      stdio: ["ignore", "inherit", "inherit"],
      detached: true, // own process group, so stop() also reaches next under server.mjs
    });
    console.log(`  ${u.name}: app on 127.0.0.1:${port}, data root ${u.root}`);
    return child;
  });
  const stop = () => {
    for (const c of children) {
      try {
        process.kill(-c.pid, "SIGTERM");
      } catch {}
    }
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  const server = http.createServer(async (req, res) => {
    const path = (req.url || "/").split("?")[0];
    if (path === "/login" && req.method === "POST") {
      if (!sameOrigin(req)) return void res.writeHead(403).end("cross-origin request refused");
      const { user = "", password = "" } = await readForm(req);
      const u = loadUsers().find((x) => x.name === user.trim());
      if (!u || !ports.has(u.name) || !verifyPassword(password, u.passwordHash)) {
        res.writeHead(401, HTML);
        return void res.end(passwordPage(user.trim() || "?", "Wrong password."));
      }
      sessions.delete(parseCookies(req.headers.cookie)[COOKIE]); // switching ends the previous session
      const token = randomBytes(32).toString("hex");
      sessions.set(token, { name: u.name, expires: Date.now() + SESSION_MS });
      res.writeHead(303, {
        location: "/",
        "set-cookie": `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}`,
      });
      return void res.end();
    }
    if (path === "/login") {
      const wanted = new URL(req.url, "http://x").searchParams.get("user");
      res.writeHead(200, HTML);
      return void res.end(ports.has(wanted) ? passwordPage(wanted) : pickerPage([...ports.keys()], sessionUser(req)));
    }
    if (path === "/logout") {
      if (!sameOrigin(req)) return void res.writeHead(403).end("cross-origin request refused");
      sessions.delete(parseCookies(req.headers.cookie)[COOKIE]);
      res.writeHead(303, { location: "/login", "set-cookie": `${COOKIE}=; Path=/; Max-Age=0` });
      return void res.end();
    }
    const name = sessionUser(req);
    if (!name) {
      if (path.startsWith("/api/")) return void res.writeHead(401, { "content-type": "application/json" }).end('{"error":"not signed in"}');
      res.writeHead(303, { location: "/login" });
      return void res.end();
    }
    proxy(req, res, ports.get(name));
  });

  const host = process.env.GATEWAY_HOST || "127.0.0.1";
  const port = Number(process.env.GATEWAY_PORT || 3000);
  server.listen(port, host, () => console.log(`career-ops gateway: http://${host === "0.0.0.0" ? "localhost" : host}:${port}`));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === "add-user") {
      const r = args.indexOf("--root");
      await addUser(args[0], r >= 0 ? args[r + 1] : undefined);
    } else if (cmd === "list") {
      for (const u of loadUsers()) console.log(`${u.name}\t${u.root}`);
    } else if (cmd === "start") {
      start();
    } else {
      console.log("Usage: node gateway.mjs <add-user <name> [--root <dir>] | list | start>");
      process.exit(cmd ? 1 : 0);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
