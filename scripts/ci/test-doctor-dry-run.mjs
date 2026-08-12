import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "../..");
const hashTree = (directory, ignored = new Set()) => {
  const hash = crypto.createHash("sha256");
  const walk = (current) => {
    if (!fs.existsSync(current)) return;
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ignored.has(entry.name)) continue;
      const target = path.join(current, entry.name);
      const relative = path.relative(root, target).split(path.sep).join("/");
      hash.update(`${entry.isDirectory() ? "d" : "f"}:${relative}\0`);
      if (entry.isDirectory()) walk(target);
      else hash.update(fs.readFileSync(target));
    }
  };
  walk(directory);
  return hash.digest("hex");
};
const repositoryHash = () => hashTree(root, new Set([".git"]));
const invoke = (script, args, env = process.env) => spawnSync(process.execPath, [path.join(root, "scripts", script), ...args], { cwd: root, encoding: "utf8", env: { ...env, NO_COLOR: "1" } });

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hbg-doctor-test-"));
const fixtureHome = path.join(fixtureRoot, "home", "TestDoctorUser");
const fixtureLocalAppData = path.join(fixtureRoot, "local-app-data");
const fixtureAppData = path.join(fixtureRoot, "app-data");
const fixtureCodexHome = path.join(fixtureRoot, "codex-home");
const fixtureXdgConfig = path.join(fixtureRoot, "xdg-config");
const fixtureXdgCache = path.join(fixtureRoot, "xdg-cache");
const fixtureXdgState = path.join(fixtureRoot, "xdg-state");
const fixtureToolRoot = path.join(fixtureRoot, "tools", "TestDoctorUser");
const fakeHyperframes = path.join(fixtureToolRoot, process.platform === "win32" ? "hyperframes.cmd" : "hyperframes");
fs.mkdirSync(path.join(fixtureHome, ".hyperframes"), { recursive: true });
for (const directory of [fixtureLocalAppData, fixtureAppData, fixtureCodexHome, fixtureXdgConfig, fixtureXdgCache, fixtureXdgState, fixtureToolRoot]) {
  fs.mkdirSync(directory, { recursive: true });
}
fs.writeFileSync(path.join(fixtureHome, ".hyperframes", "sentinel.txt"), "must remain unchanged\n");
fs.writeFileSync(fakeHyperframes, process.platform === "win32" ? "@echo off\r\necho 0.6.0\r\n" : "#!/bin/sh\nprintf '0.6.0\\n'\n");
if (process.platform !== "win32") fs.chmodSync(fakeHyperframes, 0o755);
const fixtureEnvironment = {
  ...process.env,
  HOME: fixtureHome,
  USERPROFILE: fixtureHome,
  LOCALAPPDATA: fixtureLocalAppData,
  APPDATA: fixtureAppData,
  XDG_DATA_HOME: fixtureLocalAppData,
  XDG_CONFIG_HOME: fixtureXdgConfig,
  XDG_CACHE_HOME: fixtureXdgCache,
  XDG_STATE_HOME: fixtureXdgState,
  CODEX_HOME: fixtureCodexHome,
  HYPERFRAMES_BIN: fakeHyperframes,
};
for (const name of ["HBG_HOME", "HBG_PYTHON_BIN", "HYPERFRAMES_BROWSER_PATH", "FFMPEG_BIN", "FFPROBE_BIN"]) {
  delete fixtureEnvironment[name];
}

try {
  for (const [script, args] of [["doctor.mjs", ["--json"]], ["install.mjs", ["--dry-run", "--json"]]]) {
    const file = path.join(root, "scripts", script);
    if (!fs.existsSync(file)) throw new Error(`Missing ${file}`);
    const repositoryBefore = repositoryHash();
    const externalBefore = hashTree(fixtureRoot);
    const result = invoke(script, args, fixtureEnvironment);
    if (script === "doctor.mjs") assert.ok([0, 1].includes(result.status), `${script} failed: ${result.stderr || result.stdout}`);
    else assert.equal(result.status, 0, `${script} failed: ${result.stderr || result.stdout}`);
    let report;
    assert.doesNotThrow(() => { report = JSON.parse(result.stdout); }, `${script} did not emit valid JSON: ${result.stdout}`);
    if (script === "doctor.mjs") assert.equal(report.readonly, true, "doctor report must declare readonly=true");
    assert.equal(repositoryHash(), repositoryBefore, `${script} changed the repository during read-only/dry-run execution`);
    assert.equal(hashTree(fixtureRoot), externalBefore, `${script} changed HOME, USERPROFILE, LOCALAPPDATA, or CODEX_HOME`);
    assert.doesNotMatch(result.stdout, /TestDoctorUser/i, `${script} exposed the test username`);
    assert.doesNotMatch(result.stdout, new RegExp(fixtureRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), `${script} exposed an absolute test path`);
    if (script === "install.mjs") {
      const upgrade = report.plan.actions.find((item) => item.id === "require-hyperframes-upgrade");
      assert.ok(upgrade, "fixture should exercise the incompatible HyperFrames plan");
      assert.doesNotMatch(upgrade.reason, /TestDoctorUser|(?:[A-Za-z]:\\|\/)tools/i, "embedded absolute path in action reason was not redacted");
    }
  }

  const raw = invoke("doctor.mjs", ["--json", "--show-paths"], fixtureEnvironment);
  assert.ok([0, 1].includes(raw.status), `doctor --show-paths failed: ${raw.stderr || raw.stdout}`);
  const rawReport = JSON.parse(raw.stdout);
  assert.equal(rawReport.locations.installRoot, path.join(fixtureLocalAppData, "hbg-life-simulation"), "--show-paths must opt in to original paths");
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}
console.log("Doctor/install dry-run: repository and external user directories remained unchanged; paths were redacted");
