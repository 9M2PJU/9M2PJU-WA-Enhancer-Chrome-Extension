/*
 * Build a Chrome Web Store ready zip. Only runtime files are included; the
 * scripts folder, README and package metadata are left out.
 * Run with: npm run package
 */
const { execFileSync } = require("node:child_process");
const { mkdirSync, readFileSync, rmSync, existsSync } = require("node:fs");
const { join } = require("node:path");

const root = join(__dirname, "..");
const dist = join(root, "dist");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const target = join(dist, "waenhancer-web-" + pkg.version + ".zip");

mkdirSync(dist, { recursive: true });
if (existsSync(target)) rmSync(target);

const args = [
  "-r",
  "-q",
  target,
  "manifest.json",
  "assets",
  "src",
  "-x",
  "*.md",
  "-x",
  "*.map"
];

execFileSync("zip", args, { cwd: root, stdio: "inherit" });
console.log("Wrote " + target);
