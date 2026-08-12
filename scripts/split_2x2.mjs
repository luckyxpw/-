import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { assertProjectFile, assertSafeId, resolveProjectOutput } from "./project_config.mjs";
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
  if (positional.length < 3 || positional.length > 6) {
    throw new Error("usage: split_2x2.mjs INPUT OUTPUT_DIR PREFIX [OUTER_MARGIN=8] [GUTTER=8] [ORIENTATION=landscape] [--project PROJECT_DIR]");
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

function positiveInteger(value, label, { allowZero = false } = {}) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < (allowZero ? 0 : 1) || number > 16384) {
    throw new Error(`${label} must be ${allowZero ? "a non-negative" : "a positive"} integer`);
  }
  return number;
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

function run(command, args, label, options = {}) {
  const result = spawnSync(command, args, {
    encoding: options.encoding ?? "utf8",
    stdio: options.stdio,
    maxBuffer: 16 * 1024 * 1024,
    shell: false,
  });
  if (result.error) throw new Error(`${label} could not start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} failed with exit ${result.status}: ${String(result.stderr ?? "").trim()}`);
  return result;
}

const { project: projectArg, positional } = parseArguments(process.argv.slice(2));
const [inputArg, outputDirArg, prefixArg, outerArg = "8", gutterArg = "8", orientation = "landscape"] = positional;
const inputAbsolute = path.resolve(inputArg);
const outputDirAbsolute = path.resolve(outputDirArg);
const projectDir = projectArg
  ? findProjectRoot([projectArg])
  : findProjectRoot([outputDirAbsolute, path.dirname(inputAbsolute), process.cwd()]);
assertProjectFile(projectDir, "SCRIPT.md", "approved script");
if (fs.existsSync(path.join(projectDir, "SCRIPT_APPROVAL.json"))) assertProjectFile(projectDir, "SCRIPT_APPROVAL.json", "script approval record");
assertScriptApproved(projectDir);

const input = assertProjectFile(projectDir, toRelative(projectDir, inputAbsolute, "INPUT"), "2x2 source image");
const prefix = assertSafeId(prefixArg, "PREFIX");
const outer = positiveInteger(outerArg, "OUTER_MARGIN", { allowZero: true });
const gutter = positiveInteger(gutterArg, "GUTTER", { allowZero: true });
const dimensionsByOrientation = {
  landscape: { width: 1920, height: 1080 },
  portrait: { width: 1080, height: 1920 },
};
const outputDimensions = dimensionsByOrientation[orientation];
if (!outputDimensions) throw new Error("ORIENTATION must be landscape or portrait");

const outputDirRelative = toRelative(projectDir, outputDirAbsolute, "OUTPUT_DIR");
const outputs = [1, 2, 3, 4].map((number) => resolveProjectOutput(
  projectDir,
  path.join(outputDirRelative, `${prefix}-${String(number).padStart(2, "0")}.png`),
  `panel ${number} output`,
));
outputs.forEach((output, index) => assertSafeExistingOutput(projectDir, output, `panel ${index + 1} output`));
fs.mkdirSync(path.dirname(outputs[0]), { recursive: true });

const ffprobe = resolveRuntimeTool("ffprobe", "FFPROBE_BIN");
const ffmpeg = resolveRuntimeTool("ffmpeg", "FFMPEG_BIN");
const probe = run(ffprobe, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", input], "probe 2x2 source");
const stream = JSON.parse(probe.stdout).streams?.[0];
const width = positiveInteger(stream?.width, "source width");
const height = positiveInteger(stream?.height, "source height");
const panelWidth = Math.floor((width - 2 * outer - gutter) / 2);
const panelHeight = Math.floor((height - 2 * outer - gutter) / 2);
if (panelWidth < 1 || panelHeight < 1) throw new Error("margins and gutter leave no usable panel area");
const x2 = outer + panelWidth + gutter;
const y2 = outer + panelHeight + gutter;
const { width: outputWidth, height: outputHeight } = outputDimensions;
const filter = [
  `[0:v]crop=${panelWidth}:${panelHeight}:${outer}:${outer},scale=${outputWidth}:${outputHeight}:force_original_aspect_ratio=increase,crop=${outputWidth}:${outputHeight}[p1]`,
  `[0:v]crop=${panelWidth}:${panelHeight}:${x2}:${outer},scale=${outputWidth}:${outputHeight}:force_original_aspect_ratio=increase,crop=${outputWidth}:${outputHeight}[p2]`,
  `[0:v]crop=${panelWidth}:${panelHeight}:${outer}:${y2},scale=${outputWidth}:${outputHeight}:force_original_aspect_ratio=increase,crop=${outputWidth}:${outputHeight}[p3]`,
  `[0:v]crop=${panelWidth}:${panelHeight}:${x2}:${y2},scale=${outputWidth}:${outputHeight}:force_original_aspect_ratio=increase,crop=${outputWidth}:${outputHeight}[p4]`,
].join(";");

run(ffmpeg, [
  "-hide_banner", "-loglevel", "error", "-y", "-i", input, "-filter_complex", filter,
  "-map", "[p1]", "-frames:v", "1", outputs[0],
  "-map", "[p2]", "-frames:v", "1", outputs[1],
  "-map", "[p3]", "-frames:v", "1", outputs[2],
  "-map", "[p4]", "-frames:v", "1", outputs[3],
], "split 2x2 image", { stdio: "inherit" });

for (const output of outputs) {
  if (!fs.existsSync(output) || fs.statSync(output).size === 0) throw new Error(`panel output is missing or empty: ${output}`);
  console.log(output);
}
