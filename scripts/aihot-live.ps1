param([ValidateSet('init','start','stop','status','seed-workspace')][string]$Action = 'status')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node24 = Join-Path (Split-Path -Parent $root) 'runtime\node24'
if (Test-Path -LiteralPath (Join-Path $node24 'node.exe')) { $env:PATH = "$node24;$env:PATH" }
$data = Join-Path $root '.data'
$logs = Join-Path $data 'logs'
$cluster = Join-Path $data 'live-pg17'
$pidFile = Join-Path $data 'live-pids.json'
$bin = Join-Path (Split-Path -Parent $root) 'pg-runner\node_modules\@embedded-postgres\windows-x64\native\bin'
$ctl = Join-Path $bin 'pg_ctl.exe'
$parts = @(
  @{Name='api'; Entry='apps/api/src/main.ts'; Port=3001; Url='http://127.0.0.1:3001/api/health'},
  @{Name='worker'; Entry='apps/worker/src/main.ts'; Port=0},
  @{Name='web'; Entry='apps/web/server.ts'; Port=3000; Url='http://127.0.0.1:3000/'}
)
function Invoke-Checked($program, [string[]]$arguments) {
  & $program @arguments
  if ($LASTEXITCODE -ne 0) { throw "$program exited with code $LASTEXITCODE" }
}
function Get-Listener($port) {
  @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) | Select-Object -First 1
}
function Read-Tracked {
  if (Test-Path -LiteralPath $pidFile) {
    foreach ($record in (Get-Content -Raw -LiteralPath $pidFile | ConvertFrom-Json)) { $record }
  }
}
function Write-Tracked($rows) {
  ConvertTo-Json -InputObject @($rows) | Set-Content -LiteralPath "$pidFile.tmp" -Encoding utf8
  Move-Item -LiteralPath "$pidFile.tmp" -Destination $pidFile -Force
}
function Get-Owned($part, $rows) {
  $record = $rows | Where-Object name -eq $part.Name | Select-Object -First 1
  if (!$record) { return }
  $proc = Get-Process -Id $record.pid -ErrorAction SilentlyContinue
  if (!$proc -or $proc.StartTime.ToUniversalTime().Ticks.ToString() -ne $record.started) { return }
  $line = (Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.Id)").CommandLine
  $entry = Join-Path $root $part.Entry
  if ($line -notlike "*$entry*" -or $proc.ProcessName -ne 'node') { throw "Cannot verify $($part.Name) PID $($proc.Id)" }
  if ($part.Port) {
    $listener = Get-Listener $part.Port
    if ($listener -and $listener.OwningProcess -ne $proc.Id) { throw "Port $($part.Port) belongs to another process" }
  }
  $proc
}
function Get-Cluster {
  $file = Join-Path $cluster 'postmaster.pid'
  if (!(Test-Path -LiteralPath $file)) { return }
  $lines = @(Get-Content -LiteralPath $file)
  if ($lines.Count -lt 4 -or $lines[3] -ne '55432' -or [IO.Path]::GetFullPath($lines[1]) -ne $cluster) { throw 'Unexpected postmaster identity' }
  $pg = Get-Process -Id ([int]$lines[0]) -ErrorAction SilentlyContinue
  if (!$pg) { return }
  if ($pg.Path -ne (Join-Path $bin 'postgres.exe')) { throw 'Unexpected postmaster executable' }
  $listener = Get-Listener 55432
  if (!$listener -or $listener.OwningProcess -ne $pg.Id -or $listener.LocalAddress -ne '127.0.0.1') {
    throw 'Cannot verify live PostgreSQL listener ownership'
  }
  $pg
}
function Test-Ready($url) {
  try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 -MaximumRedirection 0 -Uri $url).StatusCode -eq 200 }
  catch { $false }
}
Push-Location $root
try {
  New-Item -ItemType Directory -Force -Path $logs | Out-Null
  $lock = [IO.File]::Open((Join-Path $data 'live-controller.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
  $records = @(Read-Tracked)
  $pg = Get-Cluster
  if ($Action -eq 'status') {
    $report = @([pscustomobject]@{Service='postgres'; Port=55432; PID=$pg.Id; State=if ($pg) {'running'} else {'stopped'}})
    foreach ($part in $parts) {
      $proc = Get-Owned $part $records
      $state = 'stopped'
      if ($proc) {
        if ($part.Port) { $state = if (Test-Ready $part.Url) {'ready'} else {'not ready'} }
        elseif ($pg) { $state = Invoke-Checked node @('scripts/live-runtime.ts','heartbeat',$proc.Id) }
        else { $state = 'database offline' }
      }
      $report += [pscustomobject]@{Service=$part.Name; Port=$part.Port; PID=$proc.Id; State=$state}
    }
    $report | Format-Table -AutoSize
    return
  }
  if ($Action -eq 'stop') {
    foreach ($part in @($parts[2],$parts[1],$parts[0])) {
      $proc = Get-Owned $part $records
      if ($proc) { $proc.Kill(); $proc.WaitForExit() }
    }
    Write-Tracked @()
    if ($pg) { Invoke-Checked $ctl @('-D',$cluster,'-w','-m','fast','stop') }
    return
  }
  $env:API_HOST = '127.0.0.1'
  $env:WEB_HOST = '127.0.0.1'
  $env:API_PORT = '3001'
  $env:WEB_PORT = '3000'
  $env:STUDIO_WORKER_ONLY = 'true'
  if (Test-Path -LiteralPath (Join-Path $data 'browsers')) { $env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $data 'browsers' }
  Invoke-Checked node @('scripts/live-runtime.ts','provision')
  $policy = Join-Path $data 'runtime-policies/chipshow-writing-rules-v2.1-candidate'
  foreach ($file in @('MANIFEST.json','runtime/chipshow-three-site-writing.md','runtime/unishine-independent-writing.md')) {
    if (!(Test-Path -LiteralPath (Join-Path $policy $file) -PathType Leaf)) { throw "Missing writing bundle file $file" }
  }
  Invoke-Checked node @('--env-file=.env','scripts/live-runtime.ts','policy')
  if ($Action -eq 'seed-workspace') {
    if (!$pg) { throw 'Start the local database with aihot-live.ps1 start first' }
    Invoke-Checked node @('--env-file=.env','scripts/seed-live-workspace.ts')
    return
  }
  if (!$pg) {
    if (Get-Listener 55432) { throw 'Port 55432 is occupied by another cluster' }
    if ((& $ctl --version) -notmatch '\b17\.12\b') { throw 'Expected the supplied PostgreSQL 17.12 binaries' }
    if (!(Test-Path -LiteralPath (Join-Path $cluster 'PG_VERSION'))) {
      Invoke-Checked (Join-Path $bin 'initdb.exe') @('-D',$cluster,'-U','postgres','-A','trust','--locale=en-US','-E','UTF8')
    }
    Invoke-Checked $ctl @('-D',$cluster,'-l',(Join-Path $logs 'postgres.log'),'-o','"-h 127.0.0.1 -p 55432"','-w','start')
    if (!(Get-Cluster)) { throw 'PostgreSQL did not start' }
  }
  Invoke-Checked node @('scripts/live-runtime.ts','create-db')
  Invoke-Checked node @('--env-file=.env','scripts/migrate.ts')
  if (!(Test-Path -LiteralPath 'apps/web/build/server/index.js')) { Invoke-Checked npm.cmd @('run','build','-w','@aihot/web') }
  foreach ($part in $parts) {
    $proc = Get-Owned $part $records
    if (!$proc) {
      if ($part.Port -and (Get-Listener $part.Port)) { throw "Port $($part.Port) is already occupied" }
      $entry = Join-Path $root $part.Entry
      $proc = Start-Process -FilePath (Get-Command node).Source -ArgumentList @('--env-file=.env',('"' + $entry + '"')) -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logs ($part.Name+'.log')) -RedirectStandardError (Join-Path $logs ($part.Name+'.error.log'))
      $records = @($records | Where-Object name -ne $part.Name) + @(@{name=$part.Name; pid=$proc.Id; started=$proc.StartTime.ToUniversalTime().Ticks.ToString()})
      Write-Tracked $records
    }
    if ($part.Port) {
      $until = [DateTime]::UtcNow.AddSeconds(45)
      while (!(Test-Ready $part.Url)) {
        if ($proc.HasExited -or [DateTime]::UtcNow -gt $until) { throw "Check .data/logs/$($part.Name).error.log" }
        Start-Sleep -Milliseconds 350
      }
    }
    if ($proc.HasExited) { throw "$($part.Name) exited during startup" }
  }
  Write-Output 'Chipshow Studio is ready at http://127.0.0.1:3000/admin/workbench'
} finally {
  if ($lock) { $lock.Dispose() }
  Pop-Location
}
