# vf-dev-twocam.ps1 (2026-11-19, camera filter in Replays): give ONE fixture class walk-bys on TWO cameras in the
# DEV database (safewatch_dev only; refuses anything else). Adds camera '[FX] Side camera' and moves every other
# event of the newest '[FX]' class that has events onto it; the moved ids are saved so 'undo' puts them back.
#   powershell -File vf-dev-twocam.ps1 apply|undo|status      (on vf, from the dev checkout D:\SafeWatch)
param([ValidateSet('apply', 'undo', 'status')][string]$Action = 'status')
$mysql = 'C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe'
$envl = Get-Content 'D:\SafeWatch\server\APIserver\.env'
function Val($k) { $l = $envl | Where-Object { $_ -match "^$k=" } | Select-Object -First 1; if ($l) { ($l -replace "^$k=", '').Trim().Trim('"') } else { '' } }
$db = Val 'DB_NAME'
if ($db -ne 'safewatch_dev') { "refused: DB_NAME is '$db', not safewatch_dev"; exit 9 }
$env:MYSQL_PWD = Val 'DB_PASSWORD'; $u = Val 'DB_USER'
$state = 'D:\SafeWatchData\run\dev-twocam.json'
function Q($sql) { & $mysql -u $u -h 127.0.0.1 --ssl-mode=REQUIRED $db -N -B -e $sql 2>$null }
try {
  switch ($Action) {
    'status' {
      if (Test-Path $state) { $s = Get-Content $state -Raw | ConvertFrom-Json; "applied: class $($s.schedule) camera $($s.camera), $(@($s.moved).Count) events moved" } else { 'not applied' }
    }
    'apply' {
      if (Test-Path $state) { 'already applied'; Get-Content $state; break }
      $sched = Q "SELECT e.schedule_id FROM events e JOIN schedules s ON s.id=e.schedule_id WHERE s.class_name LIKE '[FX]%' AND s.session_date < CURDATE() GROUP BY e.schedule_id HAVING COUNT(*) >= 6 ORDER BY e.schedule_id DESC LIMIT 1;"
      if (-not $sched) { 'no fixture class with >= 6 events'; exit 4 }
      $cam = Q "SELECT id FROM cameras WHERE name='[FX] Side camera' LIMIT 1;"
      if (-not $cam) { $cam = Q "INSERT INTO cameras (name, location) VALUES ('[FX] Side camera', 'e2e two-camera fixture'); SELECT LAST_INSERT_ID();" }
      $ids = @(Q "SELECT id FROM events WHERE schedule_id=$sched ORDER BY id;")
      $moved = @(for ($i = 1; $i -lt $ids.Count; $i += 2) { [int]$ids[$i] })
      $orig = Q "SELECT camera_id FROM events WHERE id=$($moved[0]);"
      Q "UPDATE events SET camera_id=$cam WHERE id IN ($($moved -join ','));" | Out-Null
      @{ schedule = [int]$sched; camera = [int]$cam; original_camera = [int]$orig; moved = $moved } | ConvertTo-Json | Set-Content $state -Encoding ascii
      "applied: class $sched, camera $cam, moved $($moved.Count) of $($ids.Count) events (from camera $orig)"
    }
    'undo' {
      if (-not (Test-Path $state)) { 'not applied (nothing to undo)'; break }
      $s = Get-Content $state -Raw | ConvertFrom-Json
      Q "UPDATE events SET camera_id=$($s.original_camera) WHERE id IN ($(@($s.moved) -join ',')) AND camera_id=$($s.camera);" | Out-Null
      Q "DELETE FROM cameras WHERE id=$($s.camera) AND name='[FX] Side camera' AND NOT EXISTS (SELECT 1 FROM events WHERE camera_id=$($s.camera));" | Out-Null
      Remove-Item $state
      "undone: $(@($s.moved).Count) events back on camera $($s.original_camera), fixture camera removed"
    }
  }
} finally { $env:MYSQL_PWD = $null }
