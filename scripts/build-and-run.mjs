#!/usr/bin/env node
/**
 * Build 9Router, then start it — one command, Node or Bun.
 *
 *   node scripts/build-and-run.mjs            # build + start
 *   bun  scripts/build-and-run.mjs            # build + start (Bun runtime)
 *   node scripts/build-and-run.mjs --skip-build   # start only (reuse last build)
 *   node scripts/build-and-run.mjs --port 8080    # extra args go to the server
 *
 * Runtime config (PORT / HOSTNAME / ...) is read from .env.local / .env by
 * custom-server.js; this script also loads them so a standalone start sees the
 * same values. Real environment variables always win.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtime = process.execPath;
const isBun = Boolean(process.versions.bun);
const runtimeName = isBun ? "Bun" : "Node";

const rawArgs = process.argv.slice(2);
if (rawArgs[0] === "--") rawArgs.shift();
const skipBuild = rawArgs.includes("--skip-build");
const serverArgs = rawArgs.filter((arg) => arg !== "--skip-build");

const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const assetsScript = path.join(root, "scripts", "copy-standalone-assets.mjs");

function fail(message, code = 1) {
  console.error(`\n[9router] ${message}\n`);
  process.exit(code);
}

/** Minimal .env reader: .env.local wins over .env, real env still wins over both. */
function readEnvFiles() {
  const out = {};
  for (const file of [".env.local", ".env"]) {
    const filePath = path.join(root, file);
    if (!existsSync(filePath)) continue;
    for (const rawLine of readFileSync(filePath, "utf8").split(/\r?\n/)) {
      let line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("export ")) line = line.slice("export ".length).trim();
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (out[key] === undefined) out[key] = value;
    }
  }
  return out;
}

const env = { ...readEnvFiles(), ...process.env };

function step(label, command, args) {
  console.log(`\n[9router] ${label}`);
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", env });
  if (result.error) fail(`${label} failed: ${result.error.message}`);
  if (result.status !== 0) fail(`${label} exited with code ${result.status}`, result.status ?? 1);
}

if (!skipBuild) {
  if (!existsSync(nextBin)) {
    fail("Next is not installed. Run `npm install` first (or `bun install`).");
  }
  step("Building 9Router", runtime, [nextBin, "build", "--webpack"]);
  if (existsSync(assetsScript)) {
    step("Copying standalone assets", runtime, [assetsScript]);
  }
} else if (!existsSync(path.join(root, ".next"))) {
  fail("--skip-build was given but .next/ does not exist. Run without it once.");
}

const standaloneEntry = path.join(root, ".next", "standalone", "custom-server.js");
const entry = existsSync(standaloneEntry)
  ? standaloneEntry
  : path.join(root, "custom-server.js");

if (!existsSync(entry)) {
  fail("No server entry found. Build first, then start.");
}

// The standalone server only reads PORT/HOSTNAME from the environment, while
// custom-server.js also accepts flags. Mirror the flags into env so both modes
// honour `--port 8080` / `--hostname 0.0.0.0`.
const serverEnv = { ...env };
for (let i = 0; i < serverArgs.length; i++) {
  const arg = serverArgs[i];
  if (arg === "--port" || arg === "-p") serverEnv.PORT = serverArgs[++i] ?? serverEnv.PORT;
  else if (arg.startsWith("--port=")) serverEnv.PORT = arg.slice("--port=".length);
  else if (arg === "--hostname" || arg === "-H") serverEnv.HOSTNAME = serverArgs[++i] ?? serverEnv.HOSTNAME;
  else if (arg.startsWith("--hostname=")) serverEnv.HOSTNAME = arg.slice("--hostname=".length);
}

const port = serverEnv.PORT || "20128";
const hostname = serverEnv.HOSTNAME || "0.0.0.0";
console.log(`\n[9router] Starting with ${runtimeName} → ${path.relative(root, entry)}`);
console.log(`[9router] http://${hostname === "0.0.0.0" ? "localhost" : hostname}:${port}\n`);

const child = spawn(runtime, [entry, ...serverArgs], {
  cwd: root,
  stdio: "inherit",
  env: serverEnv,
});

// Supervisors (Docker, systemd, PM2) signal the parent only — pass it on once.
let stopping = false;
const stop = (signal) => {
  if (stopping) return;
  stopping = true;
  try {
    child.kill(signal);
  } catch {
    // already gone
  }
};
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

child.on("error", (error) => fail(`Could not start server: ${error.message}`));
child.on("exit", (code, signal) => {
  if (signal && !stopping) {
    console.error(`[9router] Server stopped by ${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 0);
});
