<#
.SYNOPSIS
    Removes the Color Picker Add-in from ChemDraw for Windows.
#>
[CmdletBinding()]
param(
    [string]$AddInsDir
)

$ErrorActionPreference = 'Stop'

if (-not $AddInsDir) {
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
                    if (Test-Path (Join-Path $candidate 'Color Picker')) {
                        $AddInsDir = $candidate
                        break
                    }
                }
            }
        }
        if ($AddInsDir) { break }
    }
}

if (-not $AddInsDir) {
    $candidates = @(
        'C:\ProgramData\RevvitySignalsSoftware\ChemDrawApplications\ChemDraw\ChemDraw Items\Add-ins',
        'C:\ProgramData\PerkinElmerInformatics\ChemOffice2022\ChemDraw\ChemDraw Items\Add-ins',
        'C:\ProgramData\PerkinElmerInformatics\ChemOffice2021\ChemDraw\ChemDraw Items\Add-ins',
        'C:\ProgramData\PerkinElmerInformatics\ChemOffice2020\ChemDraw\ChemDraw Items\Add-ins'
    )
    foreach ($c in $candidates) {
        if (Test-Path (Join-Path $c 'Color Picker')) {
            $AddInsDir = $c
            break
        }
    }
}

if (-not $AddInsDir) {
    Write-Host "Color Picker Add-in folder is not currently installed."
} else {
    $target = Join-Path $AddInsDir 'Color Picker'
    if (Test-Path $target) {
        Remove-Item -Path $target -Recurse -Force
        Write-Host "Removed Color Picker Add-in from: $target" -ForegroundColor Green
    } else {
        Write-Host "Color Picker Add-in not found at: $target"
    }
}

$protoBase = 'HKCU:\Software\Classes\chemdraw-colorpicker'
if (Test-Path $protoBase) {
    Remove-Item -Path $protoBase -Recurse -Force
    Write-Host "Removed chemdraw-colorpicker:// URL protocol registration." -ForegroundColor Green
}
