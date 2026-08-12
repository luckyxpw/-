[CmdletBinding()]
param(
    [switch]$Help,
    [switch]$DryRun,
    [switch]$Yes,
    [switch]$Json,
    [switch]$PurgeRuntime,
    [ValidateSet('codex', 'claude')][string]$Agent = 'codex',
    [string]$InstallRoot,
    [string]$Target
)
$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'scripts\uninstall.mjs'
$arguments = @($scriptPath, '--agent', $Agent)
if ($Help) { $arguments += '--help' }
if ($DryRun) { $arguments += '--dry-run' }
if ($Yes) { $arguments += '--yes' }
if ($Json) { $arguments += '--json' }
if ($PurgeRuntime) { $arguments += '--purge-runtime' }
if ($InstallRoot) { $arguments += @('--install-root', $InstallRoot) }
if ($Target) { $arguments += @('--target', $Target) }
& node @arguments
exit $LASTEXITCODE
