import { cpSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

export function copyStandaloneAssets({ projectRoot = process.cwd(), distDir = process.env.NEXT_DIST_DIR || ".next" } = {}) {
  if (process.env.NEXT_TRACING_ROOT_MODE === "workspace") {
    console.log("[standalone-assets] Skipping workspace-traced CLI build; CLI packaging handles assets");
    return;
  }

  const buildDir = resolve(projectRoot, distDir);
  const standaloneDir = resolve(buildDir, "standalone");

  if (!existsSync(standaloneDir)) {
    console.log(`[standalone-assets] No standalone build found at ${standaloneDir}`);
    return;
  }

  const staticSource = resolve(buildDir, "static");
  const staticDestination = resolve(standaloneDir, distDir, "static");
  if (existsSync(staticSource)) {
    cpSync(staticSource, staticDestination, { recursive: true, force: true });
    console.log(`[standalone-assets] Copied static assets to ${staticDestination}`);
  }

  const publicSource = resolve(projectRoot, "public");
  const publicDestination = resolve(standaloneDir, "public");
  if (existsSync(publicSource)) {
    cpSync(publicSource, publicDestination, { recursive: true, force: true });
    console.log(`[standalone-assets] Copied public assets to ${publicDestination}`);
  }

  // The generated server.js reads PORT before Next loads .env, so `node server.js`
  // ignored .env and fell back to 3000. Load .env.local/.env first (real env wins),
  // and force HOSTNAME=0.0.0.0 because free container panels (stacloud etc.) inject
  // HOSTNAME=<container-id>, which breaks their own reverse proxy.
  const standaloneServer = resolve(standaloneDir, "server.js");
  if (existsSync(standaloneServer)) {
    const marker = "/* 9router: load .env + force bind on all interfaces for panel proxies */";
    const legacy = '/* 9router: force bind on all interfaces for panel proxies */\nprocess.env.HOSTNAME = "0.0.0.0";\n';
    const header = `${marker}
const __9rFs = require("fs"), __9rPath = require("path");
for (const __9rFile of [".env.local", ".env"]) {
  try {
    for (const __9rLine of __9rFs.readFileSync(__9rPath.join(__dirname, __9rFile), "utf8").split(/\\r?\\n/)) {
      let __9rS = __9rLine.trim();
      if (!__9rS || __9rS.startsWith("#")) continue;
      if (__9rS.startsWith("export ")) __9rS = __9rS.slice(7).trim();
      const __9rI = __9rS.indexOf("=");
      if (__9rI <= 0) continue;
      const __9rK = __9rS.slice(0, __9rI).trim();
      let __9rV = __9rS.slice(__9rI + 1).trim();
      if ((__9rV.startsWith('"') && __9rV.endsWith('"')) || (__9rV.startsWith("'") && __9rV.endsWith("'"))) __9rV = __9rV.slice(1, -1);
      if (__9rK && process.env[__9rK] === undefined) process.env[__9rK] = __9rV;
    }
  } catch {}
}
process.env.HOSTNAME = "0.0.0.0";
`;
    let src = readFileSync(standaloneServer, "utf8");
    if (src.startsWith(marker)) {
      if (!src.startsWith(header)) {
        writeFileSync(standaloneServer, header + src.slice(src.indexOf("\nconst path = ")));
        console.log("[standalone-assets] Updated .env loader in standalone server.js");
      }
    } else {
      if (src.startsWith(legacy)) src = src.slice(legacy.length);
      writeFileSync(standaloneServer, header + src);
      console.log("[standalone-assets] Loaded .env and forced HOSTNAME=0.0.0.0 in standalone server.js");
    }
  }

  // Without it beside server.js the standalone build serves requests unsanitized.
  const serverWrapperSource = resolve(projectRoot, "custom-server.js");
  const serverWrapperDestination = resolve(standaloneDir, "custom-server.js");
  if (existsSync(serverWrapperSource)) {
    cpSync(serverWrapperSource, serverWrapperDestination, { force: true });
    console.log(`[standalone-assets] Copied custom-server.js to ${serverWrapperDestination}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(dirname(fileURLToPath(import.meta.url)), "copy-standalone-assets.mjs")) {
  copyStandaloneAssets();
}
