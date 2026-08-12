import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assertProjectFile, assertSafeId, resolveProjectOutput, safeJsonForScript } from "../project_config.mjs";

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "hbg-project-security-"));
const project = path.join(sandbox, "project with 空格");
const outside = path.join(sandbox, "outside.txt");
fs.mkdirSync(path.join(project, "assets", "generated", "scenes"), { recursive: true });
fs.writeFileSync(path.join(project, "assets", "generated", "scenes", "s001.png"), "fixture");
fs.writeFileSync(outside, "private");

try {
  assert.equal(path.basename(assertProjectFile(project, "assets/generated/scenes/s001.png")), "s001.png");
  assert.throws(() => assertProjectFile(project, outside), /project-relative/);
  assert.throws(() => assertProjectFile(project, "../outside.txt"), /inside the project/);
  assert.throws(() => resolveProjectOutput(project, "../overwrite.txt"), /inside the project/);
  assert.throws(() => resolveProjectOutput(project, "assets/other.txt", "scene output", "assets/generated/scenes"), /below/);
  assert.equal(path.basename(resolveProjectOutput(project, "assets/generated/scenes/s002.png", "scene output", "assets/generated/scenes")), "s002.png");
  assert.equal(assertSafeId("scene_01-a"), "scene_01-a");
  assert.throws(() => assertSafeId("../../escape"), /letters, numbers/);
  assert.throws(() => assertSafeId("scene\nscript"), /letters, numbers/);
  const embedded = safeJsonForScript({ text: "</script><script>alert(1)</script>&\u2028" });
  assert.equal(embedded.includes("</script>"), false);
  assert.match(embedded, /\\u003c/);
  assert.match(embedded, /\\u0026/);

  const symlink = path.join(project, "assets", "generated", "scenes", "escape.txt");
  try {
    fs.symlinkSync(outside, symlink, "file");
    assert.throws(() => assertProjectFile(project, "assets/generated/scenes/escape.txt"), /escapes the project/);
  } catch (error) {
    if (!new Set(["EPERM", "EACCES", "ENOTSUP"]).has(error.code)) throw error;
  }

  console.log("Project path and embedded-data security cases passed");
} finally {
  fs.rmSync(sandbox, { recursive: true, force: true });
}
