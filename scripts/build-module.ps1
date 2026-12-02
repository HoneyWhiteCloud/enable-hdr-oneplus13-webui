#Requires -Version 5.1
<#
.SYNOPSIS
    Builds a clean, flashable Magisk / KernelSU / APatch module ZIP with Unix LF line endings.
#>
param(
    [switch]$SkipTests
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot

if (-not $SkipTests) {
    Write-Host "[1/3] Running test suite..." -ForegroundColor Cyan
    & node "$Root\tests\test-webui-icon.mjs"
    if ($LASTEXITCODE -ne 0) { throw "test-webui-icon.mjs failed" }

    $gitBash = "C:\Program Files\Git\bin\bash.exe"
    if (Test-Path $gitBash) {
        & $gitBash "$Root\tests\test-webui-static.sh"
        if ($LASTEXITCODE -ne 0) { throw "test-webui-static.sh failed" }
        & $gitBash "$Root\tests\test-hdrctl.sh"
        if ($LASTEXITCODE -ne 0) { throw "test-hdrctl.sh failed" }
        & $gitBash "$Root\tests\test-action.sh"
        if ($LASTEXITCODE -ne 0) { throw "test-action.sh failed" }
    }
}

$propContent = Get-Content "$Root\module.prop" -Raw
$moduleId = if ($propContent -match '(?m)^id=(.+)$') { $Matches[1].Trim() } else { 'enable-hdr-oneplus13-webui' }
$version  = if ($propContent -match '(?m)^version=(.+)$') { $Matches[1].Trim() } else { 'dev' }

$DistDir = Join-Path $Root "dist"
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null
$ZipPath = Join-Path $DistDir "$moduleId-$version.zip"
if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }

Write-Host "[2/3] Packaging $moduleId-$version.zip..." -ForegroundColor Cyan

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$IncludeItems = @(
    'META-INF',
    'bin',
    'webroot',
    'action.sh',
    'customize.sh',
    'hdrctl.sh',
    'module.prop',
    'post-fs-data.sh',
    'post-mount.sh',
    'service.sh',
    'skip_mount',
    'uninstall.sh',
    'License',
    'README.md',
    'README_zh.md'
)

$TextExtensions = @('.sh', '.prop', '.md', '.js', '.mjs', '.css', '.html', '.json', '.xml', '')

$fs = [System.IO.File]::Open($ZipPath, [System.IO.FileMode]::Create)
$archive = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create)

try {
    foreach ($item in $IncludeItems) {
        $fullPath = Join-Path $Root $item
        if (-not (Test-Path $fullPath)) { continue }

        $files = if ((Get-Item $fullPath).PSIsContainer) {
            Get-ChildItem -Path $fullPath -Recurse -File
        } else {
            @(Get-Item $fullPath)
        }

        foreach ($file in $files) {
            $relPath = $file.FullName.Substring($Root.Length + 1).Replace('\', '/')
            $entry = $archive.CreateEntry($relPath, [System.IO.Compression.CompressionLevel]::Optimal)
            $entryStream = $entry.Open()
            try {
                $isBinary = $relPath.StartsWith('bin/')
                $ext = $file.Extension.ToLowerInvariant()
                if (-not $isBinary -and ($TextExtensions -contains $ext)) {
                    $bytes = [System.IO.File]::ReadAllBytes($file.FullName)
                    $text = [System.Text.Encoding]::UTF8.GetString($bytes).Replace("`r`n", "`n")
                    $outBytes = (New-Object System.Text.UTF8Encoding($false)).GetBytes($text)
                    $entryStream.Write($outBytes, 0, $outBytes.Length)
                } else {
                    $bytes = [System.IO.File]::ReadAllBytes($file.FullName)
                    $entryStream.Write($bytes, 0, $bytes.Length)
                }
            } finally {
                $entryStream.Dispose()
            }
        }
    }
} finally {
    $archive.Dispose()
    $fs.Dispose()
}

$sizeKB = [Math]::Round((Get-Item $ZipPath).Length / 1KB, 1)
Write-Host "[3/3] Done: $ZipPath ($sizeKB KB)" -ForegroundColor Green
