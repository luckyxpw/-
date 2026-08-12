import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { assertScriptApproved } from "../script_approval.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const project = fs.mkdtempSync(path.join(os.tmpdir(), "hbg-approval-"));
const verbose = process.argv.includes("--verbose");
const run = (script, args = [], cwd = project) => spawnSync(process.execPath, [path.join(root, "scripts", script), ...args], { cwd, encoding: "utf8" });

try {
  const scriptBytes = Buffer.from("# Approved script\n\nExact bytes matter.\n", "utf8");
  fs.writeFileSync(path.join(project, "SCRIPT.md"), scriptBytes);

  assert.throws(() => assertScriptApproved(project), /SCRIPT_APPROVAL\.json/);
  const withoutFlag = run("record_script_approval.mjs", [project]);
  assert.equal(withoutFlag.status, 2);
  assert.equal(fs.existsSync(path.join(project, "SCRIPT_APPROVAL.json")), false);

  const approved = run("record_script_approval.mjs", [project, "--user-confirmed"]);
  assert.equal(approved.status, 0, approved.stderr);
  const record = JSON.parse(fs.readFileSync(path.join(project, "SCRIPT_APPROVAL.json"), "utf8"));
  assert.equal(record.scriptSha256, crypto.createHash("sha256").update(scriptBytes).digest("hex"));
  assert.equal(assertScriptApproved(project).status, "approved");

  fs.appendFileSync(path.join(project, "SCRIPT.md"), "x");
  assert.throws(() => assertScriptApproved(project), /changed after it was approved|byte length/);
  const staleEntryPoints = [
    ["build_storyboard_base.mjs", []], ["build_narration.mjs", []], ["build_composition.mjs", []],
    ["audit_caption_semantics.mjs", [project]], ["validate_style_system.mjs", [project]],
    ["preflight_long_render.mjs", [project, "1"]], ["render_long_video.mjs", [project, path.join(project, "renders", "out.mp4")]],
    ["render_streaming_ffmpeg.mjs", [project, path.join(project, "renders", "out.mp4")]],
  ].filter(([script]) => fs.existsSync(path.join(root, "scripts", script)));
  for (const [entry, args] of staleEntryPoints) {
    const result = run(entry, args);
    assert.notEqual(result.status, 0, `${entry} accepted a stale script approval`);
    assert.match(`${result.stderr}${result.stdout}`, /SCRIPT|script|approval|approved|changed|byte length/, `${entry} did not fail at its script gate`);
    if (verbose) console.log(`${entry}: stale approval blocked`);
  }

  const reapproved = run("record_script_approval.mjs", [project, "--user-confirmed"]);
  assert.equal(reapproved.status, 0, reapproved.stderr);
  assert.equal(assertScriptApproved(project).status, "approved");

  fs.writeFileSync(path.join(project, "SCRIPT_APPROVAL.json"), "{bad json\n");
  assert.throws(() => assertScriptApproved(project), /Invalid SCRIPT_APPROVAL/);
  fs.writeFileSync(path.join(project, "SCRIPT_APPROVAL.json"), JSON.stringify({ version: 1, status: "approved", scriptPath: "SCRIPT.md", scriptSha256: "x", scriptBytes: fs.statSync(path.join(project, "SCRIPT.md")).size }));
  assert.throws(() => assertScriptApproved(project), /invalid SHA-256/);

  console.log(`Approval gate: ${staleEntryPoints.length} downstream entry points and integrity cases passed`);
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}
