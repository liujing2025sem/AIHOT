param([string]$OutputRoot)
$ErrorActionPreference='Stop'
$env:PUBLISH_ENABLED='false'
$env:STUDIO_DELIVERY_MODE='manual'
$env:WP_DRAFT_PUSH_ENABLED='false'
$env:COLLECT_ENABLED='false'
$env:PYTHONDONTWRITEBYTECODE='1'
$project=Resolve-Path (Join-Path $PSScriptRoot '../..')
$day=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([datetime]::UtcNow,'Pacific Standard Time').ToString('yyyy-MM-dd')
Push-Location $project
try {
  if (-not $OutputRoot) {
    $OutputRoot = node --env-file-if-exists=.env --input-type=module -e "import {config} from './packages/backend/src/config.ts'; process.stdout.write(config.supervisionRoot)"
    if ($LASTEXITCODE -or -not $OutputRoot) { throw 'Cannot resolve the supervision directory' }
  }
  $run=Join-Path $OutputRoot "daily/$day"
  New-Item -ItemType Directory -Force -Path $run | Out-Null
  python -X utf8 scripts/supervision/reconcile_live_pages_v2.py --output "$run/live_16pages_reconciliation_v2.json"
  if($LASTEXITCODE){throw 'Search reconciliation failed'}
  node --use-env-proxy scripts/run-live-url-sentinel.ts --roster "$run/live_16pages_reconciliation_v2.json" --output "$run/live_sentinel_snapshot.json"
  if($LASTEXITCODE){throw 'Public snapshot failed'}
  $inputs=@()
  node --env-file-if-exists=.env scripts/supervision/read-operator-evidence.ts --day $day --output "$run/geo-evidence.json" 2> "$run/geo-read.log"
  $geoRc=$LASTEXITCODE
  if($geoRc -eq 0){$inputs+=@('--geo',"$run/geo-evidence.json")}
  $blockers=Join-Path $run 'upstream-blockers.json'
  python -X utf8 scripts/supervision/read-blockers.py --day $day --output $blockers
  if($LASTEXITCODE){throw 'Upstream evidence read failed'}
  $inputs+=@('--blockers',$blockers)
  node scripts/supervision/render-daily-desk.ts --root $run @inputs
  if($LASTEXITCODE){throw 'Operator desk failed'}
  foreach($name in 'live_16pages_reconciliation_v2.json','live_sentinel_snapshot.json','operator_daily_cards_today.json','00_DASHBOARD.html'){
    $dest=Join-Path $OutputRoot $name
    Copy-Item -LiteralPath (Join-Path $run $name) -Destination "$dest.next"
    [IO.File]::Move("$dest.next",$dest,$true)
  }
  if($geoRc){Write-Warning 'Studio 引证数据本次未取得，搜索、公网和看板已更新。'}
} finally {Pop-Location}
