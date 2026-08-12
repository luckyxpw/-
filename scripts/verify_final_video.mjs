import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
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
  if (positional.length < 2) {
    throw new Error("usage: verify_final_video.mjs VIDEO.mp4 QA_DIR [SECONDS:LABEL ...] [--project PROJECT_DIR]");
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

function run(command, args, label, options = {}) {
  const result = spawnSync(command, args, {
    encoding: options.encoding ?? "utf8",
    maxBuffer: options.maxBuffer ?? 64 * 1024 * 1024,
    shell: false,
  });
  if (result.error) throw new Error(`${label} could not start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} failed with exit ${result.status}`);
  return result;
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
const [videoArg, qaDirArg, ...frameSpecs] = positional;
const videoAbsolute = path.resolve(videoArg);
const qaDirAbsolute = path.resolve(qaDirArg);
const projectDir = projectArg
  ? findProjectRoot([projectArg])
  : findProjectRoot([path.dirname(videoAbsolute), qaDirAbsolute, process.cwd()]);
assertProjectFile(projectDir, "SCRIPT.md", "approved script");
if (fs.existsSync(path.join(projectDir, "SCRIPT_APPROVAL.json"))) assertProjectFile(projectDir, "SCRIPT_APPROVAL.json", "script approval record");
assertScriptApproved(projectDir);

const video = assertProjectFile(projectDir, toRelative(projectDir, videoAbsolute, "VIDEO.mp4"), "final video");
if (path.extname(video).toLowerCase() !== ".mp4") throw new Error("VIDEO must use the .mp4 extension");
if (fs.statSync(video).size === 0) throw new Error(`video is empty: ${video}`);
const qaDirRelative = toRelative(projectDir, qaDirAbsolute, "QA_DIR");
const qaProbePath = resolveProjectOutput(projectDir, path.join(qaDirRelative, "ffprobe.json"), "QA probe output", "qa");
assertSafeExistingOutput(projectDir, qaProbePath, "QA probe output");
const qaDir = path.dirname(qaProbePath);
fs.mkdirSync(qaDir, { recursive: true });

const ffmpeg = resolveRuntimeTool("ffmpeg", "FFMPEG_BIN");
const ffprobe = resolveRuntimeTool("ffprobe", "FFPROBE_BIN");
const probe = run(ffprobe, ["-v", "error", "-count_frames", "-show_streams", "-show_format", "-of", "json", video], "ffprobe final video");
const probeData = JSON.parse(probe.stdout);
const duration = Number(probeData.format?.duration);
if (!Number.isFinite(duration) || duration <= 0) throw new Error("final video has no valid duration");
fs.writeFileSync(qaProbePath, `${JSON.stringify(probeData, null, 2)}\n`);

const black = run(ffmpeg, [
  "-hide_banner", "-nostats", "-i", video,
  "-vf", "blackdetect=d=0.20:pic_th=0.98:pix_th=0.10", "-an", "-f", "null", "-",
], "black-frame scan");
const blackLines = String(black.stderr ?? "").split(/\r?\n/u).filter((line) => line.includes("black_"));
const blackPath = resolveProjectOutput(projectDir, path.join(qaDirRelative, "blackdetect.txt"), "black-frame report", "qa");
assertSafeExistingOutput(projectDir, blackPath, "black-frame report");
fs.writeFileSync(blackPath, blackLines.join("\n") + (blackLines.length ? "\n" : ""));

const silence = run(ffmpeg, [
  "-hide_banner", "-nostats", "-i", video,
  "-vn", "-af", "silencedetect=n=-50dB:d=1.0", "-f", "null", "-",
], "silence scan");
const silenceLines = String(silence.stderr ?? "").split(/\r?\n/u).filter((line) => line.includes("silence_"));
const silencePath = resolveProjectOutput(projectDir, path.join(qaDirRelative, "silencedetect.txt"), "silence report", "qa");
assertSafeExistingOutput(projectDir, silencePath, "silence report");
fs.writeFileSync(silencePath, silenceLines.join("\n") + (silenceLines.length ? "\n" : ""));

const loudness = run(ffmpeg, [
  "-hide_banner", "-nostats", "-i", video,
  "-vn", "-af", "ebur128=peak=true", "-f", "null", "-",
], "loudness scan");
const loudnessText = String(loudness.stderr ?? "");
const summaryIndex = loudnessText.lastIndexOf("Summary:");
const loudnessSummary = summaryIndex >= 0 ? loudnessText.slice(summaryIndex) : loudnessText;
const loudnessPath = resolveProjectOutput(projectDir, path.join(qaDirRelative, "ebur128.txt"), "loudness report", "qa");
assertSafeExistingOutput(projectDir, loudnessPath, "loudness report");
fs.writeFileSync(loudnessPath, loudnessSummary.trimEnd() + "\n");

const framePaths = [];
for (const [index, spec] of frameSpecs.entries()) {
  const separator = spec.indexOf(":");
  const secondsText = separator >= 0 ? spec.slice(0, separator) : spec;
  const label = separator >= 0 ? spec.slice(separator + 1) : `frame-${index + 1}`;
  const seconds = Number(secondsText);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > duration) throw new Error(`invalid frame timestamp: ${secondsText}`);
  assertSafeId(label, `frame label ${index + 1}`);
  const frameRelative = path.join(qaDirRelative, `${String(index + 1).padStart(2, "0")}-${label}.png`);
  const framePath = resolveProjectOutput(projectDir, frameRelative, `QA frame ${index + 1}`, "qa");
  assertSafeExistingOutput(projectDir, framePath, `QA frame ${index + 1}`);
  run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", String(seconds), "-i", video, "-frames:v", "1", "-y", framePath], `extract frame ${label}`);
  if (!fs.existsSync(framePath) || fs.statSync(framePath).size === 0) throw new Error(`QA frame is missing or empty: ${framePath}`);
  framePaths.push(framePath);
}

let contactSheet = null;
if (framePaths.length > 0) {
  contactSheet = resolveProjectOutput(projectDir, path.join(qaDirRelative, "contact-sheet.jpg"), "QA contact sheet", "qa");
  assertSafeExistingOutput(projectDir, contactSheet, "QA contact sheet");
  const contact = spawnSync(process.execPath, [
    path.join(path.dirname(fileURLToPath(import.meta.url)), "make_contact_sheet.mjs"),
    contactSheet,
    "2",
    ...framePaths,
    "--project",
    projectDir,
  ], { cwd: projectDir, stdio: "inherit", shell: false });
  if (contact.error) throw new Error(`contact sheet helper could not start: ${contact.error.message}`);
  if (contact.status !== 0) throw new Error(`contact sheet helper failed with exit ${contact.status}`);
}

console.log(`probe=${qaProbePath}`);
console.log(`blackdetect=${blackPath}`);
console.log(`silencedetect=${silencePath}`);
console.log(`loudness=${loudnessPath}`);
if (contactSheet) console.log(`contact_sheet=${contactSheet}`);
