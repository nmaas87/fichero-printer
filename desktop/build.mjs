// Builds the standalone desktop app: web/dist is copied next to this file so
// go:embed can pick it up, then everything is compiled into one executable.
//
//   npm run build            (in web/)
//   node desktop/build.mjs   (here)
import { cpSync, existsSync, rmSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const webDist = join(here, "..", "web", "dist");
const embedDist = join(here, "dist");

if (!existsSync(join(webDist, "index.html"))) {
  console.error("web/dist/index.html missing - run `npm run build` in web/ first");
  process.exit(1);
}

rmSync(embedDist, { recursive: true, force: true });
cpSync(webDist, embedDist, { recursive: true });

const out = process.platform === "win32" ? "fichero-printer.exe" : "fichero-printer";
const build = spawnSync("go", ["build", "-trimpath", "-ldflags", "-s -w", "-o", out], {
  cwd: here,
  stdio: "inherit",
});

if (build.status !== 0) {
  console.error("go build failed");
  process.exit(build.status ?? 1);
}

const megabytes = (statSync(join(here, out)).size / 1024 / 1024).toFixed(1);
console.log(`desktop/${out} built (${megabytes} MB)`);
