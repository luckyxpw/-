import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertProjectFile } from "./project_config.mjs";
import { resolveRuntimeTool } from "./runtime_config.mjs";
import { assertScriptApproved } from "./script_approval.mjs";

const [projectArg = "."] = process.argv.slice(2);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));

const fail = (message) => {
  console.error(JSON.stringify({ status: "failed", message }, null, 2));
  process.exit(1);
};

if (typeof projectArg !== "string" || projectArg.trim() === "" || /[\0\r\n]/u.test(projectArg)) {
  fail("PROJECT_DIR must be a non-empty path without control characters");
}
const requestedProjectDir = path.resolve(projectArg);
if (!fs.existsSync(requestedProjectDir) || !fs.statSync(requestedProjectDir).isDirectory()) {
  fail(`project directory not found: ${requestedProjectDir}`);
}
const projectDir = fs.realpathSync(requestedProjectDir);
assertProjectFile(projectDir, "SCRIPT.md", "approved script");
if (fs.existsSync(path.join(projectDir, "SCRIPT_APPROVAL.json"))) assertProjectFile(projectDir, "SCRIPT_APPROVAL.json", "script approval record");
assertScriptApproved(projectDir);

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const projectStylePath = path.join(projectDir, "HBG_STYLE.json");
const projectStyleFile = fs.existsSync(projectStylePath) ? assertProjectFile(projectDir, "HBG_STYLE.json", "project style") : null;
const projectStyle = projectStyleFile ? readJson(projectStyleFile) : {};
const inferredOrientation = projectStyle.orientation
  ?? (Number(projectStyle.canvas?.width) < Number(projectStyle.canvas?.height) ? "portrait" : "landscape");
if (!new Set(["landscape", "portrait"]).has(inferredOrientation)) {
  fail("HBG_STYLE.orientation must be landscape or portrait");
}
const defaultStylePath = path.resolve(scriptDir, `../assets/hbg-style-${inferredOrientation}.json`);
const defaults = readJson(defaultStylePath);
const style = {
  ...defaults,
  ...projectStyle,
  canvas: { ...defaults.canvas, ...projectStyle.canvas },
  captions: { ...defaults.captions, ...projectStyle.captions },
  opening: {
    ...defaults.opening,
    ...projectStyle.opening,
    layout: { ...defaults.opening.layout, ...projectStyle.opening?.layout },
  },
  chapters: { ...defaults.chapters, ...projectStyle.chapters },
  audio: { ...defaults.audio, ...projectStyle.audio },
};
const audio = readJson(assertProjectFile(projectDir, "audio_meta.json", "audio metadata"));
const spec = readJson(assertProjectFile(projectDir, "PROJECT_SPEC.json", "project specification"));

const finiteNumber = (value, label, { min = -Infinity, max = Infinity, integer = false } = {}) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) {
    fail(`${label} must be ${integer ? "an integer" : "a number"} between ${min} and ${max}`);
  }
  return number;
};
const assertPlainField = (value, label) => {
  const text = String(value ?? "");
  if (text.length === 0 || text.length > 128 || /[\0\r\n<>]/u.test(text)) fail(`${label} contains unsafe characters`);
  return text;
};
const assertAssColor = (value, label) => {
  if (!/^&H[0-9A-Fa-f]{8}$/u.test(String(value ?? ""))) fail(`${label} must be an eight-digit ASS color`);
};

const width = finiteNumber(style.canvas?.width, "canvas width", { min: 16, max: 8192, integer: true });
const height = finiteNumber(style.canvas?.height, "canvas height", { min: 16, max: 8192, integer: true });
const fps = finiteNumber(style.canvas?.fps, "canvas FPS", { min: 1, max: 120 });
if (width === height) fail("canvas must be non-square");
const orientation = width < height ? "portrait" : "landscape";
if (!new Set(["landscape", "portrait"]).has(style.orientation)) fail("style.orientation must be landscape or portrait");
if (style.orientation !== orientation) fail(`style.orientation=${style.orientation} contradicts the ${width}x${height} canvas (${orientation})`);

const openingLayoutKeys = ["leadWidth", "leadFontSize", "flashLabelWidth", "flashLabelFontSize", "titleCardWidth", "primaryTitleFontSize", "secondaryTitleFontSize", "titleTopPercent"];
for (const key of openingLayoutKeys) finiteNumber(style.opening.layout?.[key], `opening.layout.${key}`, { min: 0.01, max: Math.max(width, height) * 2 });
const chapterStyleKeys = ["left", "top", "maxWidth", "kickerFontSize", "titleFontSize", "boxPadding"];
for (const key of chapterStyleKeys) finiteNumber(style.chapters?.[key], `chapters.${key}`, { min: 0.01, max: Math.max(width, height) * 2 });
for (const key of ["fontFamily", "textColor", "accentColor", "backgroundRgba"]) assertPlainField(style.chapters?.[key], `chapters.${key}`);
assertAssColor(style.chapters?.assBoxColor, "chapters.assBoxColor");
assertPlainField(style.captions?.fontFamily, "captions.fontFamily");
assertAssColor(style.captions?.assBoxColor, "captions.assBoxColor");
if (style.opening.layout.leadWidth > width || style.opening.layout.flashLabelWidth > width || style.opening.layout.titleCardWidth > width) fail("opening text widths must fit inside the selected canvas");
if (style.chapters.maxWidth > width) fail("chapter maxWidth must fit inside the selected canvas");

const captionBottom = finiteNumber(style.captions?.bottom, "captions.bottom", { min: 0, max: height });
const captionFontSize = finiteNumber(style.captions?.fontSize, "captions.fontSize", { min: 1, max: 500 });
const captionBottomRatio = captionBottom / height;
const captionFontRatio = captionFontSize / width;
const safeRanges = orientation === "portrait"
  ? { bottomMin: 0.12, bottomMax: 0.2, fontMin: 0.04, fontMax: 0.05 }
  : { bottomMin: 0.04, bottomMax: 0.1, fontMin: 0.02, fontMax: 0.035 };
if (captionBottomRatio < safeRanges.bottomMin || captionBottomRatio > safeRanges.bottomMax) fail(`caption bottom ratio ${captionBottomRatio.toFixed(3)} is outside the ${orientation} safe baseline ${safeRanges.bottomMin}-${safeRanges.bottomMax}`);
if (captionFontRatio < safeRanges.fontMin || captionFontRatio > safeRanges.fontMax) fail(`caption font ratio ${captionFontRatio.toFixed(3)} is outside the ${orientation} range ${safeRanges.fontMin}-${safeRanges.fontMax}`);
finiteNumber(style.captions?.boxPadding, "captions.boxPadding", { min: 8, max: 100 });

const ffprobe = resolveRuntimeTool("ffprobe", "FFPROBE_BIN");
const ffmpeg = resolveRuntimeTool("ffmpeg", "FFMPEG_BIN");
const run = (command, args, label, options = {}) => {
  const result = spawnSync(command, args, {
    encoding: Object.hasOwn(options, "encoding") ? options.encoding : "utf8",
    maxBuffer: options.maxBuffer ?? 16 * 1024 * 1024,
    shell: false,
  });
  if (result.error) fail(`${label} could not start: ${result.error.message}`);
  if (result.status !== 0) fail(`${label} failed with exit ${result.status}: ${String(result.stderr ?? "").trim()}`);
  return result;
};

const probeVisualDimensions = (relativePath, label) => {
  const absolutePath = assertProjectFile(projectDir, relativePath, label);
  const result = run(ffprobe, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", absolutePath], `ffprobe ${label}`);
  const stream = JSON.parse(result.stdout).streams?.[0];
  if (!stream || stream.width !== width || stream.height !== height) fail(`${label} must be native ${width}x${height}; got ${stream?.width}x${stream?.height} (${relativePath})`);
};

if (!Array.isArray(spec.opening?.flashLives) || spec.opening.flashLives.length === 0) {
  fail("PROJECT_SPEC.opening.flashLives must contain at least one asset");
}
for (const [index, life] of spec.opening.flashLives.entries()) {
  if (!life.asset) fail(`opening.flashLives[${index}].asset is required`);
  probeVisualDimensions(life.asset, `opening flash asset ${index + 1}`);
}
if (spec.opening?.finalImage) probeVisualDimensions(spec.opening.finalImage, "selected-life image");

const openingRelative = audio.opening?.previewVideo || style.opening.approvedVideo;
if (!openingRelative) fail("audio_meta.opening.previewVideo or style.opening.approvedVideo is required");
const openingPath = assertProjectFile(projectDir, openingRelative, "approved opening video");
const probe = run(ffprobe, [
  "-v", "error", "-select_streams", "v:0",
  "-show_entries", "stream=width,height,r_frame_rate:format=duration",
  "-of", "json", openingPath,
], "ffprobe approved opening");
const probed = JSON.parse(probe.stdout);
const stream = probed.streams?.[0];
if (!stream || stream.width !== width || stream.height !== height) fail(`approved opening must be ${width}x${height}; got ${stream?.width}x${stream?.height}`);
const duration = finiteNumber(probed.format?.duration, "approved opening duration", { min: 0.04, max: 24 * 60 * 60 });
const bodyStart = finiteNumber(audio.opening?.bodyStart, "audio.opening.bodyStart", { min: 0.04, max: duration + 0.04 });
if (duration + 0.04 < bodyStart) fail(`approved opening duration ${duration} is shorter than bodyStart ${bodyStart}`);

const frameGray = (seconds) => {
  const time = finiteNumber(seconds, "opening sample time", { min: 0, max: duration });
  const result = run(ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-ss", String(time), "-i", openingPath,
    "-frames:v", "1", "-vf", "scale=180:320,format=gray", "-f", "rawvideo", "pipe:1",
  ], `sample approved opening at ${time}s`, { encoding: null, maxBuffer: 4 * 1024 * 1024 });
  return result.stdout;
};
const meanAbsoluteDelta = (a, b) => {
  if (a.length !== b.length || a.length === 0) fail("opening motion samples have incompatible frame buffers");
  let total = 0;
  for (let index = 0; index < a.length; index += 1) total += Math.abs(a[index] - b[index]);
  return total / a.length;
};

const flashStart = finiteNumber(audio.opening?.flash?.start, "opening flash start", { min: 0, max: bodyStart });
const flashDuration = finiteNumber(audio.opening?.flash?.duration, "opening flash duration", { min: 0.1, max: bodyStart });
if (flashStart + flashDuration > bodyStart + 0.1) fail("opening flash timing extends beyond bodyStart");
const finalStart = flashStart + flashDuration - 0.03;
const flashDelta = meanAbsoluteDelta(frameGray(flashStart + 0.03), frameGray(Math.min(flashStart + 0.12, flashStart + flashDuration - 0.03)));
const selectedDelta = meanAbsoluteDelta(frameGray(finalStart + 0.08), frameGray(Math.max(finalStart + 0.12, bodyStart - 0.18)));
const minimumFlashMotionDelta = finiteNumber(style.opening.minimumFlashMotionDelta, "minimum flash motion delta", { min: 0, max: 255 });
const minimumSelectedMotionDelta = finiteNumber(style.opening.minimumSelectedMotionDelta, "minimum selected motion delta", { min: 0, max: 255 });
if (flashDelta < minimumFlashMotionDelta) fail(`flash zoom is not measurable enough: delta=${flashDelta.toFixed(3)}`);
if (selectedDelta < minimumSelectedMotionDelta) fail(`selected-life zoom is not measurable enough: delta=${selectedDelta.toFixed(3)}`);

console.log(JSON.stringify({
  status: "validated",
  stylePath: fs.existsSync(projectStylePath) ? projectStylePath : defaultStylePath,
  openingPath,
  canvas: { width, height, fps },
  orientation,
  captionBottomRatio: Number(captionBottomRatio.toFixed(4)),
  captionFontRatio: Number(captionFontRatio.toFixed(4)),
  openingLayout: style.opening.layout,
  chapterLayout: style.chapters,
  flashMotionDelta: Number(flashDelta.toFixed(3)),
  selectedMotionDelta: Number(selectedDelta.toFixed(3)),
}, null, 2));
