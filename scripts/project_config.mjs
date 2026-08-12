import fs from "node:fs";
import path from "node:path";

export const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

export function loadProjectSpec(root = process.cwd()) {
  const file = path.join(root, "PROJECT_SPEC.json");
  if (!fs.existsSync(file)) throw new Error(`Missing PROJECT_SPEC.json: ${file}`);
  const spec = readJson(file);
  if (typeof spec.title !== "string" || !spec.title.trim() || spec.title.length > 240 || /[\0\r\n]/.test(spec.title)) {
    throw new Error("PROJECT_SPEC.title must be a non-empty single-line string no longer than 240 characters");
  }
  if (spec.titleLines !== undefined && (!Array.isArray(spec.titleLines) || spec.titleLines.length === 0 || spec.titleLines.length > 6
    || spec.titleLines.some((line) => typeof line !== "string" || !line.trim() || line.length > 160 || /[\0\r\n]/.test(line)))) {
    throw new Error("PROJECT_SPEC.titleLines must contain 1-6 non-empty single-line strings");
  }
  if (!Array.isArray(spec.source?.chapters) || spec.source.chapters.length === 0) {
    throw new Error("PROJECT_SPEC.source.chapters must contain at least one chapter");
  }
  if (spec.source.chapters.length > 99 || spec.source.chapters.some((chapter) => typeof chapter?.title !== "string" || !chapter.title.trim()
    || chapter.title.length > 160 || /[\0\r\n]/.test(chapter.title) || typeof chapter?.cue !== "string" || !chapter.cue.trim())) {
    throw new Error("PROJECT_SPEC.source.chapters contains an invalid title or cue");
  }
  return spec;
}
export function toChineseNumber(value) {
  if (!Number.isInteger(value) || value < 1 || value > 99) throw new Error(`chapter number out of range: ${value}`);
  const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
  if (value < 10) return digits[value];
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return `${tens === 1 ? "" : digits[tens]}十${ones === 0 ? "" : digits[ones]}`;
}

export function projectRelative(root, file) {
  const relative = path.relative(root, file);
  assertRelativePath(relative, "project file");
  return relative.split(path.sep).join("/");
}

function assertRelativePath(relative, label) {
  if (typeof relative !== "string" || relative.trim() === "") {
    throw new Error(`${label} path is required`);
  }
  if (path.isAbsolute(relative) || /^[A-Za-z]:[\\/]/.test(relative)) {
    throw new Error(`${label} must be a project-relative path: ${relative}`);
  }
  if (/[\0\r\n]/.test(relative)) throw new Error(`${label} contains forbidden control characters`);
  const normalized = path.normalize(relative);
  if (normalized === ".." || normalized.startsWith(`..${path.sep}`)) {
    throw new Error(`${label} must stay inside the project: ${relative}`);
  }
  return normalized;
}

function assertInsideRoot(root, candidate, label) {
  const absoluteRoot = path.resolve(root);
  const absoluteCandidate = path.resolve(candidate);
  const comparableRoot = process.platform === "win32" ? absoluteRoot.toLowerCase() : absoluteRoot;
  const comparableCandidate = process.platform === "win32" ? absoluteCandidate.toLowerCase() : absoluteCandidate;
  const prefix = comparableRoot.endsWith(path.sep) ? comparableRoot : `${comparableRoot}${path.sep}`;
  if (comparableCandidate !== comparableRoot && !comparableCandidate.startsWith(prefix)) {
    throw new Error(`${label} escapes the project directory: ${candidate}`);
  }
  return absoluteCandidate;
}

export function assertProjectFile(root, relative, label = "project asset") {
  const normalized = assertRelativePath(relative, label);
  const absolute = assertInsideRoot(root, path.resolve(root, normalized), label);
  if (!fs.existsSync(absolute)) throw new Error(`${label} is missing: ${absolute}`);
  const realRoot = fs.realpathSync(root);
  const realFile = fs.realpathSync(absolute);
  assertInsideRoot(realRoot, realFile, label);
  if (!fs.statSync(realFile).isFile()) throw new Error(`${label} is not a file: ${realFile}`);
  return realFile;
}

export function resolveProjectOutput(root, relative, label = "project output", allowedPrefix = null) {
  const normalized = assertRelativePath(relative, label);
  if (allowedPrefix) {
    const allowed = path.normalize(allowedPrefix);
    if (normalized !== allowed && !normalized.startsWith(`${allowed}${path.sep}`)) {
      throw new Error(`${label} must be written below ${allowedPrefix}: ${relative}`);
    }
  }
  const absolute = assertInsideRoot(root, path.resolve(root, normalized), label);
  const parent = path.dirname(absolute);
  const existingAncestor = (() => {
    let current = parent;
    while (!fs.existsSync(current)) {
      const next = path.dirname(current);
      if (next === current) break;
      current = next;
    }
    return current;
  })();
  assertInsideRoot(fs.realpathSync(root), fs.realpathSync(existingAncestor), label);
  return absolute;
}

export function assertSafeId(value, label = "id") {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error(`${label} must contain only letters, numbers, underscores, and hyphens`);
  }
  return value;
}

export function safeJsonForScript(value) {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}
