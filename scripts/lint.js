/*
 * Minimal project lint: syntax check every JS file, validate the manifest, and
 * verify that every file referenced by the manifest exists.
 * Run with: npm run lint
 */
const { execFileSync } = require("node:child_process");
const { existsSync, readFileSync, readdirSync, statSync } = require("node:fs");
const { join, relative, dirname } = require("node:path");

const root = join(__dirname, "..");
let failed = 0;

function walk(dir, out) {
  for (const entry of readdirSync(dir)) {
    if (entry === "dist" || entry === "node_modules" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    let stat;
    try {
      stat = statSync(full);
    } catch (_) {
      // Files can disappear while a browser profile is being written.
      continue;
    }
    if (stat.isDirectory()) walk(full, out);
    else if (entry.endsWith(".js")) out.push(full);
  }
}

function check(name, fn) {
  try {
    fn();
    console.log("[ok]   " + name);
  } catch (err) {
    failed += 1;
    console.error("[FAIL] " + name + ": " + err.message);
  }
}

const jsFiles = [];
walk(root, jsFiles);
for (const file of jsFiles) {
  check(relative(root, file), () => {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  });
}

const manifestPath = join(root, "manifest.json");
let manifest = null;
check("manifest.json parses", () => {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
});

check("version consistency", () => {
  const constants = readFileSync(join(root, "src/shared/constants.js"), "utf8");
  const runtime = (constants.match(/WAE\.VERSION\s*=\s*"([^"]+)"/) || [])[1];
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (!runtime) throw new Error("WAE.VERSION not found in constants.js");
  if (runtime !== manifest.version) {
    throw new Error(
      "constants.js " + runtime + " != manifest.json " + manifest.version
    );
  }
  if (pkg.version !== manifest.version) {
    throw new Error(
      "package.json " + pkg.version + " != manifest.json " + manifest.version
    );
  }
});

check("no private keys or test artifacts in extension", () => {
  const problems = [];
  if (existsSync(join(root, "test/.tmp"))) problems.push("test/.tmp");
  const scan = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "dist" || entry === "node_modules" || entry.startsWith(".")) {
        continue;
      }
      const full = join(dir, entry);
      let stat;
      try {
        stat = statSync(full);
      } catch (_) {
        continue;
      }
      if (stat.isDirectory()) scan(full);
      else if (/\.(pem|key|p12|pfx)$/i.test(entry)) {
        problems.push(relative(root, full));
      }
    }
  };
  scan(root);
  if (problems.length) {
    throw new Error("remove before loading unpacked: " + problems.join(", "));
  }
});

if (manifest) {
  const refs = new Set();
  if (manifest.background && manifest.background.service_worker) {
    refs.add(manifest.background.service_worker);
  }
  if (manifest.options_page) refs.add(manifest.options_page);
  if (manifest.action && manifest.action.default_popup) refs.add(manifest.action.default_popup);
  for (const value of Object.values(manifest.icons || {})) refs.add(value);
  for (const script of manifest.content_scripts || []) {
    for (const file of script.js || []) refs.add(file);
    for (const file of script.css || []) refs.add(file);
  }
  for (const file of refs) {
    check("exists: " + file, () => {
      if (!existsSync(join(root, file))) throw new Error("missing file");
    });
  }
  for (const file of ["src/inject/wa-js.js", "src/inject/deep.js"]) {
    check("exists: " + file + " (on demand inject)", () => {
      if (!existsSync(join(root, file))) throw new Error("missing file");
    });
  }
}

if (failed) {
  console.error("\n" + failed + " check(s) failed.");
  process.exit(1);
}
console.log("\nAll checks passed.");
