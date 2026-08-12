import path from "node:path";
import { assertScriptApproved } from "./script_approval.mjs";

const projectArg = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? ".";
const result = assertScriptApproved(path.resolve(projectArg));
console.log(JSON.stringify({
  status: result.status,
  scriptPath: result.scriptPath,
  scriptSha256: result.scriptSha256,
  scriptBytes: result.scriptBytes,
}, null, 2));
