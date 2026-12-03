# Separately named test installers ONLY. Refuses existing extension ownership or
# UserChoice. Existing Explorer entries, fixture bytes and profiles are preserved.
param(
  [Parameter(Mandatory = $true)][string]$OldInstaller,
  [Parameter(Mandatory = $true)][string]$NewInstaller,
  [Parameter(Mandatory = $true)][string]$Base,
  [string]$OldName = 'Velstave Legacy Extension Install Test',
  [string]$NewName = 'Velstave Extension Install Test',
  [string]$OldProgId = 'Velstave.ExtensionTest.Legacy',
  [string]$NewProgId = 'Velstave.ExtensionTest.Project',
  [string]$ProjectsFolder = 'My Projects - Cafe 東京',
  [string]$UnicodeProject = 'Cafe - Nandu 東京.velstave'
)
$ErrorActionPreference = 'Stop'
$Base = [IO.Path]::GetFullPath($Base).TrimEnd('\')
$dir = Join-Path $Base 'app'
$projects = Join-Path $Base $ProjectsFolder
$classes = 'Registry::HKEY_CURRENT_USER\Software\Classes'
$explorer = 'Registry::HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts'
$extensions = @('.velstave', '.slatewave')
$names = @($OldName, $NewName); $progIds = @($OldProgId, $NewProgId)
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
  $file = Join-Path (Join-Path $env:APPDATA $OldName) 'recent-projects.json'
  if (Test-Path -LiteralPath $file) { return @(Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json) }; return @()
}
function StopApp {
  Get-CimInstance Win32_Process | Where-Object {
    $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dir + '\', [StringComparison]::OrdinalIgnoreCase) -and
    ($_.Name -eq "$OldName.exe" -or $_.Name -eq "$NewName.exe")
  } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 700
}
function Install($exe, [switch]$ChooseFolder) {
  $args = @('/S'); if ($ChooseFolder) { $args += "/D=$dir" }
  $process = Start-Process -FilePath $exe -ArgumentList $args -WindowStyle Hidden -Wait -PassThru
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
      ForEach-Object { Get-ItemProperty -LiteralPath $_.PSPath } | Where-Object { $_.DisplayName -eq $OldName -or $_.DisplayName -eq $NewName }
  })
}
function RemoveEmptyKey($key) {
  if (Test-Path -LiteralPath $key) { $node = Get-Item -LiteralPath $key
    if ($node.GetValueNames().Count -eq 0 -and $node.GetSubKeyNames().Count -eq 0) { Remove-Item -LiteralPath $key }
  }
}
function RestoreExplorer {
  foreach ($ext in $extensions) {
    $key = "$explorer\$ext"; $list = "$key\OpenWithList"
    if (Test-Path -LiteralPath $list) {
      $node = Get-Item -LiteralPath $list
      foreach ($valueName in $node.GetValueNames()) {
        if ($node.GetValue($valueName) -in @("$OldName.exe", "$NewName.exe")) { Remove-ItemProperty -LiteralPath $list -Name $valueName }
      }
      $beforeList = $cacheBefore[$ext]['\OpenWithList']
      if ($beforeList -and $beforeList.Contains('MRUList')) { Set-ItemProperty -LiteralPath $list -Name 'MRUList' -Value $beforeList['MRUList'].value }
      else { Remove-ItemProperty -LiteralPath $list -Name 'MRUList' -ErrorAction SilentlyContinue }
    }
    foreach ($progId in $progIds) { Remove-ItemProperty -LiteralPath "$key\OpenWithProgids" -Name $progId -ErrorAction SilentlyContinue }
    foreach ($child in @('OpenWithProgids', 'OpenWithList')) { if (-not $cacheBefore[$ext].Contains("\$child")) { RemoveEmptyKey "$key\$child" } }
    if ($cacheBefore[$ext].Count -eq 0) { RemoveEmptyKey $key }
  }
}
if ($Base -eq [IO.Path]::GetPathRoot($Base) -or $Base -eq $env:USERPROFILE) { throw 'Use a new dedicated test folder.' }
foreach ($name in $names) { if ($name -notmatch '^[A-Za-z0-9 -]+Install Test$') { throw 'Test names must end with Install Test.' } }
foreach ($progId in $progIds) { if ($progId -notmatch '^Velstave\.ExtensionTest\.[A-Za-z0-9]+$') { throw 'Use dedicated extension-test ProgIDs.' } }
foreach ($file in @($OldInstaller, $NewInstaller)) { if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing installer: $file" } }
if ((Get-Item -LiteralPath $OldInstaller).VersionInfo.ProductName -ne $OldName -or
    (Get-Item -LiteralPath $NewInstaller).VersionInfo.ProductName -ne $NewName) { throw 'Installer product metadata does not match the isolated test names.' }
if (Test-Path -LiteralPath $dir) { throw 'Use a new Base; its app folder must not exist.' }
foreach ($name in $names) { if (Test-Path -LiteralPath (Join-Path $env:APPDATA $name)) { throw "Existing test profile: $name. Choose fresh names." } }
if (@(Entries).Count -gt 0) { throw 'A named test installation already exists.' }
foreach ($ext in $extensions) {
  foreach ($hive in @('HKEY_CURRENT_USER', 'HKEY_LOCAL_MACHINE')) {
    if (Test-Path -LiteralPath "Registry::$hive\Software\Classes\$ext") { throw "$ext already has an owner; do not run this test here." }
  }
  if (Test-Path -LiteralPath "$explorer\$ext\UserChoice") { throw "$ext has a UserChoice; use a clean Windows profile." }
}
foreach ($progId in $progIds) { foreach ($hive in @('HKEY_CURRENT_USER', 'HKEY_LOCAL_MACHINE')) {
  if (Test-Path -LiteralPath "Registry::$hive\Software\Classes\$progId") { throw 'A test ProgID already exists.' }
} }
$legacy = InsideBase (Join-Path $projects 'Song One.slatewave')
$modern = InsideBase (Join-Path $projects $UnicodeProject); $broken = InsideBase (Join-Path $projects 'Broken.velstave')
$hashes = @{}; foreach ($file in @($legacy, $modern, $broken)) {
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing fixture: $file" }; $hashes[$file] = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
}
$cacheBefore = [ordered]@{}; foreach ($ext in $extensions) { $cacheBefore[$ext] = Snapshot "$explorer\$ext" }
foreach ($ext in $extensions) { foreach ($values in $cacheBefore[$ext].Values) { foreach ($valueName in $values.Keys) {
  if ($valueName -in $progIds -or $values[$valueName].value -in @("$OldName.exe", "$NewName.exe")) {
    throw 'A test identity already exists in the Explorer cache; choose fresh isolated names.'
  }
} } }
$out.before = @{ extensionsUnowned = $true; explorer = $cacheBefore }
$out.before | Export-Clixml -LiteralPath (Join-Path $Base 'before.clixml')
try {
  $installed = $true; Install $OldInstaller -ChooseFolder
  Check 'oldInstalledInTestFolder' (Test-Path -LiteralPath (Join-Path $dir "$OldName.exe"))
  Check 'legacyRegisteredByOldBuild' ((ReadDefault "$classes\.slatewave") -eq $OldProgId)
  OpenProject $legacy 'Song One'; Check 'legacyShellOpenedBaseline' $true; StopApp; Install $NewInstaller
  Check 'upgradeKeptTestFolder' (Test-Path -LiteralPath (Join-Path $dir "$NewName.exe"))
  Check 'upgradeRemovedOldExecutable' (-not (Test-Path -LiteralPath (Join-Path $dir "$OldName.exe")))
  Check 'oneTestAppsEntry' (@(Entries).Count -eq 1)
  foreach ($ext in $extensions) {
    Check "$ext default registration" ((ReadDefault "$classes\$ext") -eq $NewProgId)
    Check "$ext OpenWithProgids" ((Get-Item -LiteralPath "$classes\$ext\OpenWithProgids").GetValueNames() -contains $NewProgId)
  }
  $command = ReadDefault "$classes\$NewProgId\shell\open\command"
  Check 'commandUsesTestExecutableAndQuotedFile' ($command.Contains((Join-Path $dir "$NewName.exe")) -and $command.Contains('"%1"'))
  Check 'projectIconPresent' ((ReadDefault "$classes\$NewProgId\DefaultIcon") -like "$dir*")
  Check 'oldProgIdRemoved' (-not (Test-Path -LiteralPath "$classes\$OldProgId"))
  Check 'recentsSurvivedUpgrade' (@(Recents | Where-Object { $_.name -eq 'Song One' }).Count -eq 1)
  OpenProject $modern ([IO.Path]::GetFileNameWithoutExtension($modern)); Check 'newExtensionShellOpened' $true
  OpenProject $legacy 'Song One'; Check 'legacyShellOpenedUpdatedBuild' $true; Start-Sleep -Seconds 2
  Check 'singleStudioWindow' (@(Get-Process | Where-Object { $_.ProcessName -eq $NewName -and $_.MainWindowHandle -ne 0 }).Count -eq 1)
  Start-Sleep -Seconds 2
  Check 'noSecondProfileCreated' (-not (Test-Path -LiteralPath (Join-Path $env:APPDATA $NewName)))
  Start-Process -FilePath $broken -WindowStyle Hidden; Start-Sleep -Seconds 3
  Check 'invalidNotRemembered' (@(Recents | Where-Object { $_.name -eq 'Broken' }).Count -eq 0); StopApp
  Check 'repairTargetOwnedByTest' ((ReadDefault "$classes\$NewProgId\shell\open\command") -eq $command)
  Remove-Item -LiteralPath "$classes\$NewProgId" -Recurse -Force
  Install $NewInstaller; Check 'repairRestoredOpenCommand' ((ReadDefault "$classes\$NewProgId\shell\open\command") -eq $command)
  Uninstall; $installed = $false
  foreach ($ext in $extensions) { Check "$ext associationRemoved" (-not (Test-Path -LiteralPath "$classes\$ext")) }
  foreach ($progId in $progIds) { Check "$progId removed" (-not (Test-Path -LiteralPath "$classes\$progId")) }
  Check 'testExecutableRemoved' (-not (Test-Path -LiteralPath (Join-Path $dir "$NewName.exe"))); Check 'testAppsEntryRemoved' (@(Entries).Count -eq 0)
  foreach ($file in $hashes.Keys) { Check "fixtureUnchanged $([IO.Path]::GetFileName($file))" ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -eq $hashes[$file]) }
  Check 'testProfileRetained' (Test-Path -LiteralPath (Join-Path $env:APPDATA $OldName)); $out.passed = $true
} catch { $out.error = $_.Exception.Message; throw }
finally {
  try { StopApp } catch { $out.stopCleanupError = $_.Exception.Message; $out.passed = $false }
  if ($installed) { try { Uninstall } catch { $out.cleanupError = $_.Exception.Message } }
  try { RestoreExplorer } catch { $out.cacheCleanupError = $_.Exception.Message; $out.passed = $false }
  try {
    $cacheAfter = [ordered]@{}; foreach ($ext in $extensions) { $cacheAfter[$ext] = Snapshot "$explorer\$ext" }
    $out.explorerRestored = (($cacheAfter | ConvertTo-Json -Depth 20 -Compress) -eq ($cacheBefore | ConvertTo-Json -Depth 20 -Compress))
  } catch { $out.cacheSnapshotError = $_.Exception.Message; $out.explorerRestored = $false }
  if (-not $out.explorerRestored) { $out.passed = $false }
  $out.profileAndProjectsRetained = $true
  $out | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $Base 'result.json') -Encoding UTF8
}
if (-not $out.passed) { throw 'Installer test did not pass; inspect result.json.' }
