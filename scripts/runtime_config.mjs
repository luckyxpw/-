import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const skillRoot = path.resolve(scriptDir, "..");

export function runtimeStatePath() {
  return path.resolve(process.env.HBG_RUNTIME_STATE || path.join(skillRoot, ".hbg-install-state.json"));
}

export function readRuntimeState() {
  const file = runtimeStatePath();
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`Invalid HBG runtime state at ${file}: ${error.message}`);
  }
}

export function findExecutable(command) {
  if (!command || typeof command !== "string") return null;
  const hasPath = path.isAbsolute(command) || command.includes("/") || command.includes("\\");
  if (hasPath) return fs.existsSync(command) && fs.statSync(command).isFile() ? path.resolve(command) : null;
  if (process.platform !== "win32") return command;
  const extensions = path.extname(command)
    ? [""]
    : (process.env.PATHEXT || ".COM;.EXE;.CMD;.BAT").split(";");
  for (const directory of (process.env.PATH || "").split(path.delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = path.join(directory, `${command}${extension}`);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // Continue searching PATH.
      }
    }
  }
  return command;
}

export function runExecutable(command, args = [], options = {}) {
  if (!command) throw new Error("Executable path is required");
  const resolvedCommand = findExecutable(command) ?? command;
  const useCmd = process.platform === "win32" && /\.(cmd|bat)$/i.test(resolvedCommand);
  const quoteCmd = (value) => `"${String(value).replaceAll('"', '""')}"`;
  const executable = useCmd ? (process.env.ComSpec || "cmd.exe") : resolvedCommand;
  const executableArgs = useCmd
    ? ["/d", "/s", "/c", `call ${quoteCmd(resolvedCommand)} ${args.map(quoteCmd).join(" ")}`]
    : args;
  return spawnSync(executable, executableArgs, {
    encoding: options.encoding ?? "utf8",
    stdio: options.stdio,
    cwd: options.cwd,
    env: options.env ?? process.env,
    maxBuffer: options.maxBuffer ?? 16 * 1024 * 1024,
    shell: false,
    windowsVerbatimArguments: useCmd,
    windowsHide: true,
  });
}

export function resolveRuntimeTool(name, envName = null) {
  const state = readRuntimeState();
  const environmentPath = envName ? process.env[envName] : null;
  const statePath = state.dependencies?.[name]?.path;
  const configured = environmentPath || statePath || name;
  return findExecutable(configured) ?? configured;
}

export function resolvePython() {
  const state = readRuntimeState();
  const configured = process.env.HBG_PYTHON_BIN || state.dependencies?.python?.path;
  const configuredArgs = state.dependencies?.python?.args ?? [];
  const candidates = configured
    ? [{ command: configured, args: configuredArgs }]
    : process.platform === "win32"
      ? [{ command: "py", args: ["-3"] }, { command: "python", args: [] }, { command: "python3", args: [] }]
      : [{ command: "python3", args: [] }, { command: "python", args: [] }];

  for (const candidate of candidates) {
    const probe = runExecutable(candidate.command, [...candidate.args, "-c", "import sys; print(sys.executable)"], { encoding: "utf8" });
    if (probe.status === 0) return candidate;
  }
  throw new Error("Python 3 is required. Run scripts/doctor.mjs for installation guidance.");
}

export function resolveHyperFrames() {
  return resolveRuntimeTool("hyperframes", "HYPERFRAMES_BIN");
}
