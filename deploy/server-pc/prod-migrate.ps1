# PRODUCTION migrations (P2: run ONLY with the owner's yes, each migration its own yes). Production was initialised on
# 2026-11-09 from that day's schema.sql, which predates these four (checked against git: none of them is in it):
#   s30b  processing_jobs table            (the worker's job queue; without it nothing is processed)
#   s37   cameras.entrance_region          (D-18 entrance region; without it the worker cannot read cameras)
#   s38   unknown_detections.samples       (D-23 best-K sightings; without it the worker's Unknown writes fail)
#   s39   worker_status table              (heartbeat for Camera health / Settings; without it: "not tracked")
#   r1    schedule_students table          (R-1 class roster, 2026-11-13; without it: no absent list, roster routes 500)
#   r2    semesters table                  (R-2 repeating schedules, 2026-11-26; without it: no 'until end of semester')
# Default = DRY RUN: says, per migration, whether it is already there. -Apply applies the missing ones in order (each is
# checked in information_schema first, so a re-run is a no-op). -Only s37,s39 limits it. Rollback per migration:
# -Rollback s38 (drops exactly what that migration added; refuses a table that has rows unless -Force).
#   powershell -File D:\SafeWatchProd\deploy\server-pc\prod-migrate.ps1 [-Apply] [-Only s30b,s37,s38,s39,r1,r2] [-Rollback s39 [-Force]]
# -Dev runs the same logic against safewatch_dev (the rehearsal; refused for any other name).
param([switch]$Apply, [string]$Only = 's30b,s37,s38,s39,r1,r2', [string]$Rollback = '', [switch]$Force, [string]$Root = 'D:\SafeWatchProd', [switch]$Dev)
$ErrorActionPreference = 'Stop'
$mysql = 'C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe'
$all = @{}; Get-Content D:\SafeWatchData\secrets\mysql.env | ForEach-Object { if ($_ -match '^([A-Z_]+)=(.*)$') { $all[$Matches[1]] = $Matches[2] } }
$p = if ($Dev) { 'DEV_' } else { 'PROD_' }
$s = @{ PROD_DB_NAME = $all["${p}DB_NAME"]; PROD_DB_USER = $all["${p}DB_USER"]; PROD_DB_PASSWORD = $all["${p}DB_PASSWORD"] }
$want = if ($Dev) { 'safewatch_dev' } else { 'safewatch' }
if ($s.PROD_DB_NAME -ne $want) { "REFUSED: ${p}DB_NAME is '$($s.PROD_DB_NAME)', expected $want"; exit 6 }
if ($Dev) { $Root = 'D:\SafeWatch' }
$utf8 = New-Object System.Text.UTF8Encoding $false
$cnf = Join-Path $env:TEMP 'swprod-migrate.cnf'
[IO.File]::WriteAllText($cnf, "[client]`nuser=$($s.PROD_DB_USER)`npassword=$($s.PROD_DB_PASSWORD)`nhost=127.0.0.1`nport=3306`ndefault-character-set=utf8mb4`n", $utf8)
function Q($sql) { $o = & $mysql "--defaults-extra-file=$cnf" $s.PROD_DB_NAME -N -e $sql; if ($LASTEXITCODE -ne 0) { throw "mysql failed: $sql" }; $o }
function HasTable($t) { [int](Q "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = '$t'") -gt 0 }
function HasCol($t, $c) { [int](Q "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = '$t' AND column_name = '$c'") -gt 0 }
$Migrations = [ordered]@{
  s30b = @{ file = '2026-11-10_s30b_processing_jobs.sql'; present = { HasTable 'processing_jobs' }; undo = { 'processing_jobs' } }
  s37  = @{ file = '2026-11-10_s37_entrance_region.sql';  present = { HasCol 'cameras' 'entrance_region' }; undo = { 'ALTER TABLE cameras DROP COLUMN entrance_region' } }
  s38  = @{ file = '2026-11-10_s38_unknown_samples.sql';  present = { HasCol 'unknown_detections' 'samples' }; undo = { 'ALTER TABLE unknown_detections DROP COLUMN samples' } }
  s39  = @{ file = '2026-11-10_s39_worker_status.sql';    present = { HasTable 'worker_status' }; undo = { 'worker_status' } }
  r1   = @{ file = '2026-11-13_r1_schedule_students.sql'; present = { HasTable 'schedule_students' }; undo = { 'schedule_students' } }
  r2   = @{ file = '2026-11-26_r2_semesters.sql';         present = { HasTable 'semesters' }; undo = { 'semesters' } }
}
try {
  "database $($s.PROD_DB_NAME) as $($s.PROD_DB_USER): $(Q 'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()') tables"
  if ($Rollback) {
    $mig = $Migrations[$Rollback]; if (-not $mig) { "unknown migration $Rollback"; exit 2 }
    if (-not (& $mig.present)) { "$Rollback is not applied: nothing to roll back"; exit 0 }
    $u = & $mig.undo
    if ($u -notmatch '^ALTER') {   # a table: refuse to drop data unless forced
      $rows = [int](Q "SELECT COUNT(*) FROM $u")
      if ($rows -gt 0 -and -not $Force) { "REFUSED: $u has $rows rows (pass -Force to drop them)"; exit 7 }
      $u = "DROP TABLE $u"
    }
    Q $u | Out-Null; "$Rollback rolled back: $u"; exit 0
  }
  foreach ($id in ($Only -split ',' | ForEach-Object { $_.Trim() })) {
    $mig = $Migrations[$id]; if (-not $mig) { "unknown migration $id"; exit 2 }
    if (& $mig.present) { "$id  present" ; continue }
    if (-not $Apply) { "$id  MISSING (dry run: -Apply to apply $($mig.file))"; continue }
    $sql = [IO.File]::ReadAllText("$Root\server\database\migrations\$($mig.file)")
    $tmp = Join-Path $env:TEMP "prod-$id.sql"; [IO.File]::WriteAllText($tmp, $sql, $utf8)
    & $mysql "--defaults-extra-file=$cnf" $s.PROD_DB_NAME -e ("source " + $tmp.Replace([char]92, [char]47))
    $rc = $LASTEXITCODE; Remove-Item $tmp -Force
    if ($rc -ne 0 -or -not (& $mig.present)) { "$id  FAILED (exit $rc); stopping"; exit 3 }
    "$id  APPLIED ($($mig.file))"
  }
} finally { Remove-Item $cnf -Force -ErrorAction SilentlyContinue }
