param([ValidateSet('Install','Check','Uninstall')][string]$Action = 'Install')
$ErrorActionPreference = 'Stop'
$component = Split-Path $PSScriptRoot -Parent
$testRoot = Join-Path $component '.verify\installer-smoke'
$installPath = Join-Path $testRoot 'Установка с пробелами 路径\Cerera'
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

function Test-SameWindowsPath([string]$Actual, [string]$Expected) {
  if ([string]::IsNullOrWhiteSpace($Actual) -or [string]::IsNullOrWhiteSpace($Expected)) { return $false }
  # Shell links use filesystem casing, which can differ from the runner's workspace path.
  return [StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetFullPath($Actual), [IO.Path]::GetFullPath($Expected))
}

function Assert-ShortcutTarget([string]$ShortcutPath, [string]$Expected) {
  if (-not (Test-Path -LiteralPath $ShortcutPath -PathType Leaf)) { throw "Missing shortcut: $ShortcutPath" }
  # WScript.Shell.TargetPath loses characters outside the system ANSI code page.
  # Shell.Application reads the Unicode target stored in the same .lnk file.
  $folder = $shell.NameSpace([IO.Path]::GetDirectoryName($ShortcutPath))
  if ($null -eq $folder) { throw "Cannot read shortcut folder: $ShortcutPath" }
  $item = $folder.ParseName([IO.Path]::GetFileName($ShortcutPath))
  if ($null -eq $item) { throw "Cannot read shortcut: $ShortcutPath" }
  $shortcut = $item.GetLink
  if ($null -eq $shortcut) { throw "Invalid shell link: $ShortcutPath" }
  if (-not (Test-SameWindowsPath $shortcut.Path $Expected) -or -not [string]::IsNullOrWhiteSpace($shortcut.Arguments)) {
    throw "Invalid shortcut '$ShortcutPath': expected '$Expected' with no arguments; actual '$($shortcut.Path)' with arguments '$($shortcut.Arguments)'."
  }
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
  $shell = New-Object -ComObject Shell.Application
  $main = Join-Path $installPath 'Cerera.exe'
  $editor = Join-Path $installPath 'ReportEditor\Polya.exe'
  Assert-ShortcutTarget $desktopLink $main
  Assert-ShortcutTarget (Join-Path $startMenu 'Cerera.lnk') $main
  Assert-ShortcutTarget (Join-Path $startMenu 'Редактор отчётов.lnk') $editor
  $installed = @(Get-CereraInstallations)
  $expectedUninstaller = '"' + (Join-Path $installPath 'Uninstall Cerera.exe') + '"'
  if ($installed.Count -ne 1 -or -not $installed[0].UninstallString.StartsWith($expectedUninstaller, [StringComparison]::OrdinalIgnoreCase) -or -not [StringComparer]::OrdinalIgnoreCase.Equals($installed[0].DisplayIcon, $main + ',0')) { throw 'Missing or incorrect Windows installation registration.' }
  Write-Output 'Installer passed: custom Unicode path, both components, desktop and Start Menu shortcuts, uninstall registration.'
  Write-Output ('Installed test application: ' + $installPath)
} else {
  if (-not (Test-Path -LiteralPath $statePath)) { throw 'No installer test state found.' }
  if (-not (Test-SameWindowsPath (Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json).installPath $installPath)) { throw 'Invalid installer test state.' }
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
