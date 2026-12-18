param(
  [string]$DxfPath = "E:\codex\3d\金科学生宿舍-t3.dxf",
  [string]$BlenderExe = "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "=== [1/2] Extracting complete CAD data from $DxfPath ===" -ForegroundColor Cyan
python "$PSScriptRoot\01_extract_dxf.py" "$DxfPath" --out "$Root\public\data"

Write-Host "=== [2/2] Building Blender 5.2 3D building & systems model ===" -ForegroundColor Cyan
& $BlenderExe --background --factory-startup --python-exit-code 1 --python "$PSScriptRoot\02_build_blender.py"

Write-Host "=== Pipeline completed successfully! ===" -ForegroundColor Green
