param([ValidateSet('Install','Check','Uninstall')][string]$Action = 'Install')
$ErrorActionPreference = 'Stop'
$component = Split-Path $PSScriptRoot -Parent
$testRoot = Join-Path $component '.verify\installer-smoke'
$installPath = Join-Path $testRoot 'Установка с пробелами\Cerera'
$desktopLink = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Cerera.lnk'
$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Cerera'
$backup = Join-Path $testRoot 'desktop-original.lnk'
$statePath = Join-Path $testRoot 'state.json'
$registry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'

function Get-CereraInstallations {
  # A clean Windows profile may have no per-user uninstall registrations yet.
  if (-not (Test-Path -LiteralPath $registry)) { return }
  Get-ChildItem -LiteralPath $registry | Get-ItemProperty | Where-Object DisplayName -eq 'Cerera'
}

function Assert-TestPath {
  if (-not $installPath.StartsWith($testRoot + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected installation path' }
}
Assert-TestPath
if ($Action -eq 'Install') {
  if (Test-Path -LiteralPath $testRoot) { throw 'An earlier installer test needs cleanup first.' }
  if (Test-Path -LiteralPath $startMenu) { throw 'An existing Cerera Start Menu folder must not be overwritten by this test.' }
  $existing = @(Get-CereraInstallations)
  if ($existing.Count) { throw 'An existing installed Cerera must not be replaced by this test.' }
  New-Item -ItemType Directory -Path $testRoot -Force | Out-Null
  $hadDesktopLink = Test-Path -LiteralPath $desktopLink
  if ($hadDesktopLink) { Copy-Item -LiteralPath $desktopLink -Destination $backup }
  @{ hadDesktopLink = $hadDesktopLink; installPath = $installPath } | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding utf8
  $manifest = Get-Content -LiteralPath (Join-Path $component 'package.json') -Raw | ConvertFrom-Json
  $installer = Join-Path $component ('release\Cerera-Setup-' + $manifest.version + '-x64.exe')
  # /D is the final unquoted NSIS argument; spaces in this path are intentional.
  $process = Start-Process -FilePath $installer -ArgumentList ('/S --currentuser /D=' + $installPath) -WindowStyle Hidden -PassThru -Wait
  if ($process.ExitCode -ne 0) { throw ('Installer failed: ' + $process.ExitCode) }
}
if ($Action -ne 'Uninstall') {
  if (-not (Test-Path -LiteralPath $statePath)) { throw 'No installer test state found.' }
  foreach ($relative in @('Cerera.exe','resources\app.asar','ReportEditor\Polya.exe','ReportEditor\resources\app.asar','Uninstall Cerera.exe')) {
    if (-not (Test-Path -LiteralPath (Join-Path $installPath $relative))) { throw ('Missing installed file: ' + $relative) }
  }
  $shell = New-Object -ComObject WScript.Shell
  $main = Join-Path $installPath 'Cerera.exe'
  $editor = Join-Path $installPath 'ReportEditor\Polya.exe'
  if ($shell.CreateShortcut($desktopLink).TargetPath -cne $main) { throw 'Desktop shortcut must launch only Cerera.exe.' }
  if ($shell.CreateShortcut((Join-Path $startMenu 'Cerera.lnk')).TargetPath -cne $main) { throw 'Invalid main Start Menu shortcut.' }
  if ($shell.CreateShortcut((Join-Path $startMenu 'Редактор отчётов.lnk')).TargetPath -cne $editor) { throw 'Invalid report editor shortcut.' }
  $installed = @(Get-CereraInstallations)
  $expectedUninstaller = '"' + (Join-Path $installPath 'Uninstall Cerera.exe') + '"'
  if ($installed.Count -ne 1 -or -not $installed[0].UninstallString.StartsWith($expectedUninstaller) -or $installed[0].DisplayIcon -cne ($main + ',0')) { throw 'Missing or incorrect Windows installation registration.' }
  Write-Output 'Installer passed: custom Unicode path, both components, desktop and Start Menu shortcuts, uninstall registration.'
  Write-Output ('Installed test application: ' + $installPath)
} else {
  if (-not (Test-Path -LiteralPath $statePath)) { throw 'No installer test state found.' }
  if ((Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json).installPath -cne $installPath) { throw 'Invalid installer test state.' }
  try {
    $uninstaller = Join-Path $installPath 'Uninstall Cerera.exe'
    if (-not (Test-Path -LiteralPath $uninstaller)) { throw 'Test uninstaller is missing.' }
    $process = Start-Process -FilePath $uninstaller -ArgumentList ('/S _?=' + $installPath) -WindowStyle Hidden -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw ('Uninstaller failed: ' + $process.ExitCode) }
    if (Test-Path -LiteralPath (Join-Path $installPath 'Cerera.exe')) { throw 'The installed executable remains.' }
    if (Test-Path -LiteralPath (Join-Path $startMenu 'Редактор отчётов.lnk')) { throw 'The editor shortcut remains.' }
    $remaining = @(Get-CereraInstallations)
    if ($remaining.Count) { throw 'The test uninstall registration remains.' }
    Write-Output 'Uninstaller passed: installed components, shortcuts and program registration removed.'
  } finally {
    if (Test-Path -LiteralPath $backup) { Copy-Item -LiteralPath $backup -Destination $desktopLink -Force }
  }
}
