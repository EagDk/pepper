<#
.SYNOPSIS
  Links addon/WowForeverSync into the game's AddOns folder, so /reload picks up edits.

.EXAMPLE
  ./scripts/link-addon.ps1
  ./scripts/link-addon.ps1 -WowDir "E:\World of Warcraft\_forever_"
#>
param(
  [string]$WowDir = $(if ($env:WFS_WOW_DIR) { $env:WFS_WOW_DIR } else { 'E:\World of Warcraft\_forever_' })
)

$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot '..\addon\WowForeverSync' | Resolve-Path
$addons = Join-Path $WowDir 'Interface\AddOns'
$target = Join-Path $addons 'WowForeverSync'

if (-not (Test-Path $addons)) { throw "No Interface\AddOns folder under $WowDir. Pass -WowDir." }

if (Test-Path $target) {
  $item = Get-Item $target -Force
  if ($item.LinkType -eq 'Junction' -and $item.Target -contains $source.Path) {
    Write-Output "Already linked: $target -> $source"
    return
  }
  throw "$target already exists and is not a link to this repo. Move it away first."
}

# A junction needs no admin rights, unlike a symbolic link.
New-Item -ItemType Junction -Path $target -Target $source | Out-Null
Write-Output "Linked $target -> $source. /reload in game, or restart it if the addon is new."
