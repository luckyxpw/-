#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
export const repositoryRoot = path.resolve(scriptDir, "..");
export const skillName = "hbg-life-simulation";
export const stateFileName = ".hbg-install-state.json";
export const manifestFileName = "install-manifest.json";
export const installerId = "hbg-life-simulation-installer";

const hyperFramesProbeEnvironment = Object.freeze({
  HYPERFRAMES_TELEMETRY_DISABLED: "1",
  HYPERFRAMES_NO_TELEMETRY: "1",
  DO_NOT_TRACK: "1",
  HYPERFRAMES_NO_UPDATE_CHECK: "1",
  HYPERFRAMES_NO_AUTO_INSTALL: "1",
  CI: "1",
});

function readJsonIfPresent(file) {
  try {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  } catch {
    return null;
  }
}

export function loadCompatibility() {
  return JSON.parse(fs.readFileSync(path.join(repositoryRoot, "compatibility.json"), "utf8"));
}

export function defaultInstallRoot() {
  if (process.env.HBG_HOME) return path.resolve(process.env.HBG_HOME);
  if (process.platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || os.homedir(), skillName);
  }
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), skillName);
}

export function defaultSkillsRoot(agent = "codex") {
  if (agent === "claude") return path.join(os.homedir(), ".claude", "skills");
  return path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "skills");
}

export function resolveLocations(options = {}) {
  const agent = options.agent || "codex";
  const installRoot = path.resolve(options.installRoot || defaultInstallRoot());
  const skillsRoot = path.resolve(options.target || defaultSkillsRoot(agent));
  return {
    agent,
    installRoot,
    skillsRoot,
    skillTarget: path.join(skillsRoot, skillName),
    manifestPath: path.join(installRoot, manifestFileName),
  };
}

function parseVersion(value) {
  const match = String(value || "").match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3] || 0)] : null;
}

export function versionAtLeast(value, minimum) {
  const actual = parseVersion(value);
  const required = parseVersion(minimum);
  if (!actual || !required) return false;
  for (let index = 0; index < 3; index += 1) {
    if (actual[index] !== required[index]) return actual[index] > required[index];
  }
  return true;
}

function pathEntries() {
  return (process.env.PATH || "").split(path.delimiter).filter(Boolean);
}

export function findExecutable(name, extraCandidates = []) {
  const candidates = [...extraCandidates].filter(Boolean);
  if (path.isAbsolute(name) || name.includes(path.sep) || (path.sep === "\\" && name.includes("/"))) {
    candidates.push(name);
  } else {
    const extensions = process.platform === "win32"
      ? (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";")
      : [""];
    for (const directory of pathEntries()) {
      for (const extension of extensions) candidates.push(path.join(directory, `${name}${extension}`));
      if (process.platform === "win32") candidates.push(path.join(directory, name));
    }
  }
  for (const candidate of candidates) {
    try {
      if (candidate && fs.statSync(candidate).isFile()) return path.resolve(candidate);
    } catch {
      // Continue to the next candidate.
    }
  }
  return null;
}

export function runCommand(command, args = [], options = {}) {
  if (!command) return { status: null, stdout: "", stderr: "", error: "command not found" };
  const isWindowsScript = process.platform === "win32" && /\.(cmd|bat)$/i.test(command);
  const quoteCmd = (value) => `"${String(value).replaceAll('"', '""')}"`;
  const executable = isWindowsScript ? (process.env.ComSpec || "cmd.exe") : command;
  const executableArgs = isWindowsScript
    ? ["/d", "/s", "/c", `call ${quoteCmd(command)} ${args.map(quoteCmd).join(" ")}`]
    : args;
  const result = spawnSync(executable, executableArgs, {
    cwd: options.cwd,
    env: {
      ...process.env,
      PYTHONDONTWRITEBYTECODE: "1",
      ...options.env,
    },
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    shell: false,
    windowsVerbatimArguments: isWindowsScript,
    windowsHide: true,
  });
  return {
    status: result.status,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    error: result.error?.message || null,
  };
}

function dependency(status, required, detail = {}) {
  return { status, required, ...detail };
}

function stateCandidates(locations) {
  const targetState = readJsonIfPresent(path.join(locations.skillTarget, stateFileName));
  const manifest = readJsonIfPresent(locations.manifestPath);
  return { state: targetState || manifest?.runtimeState || null, manifest };
}

function probeNode(compatibility) {
  const version = process.versions.node;
  const minimum = compatibility.required.node.minimum;
  return dependency(versionAtLeast(version, minimum) ? "found" : "incompatible", true, {
    path: process.execPath,
    version,
    minimum,
    source: "current-process",
  });
}

function probeNpm() {
  const executable = findExecutable(process.platform === "win32" ? "npm.cmd" : "npm");
  if (!executable) return dependency("missing", false, { detail: "npm is needed only when a JavaScript dependency must be installed" });
  const result = runCommand(executable, ["--version"]);
  return dependency(result.status === 0 ? "found" : "broken", false, {
    path: executable,
    version: result.stdout.trim() || null,
    detail: result.status === 0 ? null : (result.stderr.trim() || result.error),
  });
}

function executableFromState(state, name) {
  const configured = state?.dependencies?.[name]?.path;
  return configured && fs.existsSync(configured) ? configured : null;
}

function findNamedFile(root, names, maxDepth = 5) {
  if (!root || !fs.existsSync(root)) return null;
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const visit = (directory, depth) => {
    if (depth > maxDepth) return null;
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const entry of entries) {
      if (entry.isFile() && wanted.has(entry.name.toLowerCase())) return path.join(directory, entry.name);
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const match = visit(path.join(directory, entry.name), depth + 1);
      if (match) return match;
    }
    return null;
  };
  return visit(root, 0);
}

function probeHyperFrames(compatibility, locations, state, probeEnvironment) {
  const localBin = process.platform === "win32"
    ? path.join(locations.installRoot, "runtime", "node_modules", ".bin", "hyperframes.cmd")
    : path.join(locations.installRoot, "runtime", "node_modules", ".bin", "hyperframes");
  const executable = findExecutable(process.env.HYPERFRAMES_BIN || "hyperframes", [
    process.env.HYPERFRAMES_BIN,
    executableFromState(state, "hyperframes"),
    localBin,
  ]);
  if (!executable) return dependency("missing", true, { minimum: compatibility.required.hyperframes.minimum });
  const result = runCommand(executable, ["--version"], { env: probeEnvironment });
  const version = result.stdout.trim().match(/\d+\.\d+\.\d+/)?.[0] || null;
  const ok = result.status === 0 && versionAtLeast(version, compatibility.required.hyperframes.minimum);
  return dependency(result.status !== 0 ? "broken" : ok ? "found" : "incompatible", true, {
    path: executable,
    version,
    minimum: compatibility.required.hyperframes.minimum,
    source: executable.startsWith(locations.installRoot) ? "managed" : "existing",
    detail: result.status === 0 ? null : (result.stderr.trim() || result.error),
  });
}

function probeFfmpegBinary(name, compatibility, locations, state) {
  const portableRoot = path.join(locations.installRoot, "tools", "ffmpeg", "node_modules");
  const portable = findNamedFile(portableRoot, process.platform === "win32" ? [`${name}.exe`] : [name]);
  const executable = findExecutable(process.env[name === "ffmpeg" ? "FFMPEG_BIN" : "FFPROBE_BIN"] || name, [
    executableFromState(state, name),
    portable,
  ]);
  if (!executable) return dependency("missing", true);
  const versionResult = runCommand(executable, ["-version"]);
  const version = `${versionResult.stdout}\n${versionResult.stderr}`.match(/ff(?:mpeg|probe) version\s+[^\d]*(\d+\.\d+(?:\.\d+)?)/i)?.[1] || null;
  let capabilityDefects = [];
  if (name === "ffmpeg" && versionResult.status === 0) {
    const encoders = runCommand(executable, ["-hide_banner", "-encoders"]);
    const filters = runCommand(executable, ["-hide_banner", "-filters"]);
    const encoderText = `${encoders.stdout}\n${encoders.stderr}`;
    const filterText = `${filters.stdout}\n${filters.stderr}`;
    capabilityDefects = [
      ...compatibility.required.ffmpeg.requiredEncoders.filter((item) => !new RegExp(`\\b${item}\\b`).test(encoderText)).map((item) => `encoder:${item}`),
      ...compatibility.required.ffmpeg.requiredFilters.filter((item) => !new RegExp(`\\b${item}\\b`).test(filterText)).map((item) => `filter:${item}`),
    ];
  }
  const versionOk = versionAtLeast(version, compatibility.required.ffmpeg.minimum);
  const ok = versionResult.status === 0 && versionOk && capabilityDefects.length === 0;
  return dependency(versionResult.status !== 0 ? "broken" : ok ? "found" : "incompatible", true, {
    path: executable,
    version,
    minimum: compatibility.required.ffmpeg.minimum,
    source: executable.startsWith(locations.installRoot) ? "managed" : "existing",
    missingCapabilities: capabilityDefects,
    detail: versionResult.status === 0 ? null : (versionResult.stderr.trim() || versionResult.error),
  });
}

function pythonCandidates(state) {
  const configured = state?.dependencies?.python;
  const values = [];
  if (process.env.HBG_PYTHON_BIN) values.push({ command: process.env.HBG_PYTHON_BIN, args: [] });
  if (configured?.path) values.push({ command: configured.path, args: configured.args || [] });
  if (process.platform === "win32") values.push({ command: "py", args: ["-3"] }, { command: "python", args: [] }, { command: "python3", args: [] });
  else values.push({ command: "python3", args: [] }, { command: "python", args: [] });
  return values;
}

function probePython(compatibility, locations, state) {
  const managedPython = process.platform === "win32"
    ? path.join(locations.installRoot, "envs", "hbg-life", "Scripts", "python.exe")
    : path.join(locations.installRoot, "envs", "hbg-life", "bin", "python");
  const windowsUserPython = process.platform === "win32" && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "Programs", "Python", "Python312", "python.exe")
    : null;
  const candidates = [
    ...(fs.existsSync(managedPython) ? [{ command: managedPython, args: [] }] : []),
    ...(windowsUserPython && fs.existsSync(windowsUserPython) ? [{ command: windowsUserPython, args: [] }] : []),
    ...pythonCandidates(state),
  ];
  for (const candidate of candidates) {
    const executable = findExecutable(candidate.command, [candidate.command]);
    if (!executable) continue;
    const result = runCommand(executable, [...candidate.args, "-c", "import json,sys; print(json.dumps({'path':sys.executable,'version':'.'.join(map(str,sys.version_info[:3]))}))"]);
    if (result.status !== 0) continue;
    try {
      const info = JSON.parse(result.stdout.trim());
      const ok = versionAtLeast(info.version, compatibility.required.python.minimum);
      return dependency(ok ? "found" : "incompatible", true, {
        path: executable,
        args: candidate.args,
        resolvedPath: info.path,
        version: info.version,
        minimum: compatibility.required.python.minimum,
        source: info.path.startsWith(locations.installRoot) ? "managed" : "existing",
      });
    } catch {
      // Continue to another Python launcher.
    }
  }
  return dependency("missing", true, { minimum: compatibility.required.python.minimum });
}

function probeEdgeTts(compatibility, python) {
  if (python.status !== "found") return dependency("missing", true, { minimum: compatibility.required.edgeTts.minimum });
  const code = "import importlib.metadata as m; print(m.version('edge-tts'))";
  const result = runCommand(python.path, [...(python.args || []), "-c", code]);
  const version = result.stdout.trim() || null;
  const ok = result.status === 0 && versionAtLeast(version, compatibility.required.edgeTts.minimum);
  return dependency(result.status !== 0 ? "missing" : ok ? "found" : "incompatible", true, {
    path: python.path,
    version,
    minimum: compatibility.required.edgeTts.minimum,
    source: python.source,
  });
}

function probeBrowser(hyperframes, state, locations) {
  const statePath = state?.dependencies?.browser?.path;
  const envPath = process.env.HYPERFRAMES_BROWSER_PATH;
  const managedPath = findNamedFile(
    path.join(locations.installRoot, "browser-home"),
    process.platform === "win32" ? ["chrome-headless-shell.exe", "chrome.exe"] : ["chrome-headless-shell", "chrome", "chromium"],
    8,
  );
  for (const [source, candidate] of [["environment", envPath], ["state", statePath], ["managed", managedPath]]) {
    if (candidate && fs.existsSync(candidate)) return dependency("found", true, { path: path.resolve(candidate), source });
  }
  return dependency("missing", true, {
    detail: hyperframes.status === "found"
      ? "Set HYPERFRAMES_BROWSER_PATH or run the installer to resolve a browser without invoking the network-capable HyperFrames probe"
      : "HyperFrames must be available before its browser can be resolved",
  });
}

function probeCjkFont(compatibility) {
  if (process.platform === "win32") {
    const fonts = path.join(process.env.WINDIR || "", "Fonts");
    const match = ["msyh.ttc", "msyhbd.ttc", "simhei.ttf"].map((name) => path.join(fonts, name)).find((file) => fs.existsSync(file));
    return dependency(match ? "found" : "missing", false, { path: match || null, families: compatibility.recommended.cjkFontFamilies });
  }
  if (process.platform === "darwin") {
    const candidate = "/System/Library/Fonts/PingFang.ttc";
    return dependency(fs.existsSync(candidate) ? "found" : "missing", false, { path: fs.existsSync(candidate) ? candidate : null, families: compatibility.recommended.cjkFontFamilies });
  }
  const fcMatch = findExecutable("fc-match");
  const result = fcMatch ? runCommand(fcMatch, ["Noto Sans CJK SC", "-f", "%{file}"]) : null;
  const candidate = result?.stdout.trim();
  return dependency(result?.status === 0 && candidate && fs.existsSync(candidate) ? "found" : "missing", false, { path: candidate || null, families: compatibility.recommended.cjkFontFamilies });
}

function probeHyperFramesSkills(locations) {
  const names = ["hyperframes", "hyperframes-cli", "hyperframes-core", "hyperframes-creative", "hyperframes-animation"];
  const searchRoots = [locations.skillsRoot];
  if (locations.agent === "codex") {
    const bundledRoot = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "skills");
    if (!searchRoots.some((root) => path.resolve(root) === path.resolve(bundledRoot))) searchRoots.push(bundledRoot);
  }
  const missing = names.filter((name) => !searchRoots.some((root) => fs.existsSync(path.join(root, name, "SKILL.md"))));
  return dependency(missing.length === 0 ? "found" : "missing", true, {
    path: locations.skillsRoot,
    searchRoots,
    requiredSkills: names,
    missingSkills: missing,
  });
}

export function parseCommonArgs(argv) {
  const options = { agent: "codex", json: false, showPaths: false, installRoot: null, target: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--json") options.json = true;
    else if (argument === "--show-paths") options.showPaths = true;
    else if (argument === "--agent") options.agent = argv[++index];
    else if (argument === "--install-root") options.installRoot = argv[++index];
    else if (argument === "--target") options.target = argv[++index];
    else if (argument === "--help" || argument === "-h") options.help = true;
    else options.unknown = [...(options.unknown || []), argument];
  }
  if (!['codex', 'claude'].includes(options.agent)) throw new Error("--agent must be codex or claude");
  if (options.unknown?.length) throw new Error(`Unknown option(s): ${options.unknown.join(", ")}`);
  return options;
}

export function runDoctor(options = {}) {
  const compatibility = loadCompatibility();
  const locations = resolveLocations(options);
  const { state, manifest } = stateCandidates(locations);
  const dependencies = {};
  dependencies.node = probeNode(compatibility);
  dependencies.npm = probeNpm();
  dependencies.hyperframes = probeHyperFrames(compatibility, locations, state, hyperFramesProbeEnvironment);
  dependencies.ffmpeg = probeFfmpegBinary("ffmpeg", compatibility, locations, state);
  dependencies.ffprobe = probeFfmpegBinary("ffprobe", compatibility, locations, state);
  dependencies.python = probePython(compatibility, locations, state);
  dependencies.edgeTts = probeEdgeTts(compatibility, dependencies.python);
  dependencies.browser = probeBrowser(dependencies.hyperframes, state, locations);
  dependencies.hyperframesSkills = probeHyperFramesSkills(locations);
  dependencies.cjkFont = probeCjkFont(compatibility);
  for (const [name, config] of Object.entries(compatibility.optional)) {
    dependencies[name] = dependency("skipped", false, { installByDefault: false, purpose: config.purpose });
  }
  const requiredMissing = Object.entries(dependencies)
    .filter(([, value]) => value.required && value.status !== "found")
    .map(([name]) => name);
  return {
    schemaVersion: 1,
    ok: requiredMissing.length === 0,
    readonly: true,
    platform: process.platform,
    arch: process.arch,
    locations,
    dependencies,
    requiredMissing,
    existingManifest: manifest?.managedBy === installerId,
  };
}

function redactPathText(value) {
  let text = String(value);
  if (/^(?:[A-Za-z]:[\\/]|\\\\)/.test(text)) {
    return `<path:${path.win32.basename(text) || "root"}>`;
  }
  if (text.startsWith("/")) return `<path:${path.posix.basename(text) || "root"}>`;
  text = text.replace(/(?:[A-Za-z]:[\\/]|\\\\)[^;\r\n]*/g, "<path>");
  text = text.replace(/(?<![:/A-Za-z0-9])\/(?!\/)[^;\r\n]*/g, "<path>");
  const roots = new Set([
    os.homedir(), process.env.HOME, process.env.USERPROFILE, process.env.LOCALAPPDATA,
    process.env.APPDATA, process.env.CODEX_HOME, process.env.HBG_HOME,
  ].filter(Boolean).map((item) => path.resolve(item)));
  for (const root of [...roots].sort((a, b) => b.length - a.length)) {
    const escaped = root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(escaped, process.platform === "win32" ? "gi" : "g"), "~");
  }
  return text;
}

export function redactReportPaths(value, showPaths = false) {
  if (showPaths) return value;
  if (typeof value === "string") return redactPathText(value);
  if (Array.isArray(value)) return value.map((item) => redactReportPaths(item, false));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactReportPaths(item, false)]));
}

export function printDoctor(report, json = false, showPaths = false) {
  const printable = redactReportPaths(report, showPaths);
  if (json) {
    process.stdout.write(`${JSON.stringify(printable, null, 2)}\n`);
    return;
  }
  console.log(`HBG Life Simulation doctor (${printable.platform}/${printable.arch})`);
  for (const [name, item] of Object.entries(printable.dependencies)) {
    const label = item.status.toUpperCase().padEnd(12);
    const version = item.version ? ` ${item.version}` : "";
    const location = item.path ? ` (${item.path})` : "";
    console.log(`${label} ${name}${version}${location}`);
    if (item.missingCapabilities?.length) console.log(`             missing: ${item.missingCapabilities.join(", ")}`);
  }
  console.log(report.ok ? "doctor=pass" : `doctor=needs-action (${report.requiredMissing.join(", ")})`);
  console.log("Optional Docker, Whisper, Kokoro, and MusicGen are not installed by default.");
}

function usage() {
  console.log("Usage: node scripts/doctor.mjs [--json] [--show-paths] [--agent codex|claude] [--install-root PATH] [--target SKILLS_DIR]");
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  try {
    const options = parseCommonArgs(process.argv.slice(2));
    if (options.help) {
      usage();
    } else {
      const report = runDoctor(options);
      printDoctor(report, options.json, options.showPaths);
      process.exitCode = report.ok ? 0 : 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
