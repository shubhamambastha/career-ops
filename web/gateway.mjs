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
const loginPage = (error = "") => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in · career-ops</title><style>
body{font-family:system-ui,sans-serif;background:#0b0b0c;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0}
form{background:#161618;padding:2rem;border-radius:14px;width:min(320px,90vw);display:grid;gap:.75rem;border:1px solid #2a2a2e}
h1{font-size:1.25rem;margin:0 0 .5rem}input,button{font:inherit;padding:.65rem .8rem;border-radius:8px;border:1px solid #333;background:#0f0f10;color:inherit}
button{background:#eee;color:#111;border:0;cursor:pointer;font-weight:600}.err{color:#f87171;font-size:.9rem;margin:0}</style></head>
<body><form method="post" action="/login"><h1>Sign in to career-ops</h1>${error ? `<p class="err">${esc(error)}</p>` : ""}
<label>User<br><input name="user" autocomplete="username" autofocus required style="width:100%;box-sizing:border-box"></label>
<label>Password<br><input name="password" type="password" autocomplete="current-password" required style="width:100%;box-sizing:border-box"></label>
<button>Sign in</button></form></body></html>`;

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
      env: { ...process.env, CAREER_OPS_ROOT: u.root, CAREER_OPS_WEB_ALLOWED_HOSTS: "" },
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
        res.writeHead(401, { "content-type": "text/html" });
        return void res.end(loginPage("Wrong user or password."));
      }
      const token = randomBytes(32).toString("hex");
      sessions.set(token, { name: u.name, expires: Date.now() + SESSION_MS });
      res.writeHead(303, {
        location: "/",
        "set-cookie": `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}`,
      });
      return void res.end();
    }
    if (path === "/login") {
      res.writeHead(200, { "content-type": "text/html" });
      return void res.end(loginPage());
    }
    if (path === "/logout") {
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
  server.listen(port, host, () => console.log(`career-ops gateway: http://${host === "0.0.0.0" ? "localhost" : host}:${port}  (sign out at /logout)`));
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
