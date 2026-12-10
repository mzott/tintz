<#
.SYNOPSIS
    Installs the Color Picker Add-in into ChemDraw for Windows.
#>
[CmdletBinding()]
param(
    [string]$AddInsDir
)

$ErrorActionPreference = 'Stop'

function Find-ChemDrawAddInsDir {
    # 1. Check ChemDraw Registry (RevvitySignalsSoftware or PerkinElmer)
    $regPaths = @(
        'HKCU:\Software\RevvitySignalsSoftware\ChemDraw\General',
        'HKCU:\Software\PerkinElmer\ChemDraw\General'
    )
    foreach ($rp in $regPaths) {
        if (Test-Path $rp) {
            $props = Get-ItemProperty $rp -ErrorAction SilentlyContinue
            foreach ($propName in @('ChemDraw Items Default Path', 'ChemDraw Items Path1')) {
                $val = $props.$propName
                if ($val) {
                    $candidate = Join-Path ($val.TrimEnd('\')) 'Add-ins'
                    if (Test-Path $candidate) {
                        return $candidate
                    }
                }
            }
        }
    }

    # 2. Check standard ProgramData locations
    $fallbacks = @(
        'C:\ProgramData\RevvitySignalsSoftware\ChemDrawApplications\ChemDraw\ChemDraw Items\Add-ins',
        'C:\ProgramData\PerkinElmerInformatics\ChemOffice2022\ChemDraw\ChemDraw Items\Add-ins',
        'C:\ProgramData\PerkinElmerInformatics\ChemOffice2021\ChemDraw\ChemDraw Items\Add-ins',
        'C:\ProgramData\PerkinElmerInformatics\ChemOffice2020\ChemDraw\ChemDraw Items\Add-ins'
    )
    foreach ($fb in $fallbacks) {
        if (Test-Path $fb) {
            return $fb
        }
    }

    return $null
}

if (-not $AddInsDir) {
    $AddInsDir = Find-ChemDrawAddInsDir
}

if (-not $AddInsDir -or -not (Test-Path $AddInsDir)) {
    Write-Error "Could not locate ChemDraw's Add-ins folder automatically. Pass -AddInsDir '<path to ChemDraw Items\Add-ins>'."
    exit 1
}

$sourceDir = Join-Path $PSScriptRoot 'addin'
if (-not (Test-Path (Join-Path $sourceDir 'chemdraw-addin-metadata.json'))) {
    Write-Error "Add-in source folder not found at: $sourceDir"
    exit 1
}

# Build the native Windows Screen Eyedropper helper (zero external dependencies, uses built-in .NET 4.x csc.exe)
$eyedropperSrc = Join-Path $PSScriptRoot 'scripts\ScreenEyedropper.cs'
$toolsDir = Join-Path $sourceDir 'tools'
$sourceExe = Join-Path $toolsDir 'ChemDrawScreenEyedropper.exe'
if (Test-Path $eyedropperSrc) {
    $winDir = if ($env:WINDIR) { $env:WINDIR } else { 'C:\Windows' }
    $cscCandidates = @(
        (Join-Path $winDir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
        (Join-Path $winDir 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
    )
    $csc = $cscCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $csc) {
        Write-Error "Could not locate .NET Framework csc.exe to compile ScreenEyedropper.cs."
        exit 1
    }
    New-Item -ItemType Directory -Force -Path $toolsDir | Out-Null
    & $csc /nologo /target:winexe /optimize+ "/out:$sourceExe" /reference:System.Drawing.dll /reference:System.Windows.Forms.dll $eyedropperSrc
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $sourceExe)) {
        Write-Error "Failed to compile ChemDrawScreenEyedropper.exe (exit code $LASTEXITCODE)."
        exit 1
    }
}

$destDir = Join-Path $AddInsDir 'Color Picker'
if (Test-Path $destDir) {
    Remove-Item -Path $destDir -Recurse -Force
}

Copy-Item -Path $sourceDir -Destination $destDir -Recurse -Force

# Register per-user URL protocol handler chemdraw-colorpicker:// (no admin rights required)
$destExe = Join-Path $destDir 'tools\ChemDrawScreenEyedropper.exe'
if (Test-Path $destExe) {
    $protoBase = 'HKCU:\Software\Classes\chemdraw-colorpicker'
    $protoCmd = Join-Path $protoBase 'shell\open\command'
    New-Item -Path $protoBase -Force | Out-Null
    Set-ItemProperty -Path $protoBase -Name '(Default)' -Value 'URL:ChemDraw Color Picker Screen Eyedropper'
    Set-ItemProperty -Path $protoBase -Name 'URL Protocol' -Value ''
    New-Item -Path $protoCmd -Force | Out-Null
    Set-ItemProperty -Path $protoCmd -Name '(Default)' -Value "`"$destExe`" `"%1`""
}

$requiredFiles = @(
    'chemdraw-addin-metadata.json',
    'main.html',
    'styles\picker.css',
    'scripts\color-math.js',
    'scripts\cdxml-color.js',
    'scripts\app.js',
    'icons\icon24.png',
    'tools\ChemDrawScreenEyedropper.exe'
)
foreach ($rel in $requiredFiles) {
    $full = Join-Path $destDir $rel
    if (-not (Test-Path $full)) {
        Write-Error "Installation verification failed: missing $full"
        exit 1
    }
}

Write-Host "Successfully installed ChemDraw Color Picker Add-in to:" -ForegroundColor Green
Write-Host "  $destDir"
Write-Host ""
Write-Host "Restart ChemDraw (if currently open), then open:" -ForegroundColor Cyan
Write-Host "  Add-ins -> Color Picker  (or click the Color Picker icon on the Add-ins toolbar)"
