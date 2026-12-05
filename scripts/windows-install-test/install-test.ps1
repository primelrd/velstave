# Separately named test installer only. Existing projects and profiles are retained.
param(
  [Parameter(Mandatory = $true)][string]$Installer,
  [Parameter(Mandatory = $true)][string]$Base,
  [string]$TestName = 'Velstave Extension Install Test',
  [string]$ProgId = 'Velstave.ExtensionTest.Project',
  [string]$ProjectsFolder = 'My Projects - Cafe 東京',
  [string]$UnicodeProject = 'Cafe - Nandu 東京.velstave'
)
$ErrorActionPreference = 'Stop'
$Base = [IO.Path]::GetFullPath($Base).TrimEnd('\')
$dir = Join-Path $Base 'app'
$projects = Join-Path $Base $ProjectsFolder
$classes = 'Registry::HKEY_CURRENT_USER\Software\Classes'
$explorer = 'Registry::HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts'
$extension = '.velstave'
$out = [ordered]@{ passed = $false; assertions = [ordered]@{} }; $installed = $false
function Check($name, $value) {
  $out.assertions[$name] = [bool]$value
  if (-not $value) { throw "Installer check failed: $name" }
}
function InsideBase($target) {
  $full = [IO.Path]::GetFullPath($target)
  if (-not $full.StartsWith($Base + '\', [StringComparison]::OrdinalIgnoreCase)) { throw "Outside test folder: $full" }
  return $full
}
function Snapshot($key) {
  $result = [ordered]@{}
  if (Test-Path -LiteralPath $key) {
    $root = Get-Item -LiteralPath $key
    foreach ($node in (@($root) + @(Get-ChildItem -LiteralPath $key -Recurse))) {
      $values = [ordered]@{}
      foreach ($valueName in $node.GetValueNames()) {
        $values[$valueName] = [ordered]@{ kind = [string]$node.GetValueKind($valueName); value = $node.GetValue($valueName, $null, 'DoNotExpandEnvironmentNames') }
      }
      $result[$node.Name.Substring($root.Name.Length)] = $values
    }
  }
  return $result
}
function ReadDefault($key) { if (Test-Path -LiteralPath $key) { return (Get-Item -LiteralPath $key).GetValue('') }; return $null }
function Recents {
  $file = Join-Path (Join-Path $env:APPDATA $TestName) 'recent-projects.json'
  if (Test-Path -LiteralPath $file) { return @(Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json) }; return @()
}
function StopApp {
  Get-CimInstance Win32_Process | Where-Object {
    $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dir + '\', [StringComparison]::OrdinalIgnoreCase) -and $_.Name -eq "$TestName.exe"
  } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 700
}
function Install([switch]$ChooseFolder) {
  $installArgs = @('/S'); if ($ChooseFolder) { $installArgs += "/D=$dir" }
  $process = Start-Process -FilePath $Installer -ArgumentList $installArgs -WindowStyle Hidden -Wait -PassThru
  if ($process.ExitCode -ne 0) { throw "Installer exited $($process.ExitCode)" }; Start-Sleep -Seconds 2
}
function Uninstall {
  $uninstaller = Get-ChildItem -LiteralPath $dir -Filter 'Uninstall*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($uninstaller) {
    [void](InsideBase $uninstaller.FullName)
    $process = Start-Process -FilePath $uninstaller.FullName -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "Uninstaller exited $($process.ExitCode)" }; Start-Sleep -Seconds 3
  }
}
function OpenProject($file, $expectedName) {
  Start-Process -FilePath (InsideBase $file) -WindowStyle Hidden
  for ($attempt = 0; $attempt -lt 100; $attempt++) {
    Start-Sleep -Milliseconds 200
    $recent = @(Recents)
    if ($recent.Count -gt 0 -and $recent[0].name -eq $expectedName) { return }
  }
  throw "ShellExecute did not remember $expectedName"
}
function Entries {
  return @(foreach ($hive in @('HKEY_CURRENT_USER', 'HKEY_LOCAL_MACHINE')) {
    Get-ChildItem "Registry::$hive\Software\Microsoft\Windows\CurrentVersion\Uninstall" |
      ForEach-Object { Get-ItemProperty -LiteralPath $_.PSPath } | Where-Object { $_.DisplayName -eq $TestName }
  })
}
function RemoveEmptyKey($key) {
  if (Test-Path -LiteralPath $key) { $node = Get-Item -LiteralPath $key
    if ($node.GetValueNames().Count -eq 0 -and $node.GetSubKeyNames().Count -eq 0) { Remove-Item -LiteralPath $key }
  }
}
function RestoreExplorer {
  $key = "$explorer\$extension"; $list = "$key\OpenWithList"
  if (Test-Path -LiteralPath $list) {
    $node = Get-Item -LiteralPath $list
    foreach ($valueName in $node.GetValueNames()) {
      if ($node.GetValue($valueName) -eq "$TestName.exe") { Remove-ItemProperty -LiteralPath $list -Name $valueName }
    }
    $beforeList = $cacheBefore['\OpenWithList']
    if ($beforeList -and $beforeList.Contains('MRUList')) { Set-ItemProperty -LiteralPath $list -Name 'MRUList' -Value $beforeList['MRUList'].value }
    else { Remove-ItemProperty -LiteralPath $list -Name 'MRUList' -ErrorAction SilentlyContinue }
  }
  Remove-ItemProperty -LiteralPath "$key\OpenWithProgids" -Name $ProgId -ErrorAction SilentlyContinue
  foreach ($child in @('OpenWithProgids', 'OpenWithList')) { if (-not $cacheBefore.Contains("\$child")) { RemoveEmptyKey "$key\$child" } }
  if ($cacheBefore.Count -eq 0) { RemoveEmptyKey $key }
}
if ($Base -eq [IO.Path]::GetPathRoot($Base) -or $Base -eq $env:USERPROFILE) { throw 'Use a new dedicated test folder.' }
[void](InsideBase $dir)
if ($TestName -notmatch '^[A-Za-z0-9 -]+Install Test$') { throw 'Test names must end with Install Test.' }
if ($ProgId -notmatch '^Velstave\.ExtensionTest\.[A-Za-z0-9]+$') { throw 'Use a dedicated extension-test ProgID.' }
if (-not (Test-Path -LiteralPath $Installer -PathType Leaf)) { throw "Missing installer: $Installer" }
if ((Get-Item -LiteralPath $Installer).VersionInfo.ProductName -ne $TestName) { throw 'Installer product metadata does not match the isolated test name.' }
if (Test-Path -LiteralPath $dir) { throw 'Use a new Base; its app folder must not exist.' }
if (Test-Path -LiteralPath (Join-Path $env:APPDATA $TestName)) { throw 'Existing test profile. Choose a fresh name.' }
if (@(Entries).Count -gt 0) { throw 'A named test installation already exists.' }
foreach ($hive in @('HKEY_CURRENT_USER', 'HKEY_LOCAL_MACHINE')) {
  if (Test-Path -LiteralPath "Registry::$hive\Software\Classes\$extension") { throw "$extension already has an owner; use a clean Windows profile." }
  if (Test-Path -LiteralPath "Registry::$hive\Software\Classes\$ProgId") { throw 'A test ProgID already exists.' }
}
if (Test-Path -LiteralPath "$explorer\$extension\UserChoice") { throw "$extension has a UserChoice; use a clean Windows profile." }
$song = InsideBase (Join-Path $projects 'Song One.velstave')
$unicode = InsideBase (Join-Path $projects $UnicodeProject); $broken = InsideBase (Join-Path $projects 'Broken.velstave')
$hashes = @{}; foreach ($file in @($song, $unicode, $broken)) {
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing fixture: $file" }; $hashes[$file] = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
}
$cacheBefore = Snapshot "$explorer\$extension"
foreach ($values in $cacheBefore.Values) { foreach ($valueName in $values.Keys) {
  if ($valueName -eq $ProgId -or $values[$valueName].value -eq "$TestName.exe") { throw 'A test identity already exists in the Explorer cache; choose a fresh identity.' }
} }
$out.before = @{ extensionUnowned = $true; explorer = $cacheBefore }
$out.before | Export-Clixml -LiteralPath (Join-Path $Base 'before.clixml')
try {
  $installed = $true; Install -ChooseFolder
  Check 'installedInTestFolder' (Test-Path -LiteralPath (Join-Path $dir "$TestName.exe"))
  Check 'oneTestAppsEntry' (@(Entries).Count -eq 1)
  Check 'defaultRegistration' ((ReadDefault "$classes\$extension") -eq $ProgId)
  Check 'OpenWithProgids' ((Get-Item -LiteralPath "$classes\$extension\OpenWithProgids").GetValueNames() -contains $ProgId)
  $command = ReadDefault "$classes\$ProgId\shell\open\command"
  Check 'quotedOpenCommand' ($command.Contains((Join-Path $dir "$TestName.exe")) -and $command.Contains('"%1"'))
  Check 'projectIconPresent' ((ReadDefault "$classes\$ProgId\DefaultIcon") -like "$dir*")
  OpenProject $song 'Song One'; Check 'shellOpenedProject' $true
  OpenProject $unicode ([IO.Path]::GetFileNameWithoutExtension($unicode)); Check 'unicodeShellOpened' $true
  Check 'bothProjectsRemembered' (@(Recents).Count -eq 2)
  Check 'singleStudioWindow' (@(Get-Process | Where-Object { $_.ProcessName -eq $TestName -and $_.MainWindowHandle -ne 0 }).Count -eq 1)
  Start-Process -FilePath $broken -WindowStyle Hidden; Start-Sleep -Seconds 3
  Check 'invalidNotRemembered' (@(Recents | Where-Object { $_.name -eq 'Broken' }).Count -eq 0); StopApp
  Check 'repairTargetOwnedByTest' ((ReadDefault "$classes\$ProgId\shell\open\command") -eq $command)
  Remove-Item -LiteralPath "$classes\$ProgId" -Recurse -Force
  Install; Check 'repairRestoredOpenCommand' ((ReadDefault "$classes\$ProgId\shell\open\command") -eq $command)
  Check 'repairKeptRecents' (@(Recents).Count -eq 2)
  Uninstall; $installed = $false
  Check 'associationRemoved' (-not (Test-Path -LiteralPath "$classes\$extension"))
  Check 'ProgIdRemoved' (-not (Test-Path -LiteralPath "$classes\$ProgId"))
  Check 'testExecutableRemoved' (-not (Test-Path -LiteralPath (Join-Path $dir "$TestName.exe")))
  Check 'testAppsEntryRemoved' (@(Entries).Count -eq 0)
  foreach ($file in $hashes.Keys) { Check "fixtureUnchanged $([IO.Path]::GetFileName($file))" ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -eq $hashes[$file]) }
  Check 'testProfileRetained' (Test-Path -LiteralPath (Join-Path $env:APPDATA $TestName)); $out.passed = $true
} catch { $out.error = $_.Exception.Message; throw }
finally {
  try { StopApp } catch { $out.stopCleanupError = $_.Exception.Message; $out.passed = $false }
  if ($installed) { try { Uninstall } catch { $out.cleanupError = $_.Exception.Message } }
  try { RestoreExplorer } catch { $out.cacheCleanupError = $_.Exception.Message; $out.passed = $false }
  try {
    $cacheAfter = Snapshot "$explorer\$extension"
    $out.explorerRestored = (($cacheAfter | ConvertTo-Json -Depth 20 -Compress) -eq ($cacheBefore | ConvertTo-Json -Depth 20 -Compress))
  } catch { $out.cacheSnapshotError = $_.Exception.Message; $out.explorerRestored = $false }
  if (-not $out.explorerRestored) { $out.passed = $false }
  $out.profileAndProjectsRetained = $true
  $out | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $Base 'result.json') -Encoding UTF8
}
if (-not $out.passed) { throw 'Installer test did not pass; inspect result.json.' }
