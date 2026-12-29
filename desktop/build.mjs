// Builds the standalone desktop app: web/dist is copied next to this file so
// go:embed can pick it up, the Windows icon and version info are generated, and
// everything is compiled into one executable.
//
//   npm run build            (in web/)
//   node desktop/build.mjs   (here)
//
// go-winres is fetched with go run, so the icon step needs the network the
// first time; without it the executable is still built, just icon-less.
import { cpSync, existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const webDist = join(here, "..", "web", "dist");
const embedDist = join(here, "dist");
const logo = join(here, "..", "web", "public", "logo.png");

if (!existsSync(join(webDist, "index.html"))) {
  console.error("web/dist/index.html missing - run `npm run build` in web/ first");
  process.exit(1);
}

rmSync(embedDist, { recursive: true, force: true });
cpSync(webDist, embedDist, { recursive: true });

if (process.platform === "win32") {
  embedWindowsResource();
}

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

// embedWindowsResource writes rsrc_windows_amd64.syso, which go build picks up
// on its own: the app logo as the executable icon plus the version fields
// Explorer and the task manager show. The favicon and the exe icon are the same
// file on purpose, so the app looks the same in the browser tab and on the
// desktop.
function embedWindowsResource() {
  if (!existsSync(logo)) {
    console.warn(`no icon source at ${logo}, building without an icon`);

    return;
  }

  const version = JSON.parse(readFileSync(join(here, "..", "web", "package.json"), "utf8")).version;
  const winres = spawnSync(
    "go",
    [
      "run", "github.com/tc-hib/go-winres@latest", "simply",
      "--arch", "amd64",
      "--icon", join("..", "web", "public", "logo.png"),
      "--product-name", "Fichero label printer",
      "--file-description", "Fichero label printer app",
      "--original-filename", "fichero-printer.exe",
      "--product-version", version,
      "--file-version", version,
    ],
    { cwd: here, stdio: "inherit" },
  );

  if (winres.status !== 0) {
    console.warn("go-winres failed (needs the network the first time); building without an icon");
    rmSync(join(here, "rsrc_windows_amd64.syso"), { force: true });
  }
}
