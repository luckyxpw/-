import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { assertProjectFile, assertSafeId, resolveProjectOutput } from "./project_config.mjs";
import { resolveHyperFrames, runExecutable } from "./runtime_config.mjs";
import { assertScriptApproved } from "./script_approval.mjs";

if (process.argv.length !== 4) throw new Error("usage: render_long_video.mjs PROJECT_DIR OUTPUT.mp4");
const [, , projectArg, outputArg] = process.argv;
const scriptDir = path.dirname(fileURLToPath(import.meta.url));

function assertPathAbsent(candidate, label) {
  try {
    fs.lstatSync(candidate);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  throw new Error(`refusing to overwrite existing ${label}: ${candidate}`);
}

if (typeof projectArg !== "string" || projectArg.trim() === "" || /[\0\r\n]/u.test(projectArg)) {
  throw new Error("PROJECT_DIR must be a non-empty path without control characters");
}
const requestedProjectDir = path.resolve(projectArg);
if (!fs.existsSync(requestedProjectDir) || !fs.statSync(requestedProjectDir).isDirectory()) {
  throw new Error(`project directory not found: ${requestedProjectDir}`);
}
const projectDir = fs.realpathSync(requestedProjectDir);
assertProjectFile(projectDir, "SCRIPT.md", "approved script");
if (fs.existsSync(path.join(projectDir, "SCRIPT_APPROVAL.json"))) assertProjectFile(projectDir, "SCRIPT_APPROVAL.json", "script approval record");
assertScriptApproved(projectDir);

if (typeof outputArg !== "string" || outputArg.trim() === "" || /[\0\r\n]/u.test(outputArg)) {
  throw new Error("OUTPUT.mp4 must be a non-empty path without control characters");
}
const outputAbsolute = path.isAbsolute(outputArg) ? path.resolve(outputArg) : path.resolve(projectDir, outputArg);
const outputRelative = path.relative(projectDir, outputAbsolute);
if (outputRelative === "" || outputRelative === ".." || outputRelative.startsWith(`..${path.sep}`) || path.isAbsolute(outputRelative)) {
  throw new Error("OUTPUT.mp4 must stay inside the project directory");
}
if (path.extname(outputRelative).toLowerCase() !== ".mp4") throw new Error("OUTPUT must use the .mp4 extension");
assertSafeId(path.basename(outputRelative, path.extname(outputRelative)), "output filename");
const outputPath = resolveProjectOutput(projectDir, outputRelative, "long render output");
assertPathAbsent(outputPath, "output");

if (process.platform === "win32" && /[&|<>^%!"]/u.test(`${projectDir}\n${outputPath}`)) {
  throw new Error("Windows render paths may not contain command-shell metacharacters");
}

const quality = process.env.HBG_RENDER_QUALITY ?? "high";
if (!new Set(["draft", "standard", "high"]).has(quality)) {
  throw new Error("HBG_RENDER_QUALITY must be draft, standard, or high");
}
const minimumFreeGiB = Number(process.env.HBG_MIN_FREE_GIB ?? 12);
if (!Number.isInteger(minimumFreeGiB) || minimumFreeGiB < 1 || minimumFreeGiB > 1024 * 1024) {
  throw new Error("HBG_MIN_FREE_GIB must be a positive integer");
}
const useGpu = process.env.HBG_USE_GPU ?? "auto";
if (!new Set(["auto", "1", "0"]).has(useGpu)) throw new Error("HBG_USE_GPU must be auto, 1, or 0");
const encodeTimeoutMs = Number(process.env.FFMPEG_ENCODE_TIMEOUT_MS ?? 7_200_000);
if (!Number.isInteger(encodeTimeoutMs) || encodeTimeoutMs < 1_000 || encodeTimeoutMs > 86_400_000) {
  throw new Error("FFMPEG_ENCODE_TIMEOUT_MS must be an integer between 1000 and 86400000");
}

function runNodeScript(name, args) {
  const result = spawnSync(process.execPath, [path.join(scriptDir, name), ...args], {
    cwd: projectDir,
    stdio: "inherit",
    shell: false,
  });
  if (result.error) throw new Error(`${name} could not start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${name} failed with exit ${result.status}`);
}

runNodeScript("preflight_long_render.mjs", [projectDir, String(minimumFreeGiB)]);
runNodeScript("validate_style_system.mjs", [projectDir]);

const hyperframes = resolveHyperFrames();
const versionProbe = runExecutable(hyperframes, ["--version"], { encoding: "utf8" });
if (versionProbe.error || versionProbe.status !== 0) {
  throw new Error("HyperFrames is not available from the existing runtime configuration. Run scripts/doctor.mjs; this renderer will not download it automatically.");
}
const gpuArgs = useGpu === "1" || (useGpu === "auto" && process.platform === "darwin") ? ["--gpu"] : [];
const renderArgs = ["render", "--quality", quality, ...gpuArgs, "--output", outputPath];

if (process.env.HBG_VALIDATE_ONLY === "1") {
  console.log(JSON.stringify({
    status: "validated",
    projectDir,
    outputPath,
    hyperframes,
    hyperframesVersion: String(versionProbe.stdout ?? "").trim(),
    quality,
    gpu: gpuArgs.length > 0,
    encodeTimeoutMs,
  }, null, 2));
  process.exit(0);
}

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
const result = runExecutable(hyperframes, renderArgs, {
  cwd: projectDir,
  stdio: "inherit",
  env: {
    ...process.env,
    PRODUCER_ENABLE_CHUNKED_ENCODE: "true",
    FFMPEG_ENCODE_TIMEOUT_MS: String(encodeTimeoutMs),
  },
});
if (result.error) throw new Error(`HyperFrames could not start: ${result.error.message}`);
if (result.status !== 0) throw new Error(`HyperFrames render failed with exit ${result.status}`);
if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size === 0) throw new Error(`render output is missing or empty: ${outputPath}`);
console.log(JSON.stringify({ outputPath, quality, hyperframes }, null, 2));
