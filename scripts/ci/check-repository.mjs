import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const required = [
  "README.md", "README.zh-CN.md", "SKILL.md", "LICENSE", "THIRD_PARTY_NOTICES.md",
  "compatibility.json", "package.json", "install.sh", "install.ps1", "doctor.sh", "doctor.ps1",
  "uninstall.sh", "uninstall.ps1", "scripts/doctor.mjs", "scripts/install.mjs", "scripts/uninstall.mjs",
  "scripts/assert_script_approved.mjs", "docs/INSTALLATION.md", "docs/WORKFLOW.md",
  "docs/SCRIPT_APPROVAL.md", "docs/SECURITY_PRIVACY.md", ".github/workflows/ci.yml",
  ".github/workflows/release.yml",
];
const forbiddenDirectories = new Set(["node_modules", "runtime", "browser", "envs", "projects", "renders", "qa", "cache", "temp", "auths", "logs"]);
const forbiddenExtensions = new Set([".mp3", ".m4a", ".wav", ".mp4", ".mov", ".webm", ".png", ".jpg", ".jpeg", ".webp", ".zip", ".exe", ".dll"]);
const secretPatterns = [
  /\b(?:sk|gh[opsu])_[A-Za-z0-9_-]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\b\d{11}@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /(?<![A-Za-z0-9])Bearer\s+[A-Za-z0-9._-]{20,}/i,
  /https?:\/\/[^\s/:]+:[^\s/@]+@/i,
];
const localPatterns = [
  /(?:^|[^A-Za-z0-9_])[A-Za-z]:\\Users\\[^\\\r\n]+(?:\\|$)/i,
  /(?:^|[^A-Za-z0-9_])\/(?:Users|home)\/[^/\s]+(?:\/|$)/,
];
const files = [];

for (const relative of required) {
  if (!fs.existsSync(path.join(root, relative))) throw new Error(`Required repository file is missing: ${relative}`);
}

function walk(directory, relative = "") {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === ".git") continue;
    const nextRelative = relative ? path.join(relative, entry.name) : entry.name;
    if (entry.isDirectory()) {
      if (forbiddenDirectories.has(entry.name)) throw new Error(`Runtime/generated directory must not be published: ${nextRelative}`);
      walk(path.join(directory, entry.name), nextRelative);
    } else if (entry.isFile()) {
      files.push(nextRelative);
    }
  }
}
walk(root);

for (const relative of files) {
  const file = path.join(root, relative);
  const extension = path.extname(relative).toLowerCase();
  const base = path.basename(relative).toLowerCase();
  if (forbiddenExtensions.has(extension)) throw new Error(`Media/binary file must not be published: ${relative}`);
  if (
    base === ".env" || base.startsWith(".env.") || base === "script_approval.json"
    || base === ".npmrc" || base === ".pypirc" || base.endsWith(".kdbx")
  ) throw new Error(`Private/runtime file must not be published: ${relative}`);
  const size = fs.statSync(file).size;
  if (size > 1024 * 1024) throw new Error(`Unexpected file larger than 1 MiB: ${relative}`);
  const bytes = fs.readFileSync(file);
  if (bytes.includes(0)) throw new Error(`Unexpected binary file: ${relative}`);
  const text = bytes.toString("utf8");
  if (Buffer.from(text, "utf8").compare(bytes) !== 0) throw new Error(`File is not valid UTF-8: ${relative}`);
  for (const pattern of [...secretPatterns, ...localPatterns]) {
    if (pattern.test(text)) throw new Error(`Forbidden secret or machine-local value in ${relative}: ${pattern}`);
  }
}

const skill = fs.readFileSync(path.join(root, "SKILL.md"), "utf8");
const match = skill.match(/^---\n([\s\S]*?)\n---\n/);
if (!match) throw new Error("SKILL.md must start with YAML frontmatter");
const keys = match[1].split("\n").filter(Boolean).map((line) => line.split(":", 1)[0].trim()).sort();
if (keys.join(",") !== "description,name") throw new Error("SKILL.md frontmatter may contain only name and description");
if (!/^name:\s*hbg-life-simulation\s*$/m.test(match[1]) || !/^description:\s*\S+/m.test(match[1])) throw new Error("Invalid SKILL.md frontmatter values");

for (const relative of files.filter((file) => file.endsWith(".json"))) {
  JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
}

for (const relative of files.filter((file) => file.endsWith(".md"))) {
  const text = fs.readFileSync(path.join(root, relative), "utf8");
  for (const link of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = link[1].split("#", 1)[0];
    if (!target || /^(?:https?:|mailto:)/i.test(target)) continue;
    const decoded = decodeURIComponent(target);
    if (!fs.existsSync(path.resolve(path.dirname(path.join(root, relative)), decoded))) {
      throw new Error(`Broken local Markdown link in ${relative}: ${target}`);
    }
  }
}

console.log(`Repository integrity: ${files.length} files passed`);
