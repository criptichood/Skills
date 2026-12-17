# Sync all skills from C:\Users\CripticHood\Documents\projects\skills into ~/.gemini/config/skills
$SourceRoot = Split-Path -Parent $PSScriptRoot
$TargetRoot = Join-Path $env:USERPROFILE '.gemini\config\skills'

if (-not (Test-Path -LiteralPath $TargetRoot)) {
  New-Item -ItemType Directory -Path $TargetRoot -Force | Out-Null
}

Get-ChildItem -Path $SourceRoot -Directory |
  Where-Object { Test-Path (Join-Path $_.FullName 'SKILL.md') } |
  ForEach-Object {
    $dest = Join-Path $TargetRoot $_.Name
    if (Test-Path -LiteralPath $dest) {
      $existing = Get-Item -LiteralPath $dest -Force
      if ($existing.LinkType) {
        [System.IO.Directory]::Delete($dest, $false)
      } else {
        Remove-Item -LiteralPath $dest -Recurse -Force
      }
    }
    Copy-Item -LiteralPath $_.FullName -Destination $dest -Recurse -Force
    Write-Host "Synced $($_.Name) -> $dest"
  }
