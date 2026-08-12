import path from "node:path";
import { recordScriptApproval } from "./script_approval.mjs";

const args = process.argv.slice(2);
if (!args.includes("--user-confirmed")) {
  console.error("usage: node record_script_approval.mjs [PROJECT_DIR] --user-confirmed");
  console.error("Run this only after the user explicitly approves the complete final SCRIPT.md.");
  process.exit(2);
}

const projectArg = args.find((arg) => !arg.startsWith("--")) ?? ".";
const root = path.resolve(projectArg);
console.log(JSON.stringify(recordScriptApproval(root), null, 2));
