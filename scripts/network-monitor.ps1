# Watches the network endpoints of running processes whose names start with any of -Names
# (default: the app and its installer) and writes every distinct one it sees to -Out (JSON):
# TCP connections with their remote address, and UDP endpoints. Runs until -StopFile exists or
# -Seconds pass. Needs no administrator rights. It sees what Windows reports for those
# processes; traffic made for them by other processes (for example Windows' own DNS client)
# is not attributed to them, so the DNS cache is also compared before and after.
#   powershell -File scripts/network-monitor.ps1 -Out net.json -StopFile stop.flag
param(
  [string]$Names = 'Velstave',
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$StopFile = '',
  [int]$Seconds = 7200,
  [int]$IntervalMs = 250
)
$ErrorActionPreference = 'SilentlyContinue'
$prefixes = $Names -split ','
$seen = [ordered]@{}
$procSeen = @{}
$samples = 0
$started = Get-Date
$dnsBefore = @(Get-DnsClientCache | ForEach-Object { $_.Entry }) | Sort-Object -Unique
$end = $started.AddSeconds($Seconds)
function IsLoopback($a) { return ($a -eq '127.0.0.1' -or $a -eq '::1' -or $a -eq '0.0.0.0' -or $a -eq '::' -or $a -like '127.*') }
while ((Get-Date) -lt $end) {
  if ($StopFile -and (Test-Path $StopFile)) { break }
  $procs = @(Get-Process | Where-Object { $n = $_.ProcessName; @($prefixes | Where-Object { $n -like "$_*" }).Count -gt 0 })
  if ($procs.Count -gt 0) {
    $byId = @{}
    foreach ($p in $procs) { $byId[$p.Id] = $p.ProcessName; $procSeen["$($p.ProcessName)"] = $true }
    $ids = @($procs | ForEach-Object { $_.Id })
    foreach ($c in @(Get-NetTCPConnection -OwningProcess $ids)) {
      $kind = if ($c.State -eq 'Listen') { 'listen' } elseif (IsLoopback $c.RemoteAddress) { 'loopback' } else { 'REMOTE' }
      $key = "tcp|$kind|$($c.LocalAddress)|$(if ($kind -eq 'listen') { $c.LocalPort } else { '' })|$($c.RemoteAddress)|$($c.RemotePort)|$($byId[[int]$c.OwningProcess])"
      if (-not $seen.Contains($key)) { $seen[$key] = [ordered]@{ protocol = 'tcp'; kind = $kind; local = "$($c.LocalAddress):$($c.LocalPort)"; remote = "$($c.RemoteAddress):$($c.RemotePort)"; state = "$($c.State)"; process = $byId[[int]$c.OwningProcess]; firstSeenSeconds = [math]::Round(((Get-Date) - $started).TotalSeconds, 1) } }
    }
    foreach ($u in @(Get-NetUDPEndpoint -OwningProcess $ids)) {
      $kind = if (IsLoopback $u.LocalAddress) { 'udp-loopback-or-any' } else { 'UDP-BOUND' }
      $key = "udp|$($u.LocalAddress)|$($byId[[int]$u.OwningProcess])"
      if (-not $seen.Contains($key)) { $seen[$key] = [ordered]@{ protocol = 'udp'; kind = $kind; local = "$($u.LocalAddress):$($u.LocalPort)"; process = $byId[[int]$u.OwningProcess]; firstSeenSeconds = [math]::Round(((Get-Date) - $started).TotalSeconds, 1) } }
    }
  }
  $samples++
  Start-Sleep -Milliseconds $IntervalMs
}
$dnsAfter = @(Get-DnsClientCache | ForEach-Object { $_.Entry }) | Sort-Object -Unique
$newDns = @($dnsAfter | Where-Object { $dnsBefore -notcontains $_ })
$entries = @($seen.Values)
$result = [ordered]@{
  watchedNamePrefixes = $prefixes
  processNamesSeen = @($procSeen.Keys)
  startedAt = $started.ToString('o')
  seconds = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)
  samples = $samples
  intervalMs = $IntervalMs
  remoteTcp = @($entries | Where-Object { $_.kind -eq 'REMOTE' })
  boundUdpNonLoopback = @($entries | Where-Object { $_.kind -eq 'UDP-BOUND' })
  all = $entries
  dnsCacheNewEntriesSystemWide = $newDns.Count
  dnsCacheNote = 'New DNS cache entries of the whole computer during the run (any program, Windows itself included); names are not recorded here.'
}
$result | ConvertTo-Json -Depth 6 | Set-Content -Path $Out -Encoding UTF8
