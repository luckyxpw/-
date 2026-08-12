[CmdletBinding()]
param(
    [switch]$Help,
    [switch]$DryRun,
    [switch]$Yes,
    [switch]$Json,
    [switch]$ShowPaths,
    [ValidateSet('codex', 'claude')][string]$Agent = 'codex',
    [string]$InstallRoot,
    [string]$Target,
    [ValidateSet('docker', 'whisper', 'kokoro', 'musicgen')][string[]]$WithOptional
)
$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'scripts\install.mjs'
$arguments = @($scriptPath, '--agent', $Agent)
if ($Help) { $arguments += '--help' }
if ($DryRun) { $arguments += '--dry-run' }
if ($Yes) { $arguments += '--yes' }
if ($Json) { $arguments += '--json' }
if ($ShowPaths) { $arguments += '--show-paths' }
if ($InstallRoot) { $arguments += @('--install-root', $InstallRoot) }
if ($Target) { $arguments += @('--target', $Target) }
foreach ($name in $WithOptional) { $arguments += @('--with-optional', $name) }
& node @arguments
exit $LASTEXITCODE
