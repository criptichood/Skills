# Restores third-party skills listed in third-party.json.
# The files land in this library and stay out of git.
# Cursor reads the library through the junction at %USERPROFILE%\.cursor\skills.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$cursorSkills = Join-Path $env:USERPROFILE ".cursor\skills"
$manifest = Get-Content (Join-Path $root "third-party.json") -Raw | ConvertFrom-Json

if (-not (Test-Path $cursorSkills)) {
  cmd /c mklink /J "$cursorSkills" "$root"
  if ($LASTEXITCODE -ne 0) { throw "Could not link $cursorSkills to this library." }
}

$link = Get-Item $cursorSkills
$linkedTo = $link.Target
if ($link.LinkType -ne "Junction" -or ($linkedTo -ne $root -and $linkedTo -ne ($root + "\"))) {
  throw "$cursorSkills is not a junction to this library ($root). Refusing to install over a different skills folder."
}

Push-Location $root
try {
  foreach ($entry in $manifest.skills) {
    Write-Output "Installing $($entry.name) from $($entry.source)"
    npx --yes skills add $entry.source --skill $entry.skill -a cursor -g -y --copy
    if ($LASTEXITCODE -ne 0) { throw "Install failed for $($entry.name)" }
  }
}
finally {
  Pop-Location
}
