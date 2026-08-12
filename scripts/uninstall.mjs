#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { installerId, parseCommonArgs, resolveLocations, skillName } from "./doctor.mjs";

function parseArgs(argv) {
  const commonArgs = [];
  const options = { yes: false, dryRun: false, json: false, purgeRuntime: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--yes") options.yes = true;
    else if (argument === "--dry-run") options.dryRun = true;
    else if (argument === "--json") options.json = true;
    else if (argument === "--purge-runtime") options.purgeRuntime = true;
    else if (["--agent", "--install-root", "--target"].includes(argument)) commonArgs.push(argument, argv[++index]);
    else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new Error(`Unknown option: ${argument}`);
  }
  return { ...parseCommonArgs([...commonArgs, ...(options.json ? ["--json"] : [])]), ...options };
}

function readManifest(file) {
  if (!fs.existsSync(file)) throw new Error(`Install manifest not found: ${file}`);
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  if (manifest.managedBy !== installerId || manifest.skillName !== skillName) {
    throw new Error("Refusing to uninstall: manifest is not owned by this installer");
  }
  return manifest;
}

function isWithin(child, parent) {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function safeSkillTarget(manifest, locations) {
  const expected = path.join(locations.skillsRoot, skillName);
  if (path.resolve(manifest.skillTarget) !== path.resolve(expected)) {
    throw new Error(`Manifest skill target does not match the requested agent/target: ${manifest.skillTarget}`);
  }
  if (path.basename(manifest.skillTarget) !== skillName || !isWithin(manifest.skillTarget, locations.skillsRoot)) {
    throw new Error(`Unsafe skill target in manifest: ${manifest.skillTarget}`);
  }
}

function buildPlan(options, locations, manifest) {
  safeSkillTarget(manifest, locations);
  const actions = [];
  if (fs.existsSync(manifest.skillTarget)) actions.push({ id: "remove-skill", path: manifest.skillTarget });
  if (manifest.backupPath && fs.existsSync(manifest.backupPath)) actions.push({ id: "restore-backup", from: manifest.backupPath, to: manifest.skillTarget });
  if (options.purgeRuntime) {
    for (const managedPath of manifest.managedRuntimePaths || []) {
      if (!isWithin(managedPath, locations.installRoot) || path.resolve(managedPath) === path.resolve(locations.installRoot)) {
        throw new Error(`Unsafe managed runtime path in manifest: ${managedPath}`);
      }
      actions.push({ id: "purge-managed-runtime", path: managedPath });
    }
  }
  actions.push({ id: "remove-manifest", path: locations.manifestPath });
  return {
    schemaVersion: 1,
    mode: options.dryRun ? "dry-run" : options.yes ? "apply" : "plan",
    willWrite: options.yes && !options.dryRun,
    requiresConfirmation: !options.yes,
    actions,
    preserved: {
      reusedDependencies: Object.keys(manifest.reusedDependencies || {}),
      managedRuntime: options.purgeRuntime ? [] : Object.keys(manifest.installedDependencies || {}),
    },
  };
}

function execute(options, locations, manifest, plan) {
  for (const step of plan.actions) {
    if (step.id === "remove-skill") fs.rmSync(step.path, { recursive: true, force: true });
    else if (step.id === "restore-backup") fs.renameSync(step.from, step.to);
    else if (step.id === "remove-manifest") fs.rmSync(step.path, { force: true });
    else if (step.id === "purge-managed-runtime") fs.rmSync(step.path, { recursive: true, force: true });
  }
  if (options.purgeRuntime && fs.existsSync(locations.installRoot) && fs.readdirSync(locations.installRoot).length === 0) fs.rmdirSync(locations.installRoot);
  return { removed: plan.actions.map((step) => step.path || step.from) };
}

function usage() {
  console.log("Usage: node scripts/uninstall.mjs [--dry-run] [--yes] [--json] [--purge-runtime] [--agent codex|claude] [--install-root PATH] [--target SKILLS_DIR]");
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      usage();
    } else {
      const locations = resolveLocations(options);
      const manifest = readManifest(locations.manifestPath);
      const plan = buildPlan(options, locations, manifest);
      const result = options.yes && !options.dryRun ? execute(options, locations, manifest, plan) : null;
      const payload = { locations, plan, result };
      if (options.json) process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
      else {
        console.log("Uninstall plan:");
        for (const step of plan.actions) console.log(`  ${step.id}: ${step.path || `${step.from} -> ${step.to}`}`);
        console.log(result ? "uninstall=complete" : "No files were changed. Re-run with --yes to apply the plan.");
      }
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
