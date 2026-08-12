import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { assertProjectFile, resolveProjectOutput } from "./project_config.mjs";
import { resolveRuntimeTool } from "./runtime_config.mjs";
import { assertScriptApproved } from "./script_approval.mjs";

function parseArguments(raw) {
  const positional = [];
  let project = process.env.HBG_PROJECT_DIR || null;
  for (let index = 0; index < raw.length; index += 1) {
    const value = raw[index];
    if (value === "--project") {
      if (!raw[index + 1]) throw new Error("--project requires a directory");
      project = raw[index + 1];
      index += 1;
    } else if (value.startsWith("--project=")) {
      project = value.slice("--project=".length);
    } else {
      positional.push(value);
    }
  }
  if (positional.length < 3) {
    throw new Error("usage: make_contact_sheet.mjs OUTPUT.jpg COLS IMAGE... [--project PROJECT_DIR]");
  }
  return { project, positional };
}

function findProjectRoot(starts) {
  for (const start of starts.filter(Boolean)) {
    let current = path.resolve(start);
    while (!fs.existsSync(current)) {
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
    if (fs.existsSync(current) && fs.statSync(current).isFile()) current = path.dirname(current);
    while (true) {
      if (fs.existsSync(path.join(current, "SCRIPT.md")) && fs.existsSync(path.join(current, "PROJECT_SPEC.json"))) {
        return fs.realpathSync(current);
      }
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  throw new Error("unable to locate the project root; pass --project PROJECT_DIR");
}

function toRelative(root, value, label) {
  if (typeof value !== "string" || value.trim() === "" || /[\0\r\n]/u.test(value)) {
    throw new Error(`${label} must be a non-empty path without control characters`);
  }
  const absolute = path.resolve(value);
  const relative = path.relative(root, absolute);
  if (relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${label} must stay inside the project directory`);
  }
  return relative;
}

function assertSafeExistingOutput(root, candidate, label) {
  let stat;
  try {
    stat = fs.lstatSync(candidate);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`${label} must be a regular file, not a link or directory`);
  const relative = path.relative(fs.realpathSync(root), fs.realpathSync(candidate));
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${label} resolves outside the project directory`);
  }
}

const { project: projectArg, positional } = parseArguments(process.argv.slice(2));
const [outputArg, columnsArg, ...imageArgs] = positional;
if (imageArgs.length > 256) throw new Error("contact sheets are limited to 256 input images");
const columns = Number(columnsArg);
if (!Number.isInteger(columns) || columns < 1 || columns > 32) throw new Error("COLS must be an integer between 1 and 32");

const outputAbsolute = path.resolve(outputArg);
const projectDir = projectArg
  ? findProjectRoot([projectArg])
  : findProjectRoot([path.dirname(outputAbsolute), ...imageArgs.map((value) => path.dirname(path.resolve(value))), process.cwd()]);
assertProjectFile(projectDir, "SCRIPT.md", "approved script");
if (fs.existsSync(path.join(projectDir, "SCRIPT_APPROVAL.json"))) assertProjectFile(projectDir, "SCRIPT_APPROVAL.json", "script approval record");
assertScriptApproved(projectDir);

const outputRelative = toRelative(projectDir, outputAbsolute, "OUTPUT");
const extension = path.extname(outputRelative).toLowerCase();
if (!new Set([".jpg", ".jpeg", ".png"]).has(extension)) throw new Error("OUTPUT must be a JPG or PNG file");
const output = resolveProjectOutput(projectDir, outputRelative, "contact sheet output");
assertSafeExistingOutput(projectDir, output, "contact sheet output");
const images = imageArgs.map((value, index) => assertProjectFile(
  projectDir,
  toRelative(projectDir, path.resolve(value), `IMAGE ${index + 1}`),
  `contact sheet image ${index + 1}`,
));
fs.mkdirSync(path.dirname(output), { recursive: true });

const rows = Math.ceil(images.length / columns);
const cellWidth = 480;
const cellHeight = 270;
const padding = 4;
const margin = 8;
const filters = images.map((_, index) => `[${index}:v]scale=${cellWidth}:${cellHeight}:force_original_aspect_ratio=decrease,pad=${cellWidth}:${cellHeight}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[v${index}]`);
const layout = images.map((_, index) => {
  const column = index % columns;
  const row = Math.floor(index / columns);
  return `${margin + column * (cellWidth + padding)}_${margin + row * (cellHeight + padding)}`;
}).join("|");
const targetWidth = 2 * margin + columns * cellWidth + (columns - 1) * padding;
const targetHeight = 2 * margin + rows * cellHeight + (rows - 1) * padding;
if (targetWidth > 32768 || targetHeight > 32768) throw new Error("contact sheet dimensions exceed the 32768-pixel safety limit");
if (images.length === 1) {
  filters.push(`[v0]pad=${targetWidth}:${targetHeight}:${margin}:${margin}:black[out]`);
} else {
  filters.push(`${images.map((_, index) => `[v${index}]`).join("")}xstack=inputs=${images.length}:layout=${layout}:fill=black,pad=${targetWidth}:${targetHeight}:0:0:black[out]`);
}

const ffmpeg = resolveRuntimeTool("ffmpeg", "FFMPEG_BIN");
const args = ["-hide_banner", "-loglevel", "error", "-y"];
for (const image of images) args.push("-i", image);
args.push("-filter_complex", filters.join(";"), "-map", "[out]", "-frames:v", "1");
if (extension === ".jpg" || extension === ".jpeg") args.push("-q:v", "2");
args.push(output);
const result = spawnSync(ffmpeg, args, { stdio: "inherit", shell: false });
if (result.error) throw new Error(`FFmpeg could not start: ${result.error.message}`);
if (result.status !== 0) throw new Error(`contact sheet creation failed with exit ${result.status}`);
if (!fs.existsSync(output) || fs.statSync(output).size === 0) throw new Error(`contact sheet is missing or empty: ${output}`);
console.log(output);
