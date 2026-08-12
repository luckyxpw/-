#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  installerId,
  loadCompatibility,
  parseCommonArgs,
  printDoctor,
  redactReportPaths,
  repositoryRoot,
  resolveLocations,
  runCommand,
  runDoctor,
  skillName,
  stateFileName,
} from "./doctor.mjs";

const optionalNames = new Set(["docker", "whisper", "kokoro", "musicgen"]);
const excludedTopLevel = new Set([".git", ".github", "docs", "tests", "node_modules"]);
const allowedTopLevelFiles = new Set(["SKILL.md", "LICENSE", "compatibility.json"]);

function parseArgs(argv) {
  const commonArgs = [];
  const options = { yes: false, dryRun: false, json: false, showPaths: false, withOptional: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--yes") options.yes = true;
    else if (argument === "--dry-run") options.dryRun = true;
    else if (argument === "--json") options.json = true;
    else if (argument === "--with-optional") options.withOptional.push(argv[++index]);
    else if (argument === "--show-paths") {
      options.showPaths = true;
      commonArgs.push(argument);
    }
    else if (["--agent", "--install-root", "--target"].includes(argument)) commonArgs.push(argument, argv[++index]);
    else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new Error(`Unknown option: ${argument}`);
  }
  const common = parseCommonArgs([...commonArgs, ...(options.json ? ["--json"] : [])]);
  for (const name of options.withOptional) {
    if (!optionalNames.has(name)) throw new Error(`Unsupported optional dependency: ${name}`);
  }
  return { ...common, ...options };
}

function utcStamp() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function listSkillSourceFiles() {
  const output = [];
  const visit = (directory, relative = "") => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!relative && excludedTopLevel.has(entry.name)) continue;
      const childRelative = path.join(relative, entry.name);
      if (!relative && entry.isFile() && !allowedTopLevelFiles.has(entry.name)) continue;
      const child = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(child, childRelative);
      else if (entry.isFile()) output.push(childRelative);
    }
  };
  visit(repositoryRoot);
  return output.sort();
}

function action(id, reason, extra = {}) {
  return { id, reason, ...extra };
}

function planInstall(options, report) {
  const compatibility = loadCompatibility();
  const actions = [];
  const skipped = [];
  for (const [name, item] of Object.entries(report.dependencies)) {
    if (!item.required) continue;
    if (item.status === "found") skipped.push({ dependency: name, reason: "compatible installation found", path: item.path || null, version: item.version || null });
  }
  if (report.dependencies.node.status !== "found") {
    actions.push(action("require-node", `Install Node.js ${compatibility.required.node.minimum}+ outside this installer, then rerun`, { automatic: false, blocking: true }));
  }
  if (report.dependencies.hyperframes.status === "missing") {
    actions.push(action("install-hyperframes", "No compatible HyperFrames installation was found", {
      package: `${compatibility.required.hyperframes.npmPackage}@${compatibility.required.hyperframes.preferred}`,
      target: path.join(report.locations.installRoot, "runtime"),
      automatic: true,
    }));
  } else if (report.dependencies.hyperframes.status !== "found") {
    actions.push(action("require-hyperframes-upgrade", `Upgrade or remove the incompatible HyperFrames installation at ${report.dependencies.hyperframes.path || "the detected path"}; this installer will not create a duplicate`, { automatic: false, blocking: true }));
  }
  const ffmpegMissing = report.dependencies.ffmpeg.status !== "found" || report.dependencies.ffprobe.status !== "found";
  const ffmpegIncompatible = [report.dependencies.ffmpeg, report.dependencies.ffprobe]
    .some((item) => item.status !== "found" && item.status !== "missing");
  if (ffmpegIncompatible) {
    actions.push(action("require-ffmpeg-repair", "An existing FFmpeg/FFprobe installation is incompatible or lacks required codecs/filters; repair it or explicitly point FFMPEG_BIN/FFPROBE_BIN to a compatible build", { automatic: false, blocking: true }));
  } else if (ffmpegMissing) {
    actions.push(action("install-ffmpeg", "FFmpeg/FFprobe or required codecs/filters are missing", {
      target: path.join(report.locations.installRoot, "tools", "ffmpeg"),
      automatic: true,
    }));
  }
  if (report.dependencies.python.status !== "found") {
    actions.push(action("require-python", `Install Python ${compatibility.required.python.minimum}+ outside this installer, preferably on a non-system drive, then rerun`, { automatic: false, blocking: true }));
  }
  if (report.dependencies.edgeTts.status === "missing" && report.dependencies.python.status === "found") {
    actions.push(action("install-edge-tts", "edge-tts is missing or incompatible", {
      package: `${compatibility.required.edgeTts.pipPackage}==${compatibility.required.edgeTts.preferred}`,
      target: path.join(report.locations.installRoot, "envs", "hbg-life"),
      automatic: true,
    }));
  } else if (report.dependencies.edgeTts.status !== "found" && report.dependencies.python.status === "found") {
    actions.push(action("require-edge-tts-repair", "The existing edge-tts package is incompatible; repair or upgrade that environment explicitly before continuing", { automatic: false, blocking: true }));
  }
  if (report.dependencies.browser.status !== "found") {
    actions.push(action("install-browser", "No HyperFrames-compatible browser was found", {
      target: path.join(report.locations.installRoot, "browser-home"),
      automatic: true,
    }));
  }
  if (report.dependencies.hyperframesSkills.status !== "found") {
    const automatic = report.locations.agent === "codex" && !options.target;
    actions.push(action(automatic ? "install-hyperframes-skills" : "require-hyperframes-skills", "Required official HyperFrames Agent skills are missing", {
      automatic,
      blocking: !automatic,
      skills: report.dependencies.hyperframesSkills.missingSkills,
      target: report.locations.skillsRoot,
    }));
  }
  for (const name of optionalNames) {
    if (options.withOptional.includes(name)) {
      skipped.push({ dependency: name, reason: "explicitly requested, but optional component installation is manual and does not block the base skill" });
    } else {
      skipped.push({ dependency: name, reason: "optional; not installed by default" });
    }
  }
  const needsNpm = actions.some((step) => ["install-hyperframes", "install-ffmpeg"].includes(step.id));
  if (needsNpm && report.dependencies.npm.status !== "found") {
    actions.unshift(action("require-npm", "npm is required only for the planned missing portable components", { automatic: false, blocking: true }));
  }
  actions.push(action("install-skill", "Install or update the skill atomically", { target: report.locations.skillTarget, automatic: true }));
  actions.push(action("write-manifest", "Record installer-owned paths and reused dependencies", { target: report.locations.manifestPath, automatic: true }));
  return {
    schemaVersion: 1,
    mode: options.dryRun ? "dry-run" : options.yes ? "apply" : "plan",
    willWrite: options.yes && !options.dryRun,
    requiresConfirmation: !options.yes,
    actions,
    skipped,
  };
}

function ensureDirectory(directory, createdDirectories) {
  if (fs.existsSync(directory)) return;
  fs.mkdirSync(directory, { recursive: true });
  createdDirectories.push(path.resolve(directory));
}

function runOrThrow(command, args, label, options = {}) {
  const result = runCommand(command, args, options);
  if (result.status !== 0) throw new Error(`${label} failed: ${result.stderr.trim() || result.stdout.trim() || result.error || `exit ${result.status}`}`);
  return result;
}

function npmExecutable(report) {
  return report.dependencies.npm.path || (process.platform === "win32" ? "npm.cmd" : "npm");
}

function installHyperFrames(report, compatibility, createdDirectories) {
  const runtime = path.join(report.locations.installRoot, "runtime");
  ensureDirectory(runtime, createdDirectories);
  runOrThrow(npmExecutable(report), ["install", "--prefix", runtime, "--no-audit", "--no-fund", `${compatibility.required.hyperframes.npmPackage}@${compatibility.required.hyperframes.preferred}`], "HyperFrames installation", {
    env: { NPM_CONFIG_CACHE: path.join(report.locations.installRoot, "cache", "npm") },
  });
}

function installFfmpeg(report, compatibility, createdDirectories) {
  const target = path.join(report.locations.installRoot, "tools", "ffmpeg");
  ensureDirectory(target, createdDirectories);
  const packages = compatibility.required.ffmpeg.portablePackages;
  runOrThrow(npmExecutable(report), [
    "install", "--prefix", target, "--no-audit", "--no-fund",
    `ffmpeg-static@${packages["ffmpeg-static"]}`,
    `ffprobe-static@${packages["ffprobe-static"]}`,
  ], "portable FFmpeg installation", { env: { NPM_CONFIG_CACHE: path.join(report.locations.installRoot, "cache", "npm") } });
}

function installEdgeTts(report, compatibility, createdDirectories) {
  if (report.dependencies.python.status !== "found") throw new Error("Python is not yet discoverable; rerun the installer after Python installation completes.");
  const venv = path.join(report.locations.installRoot, "envs", "hbg-life");
  ensureDirectory(path.dirname(venv), createdDirectories);
  runOrThrow(report.dependencies.python.path, [...(report.dependencies.python.args || []), "-m", "venv", venv], "Python virtual environment creation", {
    env: { PIP_CACHE_DIR: path.join(report.locations.installRoot, "cache", "pip") },
  });
  const venvPython = process.platform === "win32" ? path.join(venv, "Scripts", "python.exe") : path.join(venv, "bin", "python");
  runOrThrow(venvPython, ["-m", "pip", "install", "--disable-pip-version-check", `${compatibility.required.edgeTts.pipPackage}==${compatibility.required.edgeTts.preferred}`], "edge-tts installation", {
    env: { PIP_CACHE_DIR: path.join(report.locations.installRoot, "cache", "pip") },
  });
}

function managedHyperframesPath(locations) {
  return process.platform === "win32"
    ? path.join(locations.installRoot, "runtime", "node_modules", ".bin", "hyperframes.cmd")
    : path.join(locations.installRoot, "runtime", "node_modules", ".bin", "hyperframes");
}

function managedPythonPath(locations) {
  return process.platform === "win32"
    ? path.join(locations.installRoot, "envs", "hbg-life", "Scripts", "python.exe")
    : path.join(locations.installRoot, "envs", "hbg-life", "bin", "python");
}

function prepareRuntimeState(report) {
  const dependencies = dependencyState(report);
  const managedHyperframes = managedHyperframesPath(report.locations);
  const managedPython = managedPythonPath(report.locations);
  if (fs.existsSync(managedHyperframes)) dependencies.hyperframes = { path: managedHyperframes, args: [], version: null, source: "managed" };
  const ffmpegRoot = path.join(report.locations.installRoot, "tools", "ffmpeg", "node_modules");
  const managedFfmpeg = findManagedMediaBinary(ffmpegRoot, "ffmpeg");
  const managedFfprobe = findManagedMediaBinary(ffmpegRoot, "ffprobe");
  if (managedFfmpeg) dependencies.ffmpeg = { path: managedFfmpeg, args: [], version: null, source: "managed" };
  if (managedFfprobe) dependencies.ffprobe = { path: managedFfprobe, args: [], version: null, source: "managed" };
  if (fs.existsSync(managedPython)) {
    const pythonVersion = runCommand(managedPython, ["-c", "import sys; print('.'.join(map(str,sys.version_info[:3])))"]);
    dependencies.python = { path: managedPython, args: [], version: pythonVersion.stdout.trim() || null, source: "managed" };
    const edgeVersion = runCommand(managedPython, ["-c", "import importlib.metadata as m; print(m.version('edge-tts'))"]);
    if (edgeVersion.status === 0) dependencies.edgeTts = { path: managedPython, args: [], version: edgeVersion.stdout.trim(), source: "managed" };
  }
  return { schemaVersion: 1, managedBy: installerId, dependencies };
}

function findManagedMediaBinary(root, name) {
  if (!fs.existsSync(root)) return null;
  const wanted = process.platform === "win32" ? `${name}.exe` : name;
  const queue = [{ directory: root, depth: 0 }];
  while (queue.length) {
    const { directory, depth } = queue.shift();
    let entries;
    try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { continue; }
    const hit = entries.find((entry) => entry.isFile() && entry.name.toLowerCase() === wanted.toLowerCase());
    if (hit) return path.join(directory, hit.name);
    if (depth < 5) for (const entry of entries) if (entry.isDirectory()) queue.push({ directory: path.join(directory, entry.name), depth: depth + 1 });
  }
  return null;
}

function hashFile(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function skillMatches(target, files, runtimeState) {
  if (!fs.existsSync(target)) return false;
  for (const relative of files) {
    const source = path.join(repositoryRoot, relative);
    const installed = path.join(target, relative);
    if (!fs.existsSync(installed) || hashFile(source) !== hashFile(installed)) return false;
  }
  const state = path.join(target, stateFileName);
  if (!fs.existsSync(state)) return false;
  try {
    return JSON.stringify(JSON.parse(fs.readFileSync(state, "utf8"))) === JSON.stringify(runtimeState);
  } catch {
    return false;
  }
}

function installBrowser(report, createdDirectories) {
  let hyperframes = report.dependencies.hyperframes.path;
  if (!hyperframes) {
    hyperframes = process.platform === "win32"
      ? path.join(report.locations.installRoot, "runtime", "node_modules", ".bin", "hyperframes.cmd")
      : path.join(report.locations.installRoot, "runtime", "node_modules", ".bin", "hyperframes");
  }
  const browserHome = path.join(report.locations.installRoot, "browser-home");
  ensureDirectory(browserHome, createdDirectories);
  const env = {
    HOME: browserHome,
    USERPROFILE: browserHome,
    HYPERFRAMES_TELEMETRY_DISABLED: "1",
    HYPERFRAMES_NO_TELEMETRY: "1",
    DO_NOT_TRACK: "1",
    HYPERFRAMES_NO_UPDATE_CHECK: "1",
    HYPERFRAMES_NO_AUTO_INSTALL: "1",
  };
  runOrThrow(hyperframes, ["browser", "ensure"], "HyperFrames browser installation", { env });
  const resolved = runOrThrow(hyperframes, ["browser", "path"], "HyperFrames browser discovery", { env }).stdout.trim().split(/\r?\n/).filter(Boolean).at(-1);
  return resolved && fs.existsSync(resolved) ? path.resolve(resolved) : null;
}

function installHyperFramesSkills(report) {
  const skills = report.dependencies.hyperframesSkills.missingSkills || [];
  if (!skills.length) return;
  runOrThrow(report.dependencies.hyperframes.path, ["skills", "update", ...skills], "HyperFrames Agent skills installation", {
    env: {
      HOME: report.locations.installRoot,
      USERPROFILE: report.locations.installRoot,
      HYPERFRAMES_TELEMETRY_DISABLED: "1",
      HYPERFRAMES_NO_TELEMETRY: "1",
      DO_NOT_TRACK: "1",
      HYPERFRAMES_NO_UPDATE_CHECK: "1",
      HYPERFRAMES_NO_AUTO_INSTALL: "1",
    },
  });
}

function installSkill(report, runtimeState, createdDirectories) {
  const files = listSkillSourceFiles();
  if (skillMatches(report.locations.skillTarget, files, runtimeState)) {
    const installedFiles = files.map((relative) => path.join(report.locations.skillTarget, relative)).concat(path.join(report.locations.skillTarget, stateFileName));
    return { backup: null, installedFiles, unchanged: true };
  }
  const stagingParent = report.locations.skillsRoot;
  ensureDirectory(stagingParent, createdDirectories);
  const staging = path.join(stagingParent, `.${skillName}.staging-${process.pid}-${Date.now()}`);
  const backup = `${report.locations.skillTarget}.backup-${utcStamp()}`;
  const stagedFiles = [];
  fs.mkdirSync(staging);
  try {
    for (const relative of files) {
      const source = path.join(repositoryRoot, relative);
      const destination = path.join(staging, relative);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(source, destination);
      fs.chmodSync(destination, fs.statSync(source).mode);
      stagedFiles.push(destination);
    }
    fs.writeFileSync(path.join(staging, stateFileName), `${JSON.stringify(runtimeState, null, 2)}\n`);
    const checks = fs.readdirSync(path.join(staging, "scripts"));
    for (const name of checks.filter((value) => value.endsWith(".mjs"))) runOrThrow(process.execPath, ["--check", path.join(staging, "scripts", name)], `syntax check ${name}`);
    if (fs.existsSync(report.locations.skillTarget)) fs.renameSync(report.locations.skillTarget, backup);
    try {
      fs.renameSync(staging, report.locations.skillTarget);
    } catch (error) {
      if (fs.existsSync(backup) && !fs.existsSync(report.locations.skillTarget)) fs.renameSync(backup, report.locations.skillTarget);
      throw error;
    }
    return {
      backup: fs.existsSync(backup) ? backup : null,
      installedFiles: stagedFiles.map((file) => path.join(report.locations.skillTarget, path.relative(staging, file))).concat(path.join(report.locations.skillTarget, stateFileName)),
    };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

function dependencyState(finalReport) {
  const state = {};
  for (const name of ["node", "hyperframes", "ffmpeg", "ffprobe", "python", "edgeTts", "browser"]) {
    const item = finalReport.dependencies[name];
    if (item?.status !== "found") continue;
    state[name] = {
      path: item.path || null,
      args: item.args || [],
      version: item.version || null,
      source: item.source === "managed" ? "managed" : "existing",
    };
  }
  return state;
}

function execute(options, initialReport, plan) {
  const compatibility = loadCompatibility();
  const createdDirectories = [];
  const blockers = plan.actions.filter((step) => step.blocking);
  if (blockers.length) throw new Error(`Manual prerequisites required: ${blockers.map((step) => step.id).join(", ")}`);
  for (const step of plan.actions) {
    if (step.id === "install-hyperframes") installHyperFrames(initialReport, compatibility, createdDirectories);
    else if (step.id === "install-ffmpeg") installFfmpeg(initialReport, compatibility, createdDirectories);
  }

  let refreshed = runDoctor(options);
  if (plan.actions.some((step) => step.id === "install-edge-tts")) {
    installEdgeTts(refreshed, compatibility, createdDirectories);
    refreshed = runDoctor(options);
  }
  if (plan.actions.some((step) => step.id === "install-browser")) {
    const installedBrowser = installBrowser(refreshed, createdDirectories);
    if (installedBrowser) {
      refreshed.dependencies.browser = { status: "found", required: true, path: installedBrowser, source: "managed" };
    }
    refreshed = runDoctor(options);
    if (installedBrowser && refreshed.dependencies.browser.status !== "found") {
      refreshed.dependencies.browser = { status: "found", required: true, path: installedBrowser, source: "managed" };
      refreshed.requiredMissing = refreshed.requiredMissing.filter((name) => name !== "browser");
    }
  }
  if (plan.actions.some((step) => step.id === "install-hyperframes-skills")) {
    installHyperFramesSkills(refreshed);
    refreshed = runDoctor(options);
  }

  const runtimeState = prepareRuntimeState(refreshed);
  const stateAwareReport = runDoctor({ ...options, target: refreshed.locations.skillsRoot });
  const unresolvedBeforeSkill = stateAwareReport.requiredMissing.filter((name) => {
    if (name === "edgeTts" && runtimeState.dependencies.edgeTts) return false;
    if (name === "hyperframes" && runtimeState.dependencies.hyperframes) return false;
    if (name === "python" && runtimeState.dependencies.python) return false;
    if (name === "browser" && runtimeState.dependencies.browser) return false;
    if (name === "ffmpeg" && runtimeState.dependencies.ffmpeg) return false;
    if (name === "ffprobe" && runtimeState.dependencies.ffprobe) return false;
    return true;
  });
  if (unresolvedBeforeSkill.length) throw new Error(`Required dependencies are still unavailable: ${unresolvedBeforeSkill.join(", ")}`);
  const skillResult = installSkill(refreshed, runtimeState, createdDirectories);
  let previousManifest = null;
  try {
    previousManifest = JSON.parse(fs.readFileSync(refreshed.locations.manifestPath, "utf8"));
  } catch {
    previousManifest = null;
  }
  const managedRuntimePaths = [];
  const addManagedRuntimePath = (relative) => {
    const candidate = path.join(refreshed.locations.installRoot, relative);
    if (fs.existsSync(candidate)) managedRuntimePaths.push(candidate);
  };
  if (plan.actions.some((step) => step.id === "install-hyperframes")) addManagedRuntimePath("runtime");
  if (plan.actions.some((step) => step.id === "install-ffmpeg")) addManagedRuntimePath(path.join("tools", "ffmpeg"));
  if (plan.actions.some((step) => step.id === "install-edge-tts")) addManagedRuntimePath(path.join("envs", "hbg-life"));
  if (plan.actions.some((step) => step.id === "install-browser")) addManagedRuntimePath("browser-home");
  for (const existing of previousManifest?.managedRuntimePaths || []) {
    if (fs.existsSync(existing) && !managedRuntimePaths.some((item) => path.resolve(item) === path.resolve(existing))) managedRuntimePaths.push(existing);
  }
  const manifest = {
    schemaVersion: 1,
    managedBy: installerId,
    skillName,
    installedAt: new Date().toISOString(),
    installRoot: refreshed.locations.installRoot,
    skillTarget: refreshed.locations.skillTarget,
    backupPath: skillResult.backup || previousManifest?.backupPath || null,
    unchanged: skillResult.unchanged || false,
    managedPaths: [refreshed.locations.skillTarget],
    managedRuntimePaths,
    createdDirectories,
    installedFiles: skillResult.installedFiles,
    runtimeState,
    reusedDependencies: Object.fromEntries(Object.entries(refreshed.dependencies).filter(([, value]) => value.required && value.status === "found" && value.source !== "managed")),
    installedDependencies: Object.fromEntries(Object.entries(refreshed.dependencies).filter(([, value]) => value.status === "found" && value.source === "managed")),
  };
  ensureDirectory(refreshed.locations.installRoot, createdDirectories);
  fs.writeFileSync(refreshed.locations.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const finalReport = runDoctor(options);
  return { manifest, finalReport };
}

function printPlan(report, plan, options) {
  const payload = redactReportPaths({ doctor: report, plan }, options.showPaths);
  if (options.json) process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  else {
    printDoctor(report, false, options.showPaths);
    console.log("Install plan:");
    for (const step of plan.actions) console.log(`  ${step.id}: ${step.reason}`);
    if (!options.yes || options.dryRun) console.log("No files were changed. Re-run with --yes to apply the plan.");
  }
}

function usage() {
  console.log("Usage: node scripts/install.mjs [--dry-run] [--yes] [--json] [--show-paths] [--agent codex|claude] [--install-root PATH] [--target SKILLS_DIR] [--with-optional NAME]");
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      usage();
    } else {
      const report = runDoctor(options);
      const plan = planInstall(options, report);
      if (!options.yes || options.dryRun) {
        printPlan(report, plan, options);
      } else {
        const result = execute(options, report, plan);
        const payload = { doctorBefore: report, plan, manifest: result.manifest, doctorAfter: result.finalReport };
        if (options.json) process.stdout.write(`${JSON.stringify(redactReportPaths(payload, options.showPaths), null, 2)}\n`);
        else {
          console.log(`Installed ${skillName} to ${result.manifest.skillTarget}`);
          console.log(result.finalReport.ok ? "doctor=pass" : `doctor=needs-action (${result.finalReport.requiredMissing.join(", ")})`);
        }
        process.exitCode = result.finalReport.ok ? 0 : 1;
      }
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
