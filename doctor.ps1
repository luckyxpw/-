[CmdletBinding()]
param(
    [switch]$Help,
    [switch]$Json,
    [switch]$ShowPaths,
    [ValidateSet('codex', 'claude')][string]$Agent = 'codex',
    [string]$InstallRoot,
    [string]$Target
)
$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'scripts\doctor.mjs'
$arguments = @($scriptPath, '--agent', $Agent)
if ($Help) { $arguments += '--help' }
if ($Json) { $arguments += '--json' }
if ($ShowPaths) { $arguments += '--show-paths' }
if ($InstallRoot) { $arguments += @('--install-root', $InstallRoot) }
if ($Target) { $arguments += @('--target', $Target) }
& node @arguments
exit $LASTEXITCODE
