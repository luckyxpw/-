import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const SCRIPT_APPROVAL_FILE = "SCRIPT_APPROVAL.json";

export function getScriptApprovalState(root = process.cwd()) {
  const scriptPath = path.join(root, "SCRIPT.md");
  if (!fs.existsSync(scriptPath)) {
    throw new Error(`Missing SCRIPT.md: ${scriptPath}`);
  }

  const scriptBytes = fs.readFileSync(scriptPath);
  return {
    scriptPath,
    scriptSha256: crypto.createHash("sha256").update(scriptBytes).digest("hex"),
    scriptBytes: scriptBytes.length,
  };
}

export function assertScriptApproved(root = process.cwd()) {
  const state = getScriptApprovalState(root);
  const approvalPath = path.join(root, SCRIPT_APPROVAL_FILE);
  if (!fs.existsSync(approvalPath)) {
    throw new Error(
      "Missing SCRIPT_APPROVAL.json. Show the complete final SCRIPT.md to the user, wait for explicit script approval, then run record_script_approval.mjs with --user-confirmed.",
    );
  }

  let approval;
  try {
    approval = JSON.parse(fs.readFileSync(approvalPath, "utf8"));
  } catch (error) {
    throw new Error(`Invalid SCRIPT_APPROVAL.json: ${error.message}`);
  }
  if (approval.version !== 1 || approval.scriptPath !== "SCRIPT.md") {
    throw new Error("SCRIPT_APPROVAL.json has an unsupported or incomplete format");
  }
  if (approval.status !== "approved") {
    throw new Error("SCRIPT_APPROVAL.json does not record an approved script");
  }
  if (!/^[a-f0-9]{64}$/.test(approval.scriptSha256 ?? "")) {
    throw new Error("SCRIPT_APPROVAL.json contains an invalid SHA-256 value");
  }
  if (approval.scriptBytes !== state.scriptBytes) {
    throw new Error("SCRIPT_APPROVAL.json does not match the current SCRIPT.md byte length");
  }
  if (approval.scriptSha256 !== state.scriptSha256) {
    throw new Error(
      "SCRIPT.md changed after it was approved. Show the revised complete script to the user and record a new explicit approval before continuing.",
    );
  }

  return { ...approval, approvalPath };
}

export function recordScriptApproval(root = process.cwd()) {
  const state = getScriptApprovalState(root);
  const approvalPath = path.join(root, SCRIPT_APPROVAL_FILE);
  const approval = {
    version: 1,
    status: "approved",
    approvedBy: "user-explicit-confirmation",
    approvedAt: new Date().toISOString(),
    scriptPath: "SCRIPT.md",
    scriptSha256: state.scriptSha256,
    scriptBytes: state.scriptBytes,
  };
  const temporaryPath = `${approvalPath}.tmp-${process.pid}`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(approval, null, 2)}\n`, { flag: "wx" });
  fs.renameSync(temporaryPath, approvalPath);
  return { ...approval, approvalPath };
}
