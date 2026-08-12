import fs from "node:fs";
import path from "node:path";
import { assertProjectFile, resolveProjectOutput } from "./project_config.mjs";
import { assertScriptApproved } from "./script_approval.mjs";

const [projectArg = ".", minimumArg = "12"] = process.argv.slice(2);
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

const minimumFreeGiB = Number(minimumArg);
if (!Number.isInteger(minimumFreeGiB) || minimumFreeGiB < 1 || minimumFreeGiB > 1024 * 1024) {
  throw new Error("minimum free GiB must be a positive integer");
}

const rendersDir = resolveProjectOutput(projectDir, "renders", "renders directory", "renders");
let rendersStat = null;
try {
  rendersStat = fs.lstatSync(rendersDir);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
if (rendersStat) {
  const stat = rendersStat;
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("renders must be a real project directory, not a link or file");
  const relative = path.relative(projectDir, fs.realpathSync(rendersDir));
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error("renders resolves outside the project directory");
  }
}
fs.mkdirSync(rendersDir, { recursive: true });
const disk = fs.statfsSync(projectDir, { bigint: true });
const freeBytes = disk.bavail * disk.bsize;
const requiredBytes = BigInt(minimumFreeGiB) * 1024n * 1024n * 1024n;
const freeGiB = Number(freeBytes / (1024n * 1024n * 1024n));

const workDirectories = fs.readdirSync(rendersDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && (/^work-[A-Za-z0-9_-]+$/u.test(entry.name) || /^ffmpeg-work-[A-Za-z0-9_-]+$/u.test(entry.name)))
  .map((entry) => path.join(rendersDir, entry.name));

console.log(`project=${projectDir}`);
console.log(`free_gib=${freeGiB}`);
console.log(`required_gib=${minimumFreeGiB}`);
if (workDirectories.length > 0) {
  console.log("existing_render_work_dirs:");
  for (const directory of workDirectories) console.log(directory);
  console.error("verify each render job is inactive before removing any exact work directory");
}
if (freeBytes < requiredBytes) throw new Error("insufficient free space for long render");
console.log("preflight=pass");
