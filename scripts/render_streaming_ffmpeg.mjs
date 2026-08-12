import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  assertProjectFile,
  assertSafeId,
  resolveProjectOutput,
  toChineseNumber,
} from "./project_config.mjs";
import { resolveRuntimeTool } from "./runtime_config.mjs";
import { assertScriptApproved } from "./script_approval.mjs";

const [projectArg = ".", outputArg = "renders/story-streaming.mp4"] = process.argv.slice(2);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));

function resolveProjectDirectory(value) {
  if (typeof value !== "string" || value.trim() === "" || /[\0\r\n]/u.test(value)) {
    throw new Error("PROJECT_DIR must be a non-empty path without control characters");
  }
  const resolved = path.resolve(value);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`project directory not found: ${resolved}`);
  }
  return fs.realpathSync(resolved);
}

function projectRelativeArgument(root, value, label) {
  if (typeof value !== "string" || value.trim() === "" || /[\0\r\n]/u.test(value)) {
    throw new Error(`${label} must be a non-empty path without control characters`);
  }
  if (!path.isAbsolute(value)) return value;
  const relative = path.relative(root, path.resolve(value));
  if (relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${label} must stay inside the project directory`);
  }
  return relative;
}

function finiteNumber(value, label, { min = -Infinity, max = Infinity, integer = false } = {}) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) {
    throw new Error(`${label} must be ${integer ? "an integer" : "a number"} between ${min} and ${max}`);
  }
  return number;
}

function assertAssField(value, label) {
  const text = String(value ?? "");
  if (text.length === 0 || text.length > 128 || /[,\r\n{}\\]/u.test(text)) {
    throw new Error(`${label} contains characters that are unsafe in an ASS style field`);
  }
  return text;
}

function assertAssColor(value, label) {
  const text = String(value ?? "");
  if (!/^&H[0-9A-Fa-f]{8}$/u.test(text)) throw new Error(`${label} must be an eight-digit ASS color`);
  return text;
}

function assertPathAbsent(candidate, label) {
  try {
    fs.lstatSync(candidate);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  throw new Error(`refusing to overwrite existing ${label}: ${candidate}`);
}

function run(command, args, label, { cwd, encoding = "utf8", stdio } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding,
    stdio,
    maxBuffer: 32 * 1024 * 1024,
    shell: false,
  });
  if (result.error) throw new Error(`${label} could not start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} failed with exit ${result.status}`);
  return result;
}

const projectDir = resolveProjectDirectory(projectArg);
assertProjectFile(projectDir, "SCRIPT.md", "approved script");
if (fs.existsSync(path.join(projectDir, "SCRIPT_APPROVAL.json"))) assertProjectFile(projectDir, "SCRIPT_APPROVAL.json", "script approval record");
assertScriptApproved(projectDir);

const outputRelative = projectRelativeArgument(projectDir, outputArg, "OUTPUT.mp4");
if (path.extname(outputRelative).toLowerCase() !== ".mp4") throw new Error("OUTPUT must use the .mp4 extension");
const outputStem = path.basename(outputRelative, path.extname(outputRelative));
assertSafeId(outputStem, "output filename");
const outputPath = resolveProjectOutput(projectDir, outputRelative, "final video output");
assertPathAbsent(outputPath, "output");

const projectStylePath = path.join(projectDir, "HBG_STYLE.json");
const projectStyleFile = fs.existsSync(projectStylePath) ? assertProjectFile(projectDir, "HBG_STYLE.json", "project style") : null;
const projectStyle = projectStyleFile ? JSON.parse(fs.readFileSync(projectStyleFile, "utf8")) : {};
const inferredOrientation = projectStyle.orientation
  ?? (Number(projectStyle.canvas?.width) < Number(projectStyle.canvas?.height) ? "portrait" : "landscape");
if (!new Set(["landscape", "portrait"]).has(inferredOrientation)) {
  throw new Error("HBG_STYLE.orientation must be landscape or portrait");
}
const defaultStyle = JSON.parse(fs.readFileSync(path.resolve(scriptDir, `../assets/hbg-style-${inferredOrientation}.json`), "utf8"));
const style = {
  ...defaultStyle,
  ...projectStyle,
  canvas: { ...defaultStyle.canvas, ...projectStyle.canvas },
  captions: { ...defaultStyle.captions, ...projectStyle.captions },
  opening: {
    ...defaultStyle.opening,
    ...projectStyle.opening,
    layout: { ...defaultStyle.opening.layout, ...projectStyle.opening?.layout },
  },
  chapters: { ...defaultStyle.chapters, ...projectStyle.chapters },
  audio: { ...defaultStyle.audio, ...projectStyle.audio },
};

const fps = finiteNumber(process.env.HBG_FPS ?? style.canvas.fps, "FPS", { min: 1, max: 120 });
const width = finiteNumber(process.env.HBG_WIDTH ?? style.canvas.width, "width", { min: 16, max: 8192, integer: true });
const height = finiteNumber(process.env.HBG_HEIGHT ?? style.canvas.height, "height", { min: 16, max: 8192, integer: true });
const bitrate = String(process.env.HBG_VIDEO_BITRATE ?? style.canvas.videoBitrate ?? "8M");
if (!/^\d+(?:\.\d+)?[kKmM]?$/u.test(bitrate)) throw new Error("video bitrate has an invalid format");
const bgmVolume = finiteNumber(process.env.HBG_BGM_VOLUME ?? style.audio.bgmVolume, "BGM volume", { min: 0, max: 4 });
const captionFontFamily = assertAssField(process.env.HBG_CAPTION_FONT_FAMILY ?? style.captions.fontFamily, "caption font family");
const captionFontSize = finiteNumber(process.env.HBG_CAPTION_FONT_SIZE ?? style.captions.fontSize, "caption font size", { min: 1, max: 500 });
const captionMarginV = finiteNumber(process.env.HBG_CAPTION_MARGIN_V ?? style.captions.bottom, "caption margin", { min: 0, max: height });
const captionBoxPadding = finiteNumber(process.env.HBG_CAPTION_BOX_PADDING ?? style.captions.boxPadding, "caption box padding", { min: 1, max: 100 });
const captionAssBoxColor = assertAssColor(process.env.HBG_CAPTION_ASS_BOX_COLOR ?? style.captions.assBoxColor, "caption ASS box color");
const chapterFontFamily = assertAssField(style.chapters.fontFamily, "chapter font family");
const chapterFontSize = finiteNumber(style.chapters.titleFontSize, "chapter font size", { min: 1, max: 500 });
const chapterMarginL = finiteNumber(style.chapters.left, "chapter left margin", { min: 0, max: width });
const chapterMarginV = finiteNumber(style.chapters.top, "chapter top margin", { min: 0, max: height });
const chapterBoxPadding = finiteNumber(style.chapters.boxPadding, "chapter box padding", { min: 1, max: 100 });
const chapterAssBoxColor = assertAssColor(style.chapters.assBoxColor, "chapter ASS box color");
const validateOnly = process.env.HBG_VALIDATE_ONLY === "1";
const keepWork = process.env.HBG_KEEP_STREAM_WORK === "1";

const readProjectJson = (name) => JSON.parse(fs.readFileSync(assertProjectFile(projectDir, name, name), "utf8"));
const storyboard = readProjectJson("STORYBOARD.json");
const audio = readProjectJson("audio_meta.json");
if (!Array.isArray(storyboard) || storyboard.length === 0) throw new Error("STORYBOARD.json has no scenes");

const totalDuration = finiteNumber(audio.totalDuration, "audio.totalDuration", { min: 0.1, max: 24 * 60 * 60 });
const bodyStart = finiteNumber(audio.opening?.bodyStart, "audio.opening.bodyStart", { min: 0, max: totalDuration });
const totalFrames = Math.round(totalDuration * fps);
const openingFrames = Math.round(bodyStart * fps);

function resolveMedia(envName, label, ...candidates) {
  const configured = process.env[envName];
  const values = configured ? [configured] : candidates.filter(Boolean);
  if (values.length === 0) throw new Error(`${envName} is not configured`);
  const errors = [];
  for (const value of values) {
    try {
      return assertProjectFile(projectDir, value, label);
    } catch (error) {
      errors.push(error.message);
      if (configured || !/ is missing:/u.test(error.message)) throw error;
    }
  }
  throw new Error(`${envName} could not be resolved: ${errors.join("; ")}`);
}

const openingVideo = resolveMedia(
  "HBG_OPENING_VIDEO",
  "approved opening video",
  audio.opening?.previewVideo,
  style.opening.approvedVideo,
);
const lead = resolveMedia("HBG_LEAD_AUDIO", "opening lead audio", audio.opening?.lead?.path);
const bgm = resolveMedia("HBG_BGM_AUDIO", "BGM audio", audio.bgm?.path);
const flash = resolveMedia("HBG_FLASH_AUDIO", "opening flash audio", audio.opening?.flash?.audio);
const reveal = resolveMedia("HBG_REVEAL_AUDIO", "opening reveal audio", audio.opening?.reveal?.path);
const narration = resolveMedia("HBG_NARRATION_AUDIO", "narration audio", audio.body?.path);

const seenSceneIds = new Set();
const sceneAssets = new Map();
let previousStart = -Infinity;
for (const [index, scene] of storyboard.entries()) {
  const id = assertSafeId(scene.id, `storyboard scene ${index + 1} id`);
  if (seenSceneIds.has(id)) throw new Error(`duplicate storyboard scene id: ${id}`);
  seenSceneIds.add(id);
  const start = finiteNumber(scene.start, `scene ${id} start`, { min: bodyStart, max: totalDuration });
  if (start <= previousStart) throw new Error(`scene ${id} start must be strictly increasing`);
  previousStart = start;
  sceneAssets.set(id, assertProjectFile(projectDir, scene.asset, `scene ${id} asset`));
}

const styleValidation = spawnSync(process.execPath, [path.join(scriptDir, "validate_style_system.mjs"), projectDir], {
  cwd: projectDir,
  stdio: "inherit",
  shell: false,
});
if (styleValidation.error) throw new Error(`style validation could not start: ${styleValidation.error.message}`);
if (styleValidation.status !== 0) throw new Error(`style system validation failed with exit ${styleValidation.status}`);

const workRelative = path.join("renders", `ffmpeg-work-${outputStem}`);
const workDir = resolveProjectOutput(projectDir, workRelative, "streaming render work directory", "renders");
if (validateOnly) {
  console.log(JSON.stringify({
    status: "validated",
    projectDir,
    outputPath,
    totalDuration,
    totalFrames,
    openingFrames,
    scenes: storyboard.length,
    openingVideo,
    narration,
    bgm,
    bgmVolume,
  }, null, 2));
  process.exit(0);
}

assertPathAbsent(workDir, "work directory");
fs.mkdirSync(path.join(workDir, "segments"), { recursive: true });
fs.mkdirSync(path.dirname(outputPath), { recursive: true });

const ffmpeg = resolveRuntimeTool("ffmpeg", "FFMPEG_BIN");
const ffmpegVideoArgs = () => process.platform === "darwin"
  ? ["-c:v", "h264_videotoolbox", "-allow_sw", "1", "-b:v", bitrate, "-maxrate", "10M", "-bufsize", "20M", "-tag:v", "avc1"]
  : ["-c:v", "libx264", "-preset", "medium", "-crf", "18"];

const motionFilter = (motion, frames) => {
  const denominator = Math.max(1, frames - 1);
  const t = `on/${denominator}`;
  const states = {
    "zoom-in": { z: `1+0.13*${t}`, x: `(iw-iw/zoom)*(0.30+0.25*${t})`, y: `(ih-ih/zoom)*(0.55-0.10*${t})` },
    "zoom-out": { z: `1.13-0.13*${t}`, x: `(iw-iw/zoom)*(0.55-0.20*${t})`, y: `(ih-ih/zoom)*(0.40+0.10*${t})` },
    "pan-left": { z: "1.10", x: `(iw-iw/zoom)*(0.80-0.60*${t})`, y: `(ih-ih/zoom)*0.50` },
    "pan-right": { z: "1.10", x: `(iw-iw/zoom)*(0.20+0.60*${t})`, y: `(ih-ih/zoom)*0.50` },
    hold: { z: `1.01+0.025*${t}`, x: `(iw-iw/zoom)*0.50`, y: `(ih-ih/zoom)*0.50` },
  };
  const state = states[motion] ?? states.hold;
  return [
    `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase`,
    `crop=${width * 2}:${height * 2}`,
    `zoompan=z='${state.z}':x='${state.x}':y='${state.y}':d=${frames}:s=${width}x${height}:fps=${fps}`,
    "format=yuv420p",
  ].join(",");
};

const segmentPaths = [];
for (let index = 0; index < storyboard.length; index += 1) {
  const scene = storyboard[index];
  const nextStart = storyboard[index + 1]?.start ?? totalDuration;
  const frames = Math.round(nextStart * fps) - Math.round(scene.start * fps);
  if (frames < 1) throw new Error(`scene ${scene.id} has invalid frame count ${frames}`);
  const segment = path.join(workDir, "segments", `${scene.id}.mp4`);
  segmentPaths.push(segment);
  run(ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-n", "-loop", "1", "-i", sceneAssets.get(scene.id),
    "-vf", motionFilter(scene.motion, frames), "-frames:v", String(frames), "-r", String(fps), "-an",
    ...ffmpegVideoArgs(), "-g", "60", "-pix_fmt", "yuv420p", segment,
  ], `scene ${scene.id}`, { cwd: projectDir, stdio: "inherit" });
  if ((index + 1) % 10 === 0 || index === storyboard.length - 1) console.log(`rendered ${index + 1}/${storyboard.length} scenes`);
}

const concatList = path.join(workDir, "segments.txt");
fs.writeFileSync(concatList, storyboard.map((scene) => `file 'segments/${scene.id}.mp4'`).join("\n") + "\n");
const bodyVideo = path.join(workDir, "body.mp4");
run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-n", "-f", "concat", "-safe", "1", "-i", "segments.txt", "-c", "copy", "-movflags", "+faststart", bodyVideo], "body concat", { cwd: workDir, stdio: "inherit" });

const assTime = (seconds) => {
  const centiseconds = Math.max(0, Math.round(finiteNumber(seconds, "ASS timestamp", { min: 0, max: totalDuration + 1 }) * 100));
  const hours = Math.floor(centiseconds / 360000);
  const minutes = Math.floor((centiseconds % 360000) / 6000);
  const secs = Math.floor((centiseconds % 6000) / 100);
  const cs = centiseconds % 100;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
};
const assEscape = (value) => String(value)
  .replaceAll("\\", "\\\\")
  .replaceAll("{", "\\{")
  .replaceAll("}", "\\}")
  .replaceAll("\r", "")
  .replaceAll("\n", "\\N");
const assLines = [];
for (const caption of audio.captions ?? []) {
  const start = finiteNumber(caption.start, "caption start", { min: 0, max: totalDuration });
  const end = finiteNumber(caption.end, "caption end", { min: start, max: totalDuration });
  assLines.push(`Dialogue: 0,${assTime(bodyStart + start)},${assTime(bodyStart + end)},Caption,,0,0,0,,${assEscape(caption.text)}`);
}
for (const chapterMeta of audio.chapters ?? []) {
  const chapter = finiteNumber(chapterMeta.chapter, "chapter number", { min: 1, max: 99, integer: true });
  const first = storyboard.find((scene) => scene.chapter === chapter);
  if (!first) continue;
  assLines.push(`Dialogue: 1,${assTime(first.start + 0.12)},${assTime(Math.min(first.start + 3, totalDuration))},Chapter,,0,0,0,,${assEscape(`第${toChineseNumber(chapter)}幕  ${chapterMeta.title}`)}`);
}

const assPath = path.join(workDir, "captions.ass");
fs.writeFileSync(assPath, `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,${captionFontFamily},${captionFontSize},&H00FFFFFF,&H00FFFFFF,${captionAssBoxColor},${captionAssBoxColor},-1,0,0,0,100,100,1,0,3,${captionBoxPadding},0,2,54,54,${captionMarginV},1
Style: Chapter,${chapterFontFamily},${chapterFontSize},&H00FFF8EF,&H00FFF8EF,${chapterAssBoxColor},${chapterAssBoxColor},-1,0,0,0,100,100,2,0,3,${chapterBoxPadding},0,7,${chapterMarginL},${chapterMarginL},${chapterMarginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${assLines.join("\n")}
`);

const leadStart = finiteNumber(audio.opening?.lead?.start, "opening lead start", { min: 0, max: bodyStart });
const flashStart = finiteNumber(audio.opening?.flash?.start, "opening flash start", { min: 0, max: bodyStart });
const flashDuration = finiteNumber(audio.opening?.flash?.duration, "opening flash duration", { min: 0, max: bodyStart });
const revealStart = finiteNumber(audio.opening?.reveal?.start, "opening reveal start", { min: 0, max: bodyStart });
const filter = [
  `[0:v]trim=start_frame=0:end_frame=${openingFrames},setpts=N/(${fps}*TB)[openingv]`,
  `[1:v]setpts=N/(${fps}*TB)[bodyv]`,
  "[openingv][bodyv]concat=n=2:v=1:a=0[basev]",
  "[basev]subtitles=filename='captions.ass'[v]",
  `[2:a]adelay=${Math.round(leadStart * 1000)}:all=1[lead]`,
  `[3:a]atrim=0:${totalDuration},volume=${bgmVolume}[bgm]`,
  `[4:a]atrim=0:${flashDuration},adelay=${Math.round(flashStart * 1000)}:all=1[flash]`,
  `[5:a]adelay=${Math.round(revealStart * 1000)}:all=1[reveal]`,
  `[6:a]adelay=${Math.round(bodyStart * 1000)}:all=1[narration]`,
  `[lead][bgm][flash][reveal][narration]amix=inputs=5:duration=longest:normalize=0,atrim=0:${totalDuration}[a]`,
].join(";");

run(ffmpeg, [
  "-hide_banner", "-loglevel", "info", "-n", "-i", openingVideo, "-i", bodyVideo,
  "-i", lead, "-i", bgm, "-i", flash, "-i", reveal, "-i", narration,
  "-filter_complex", filter, "-map", "[v]", "-map", "[a]", "-r", String(fps), "-t", String(totalDuration),
  ...ffmpegVideoArgs(), "-g", "60", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
  "-ar", "48000", "-ac", "2", "-movflags", "+faststart", outputPath,
], "final assembly", { cwd: workDir, stdio: "inherit" });

if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size === 0) throw new Error(`final output missing or empty: ${outputPath}`);
if (!keepWork) fs.rmSync(workDir, { recursive: true, force: true });
console.log(JSON.stringify({ outputPath, totalDuration, totalFrames, openingFrames, scenes: storyboard.length, workDir: keepWork ? workDir : null }, null, 2));
