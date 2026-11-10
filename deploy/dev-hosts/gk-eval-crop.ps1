# D-18 measurement on gk (owner's yes 2026-11-11 for the 0084 footage on gk, outside any checkout): eval_video on the
# same 0084 range with FACE_CROP=off and FACE_CROP=persons, then numbers only (faces FOUND = gated + rejected by the gate,
# faces gated, distinct faces, s/frame). Real footage: outputs stay in E:\SafeWatch\data (never committed, P1).
#   gk-eval-crop.ps1 bg        start detached (log E:\SafeWatch\data\eval\crop.log)
#   gk-eval-crop.ps1 compare   print the comparison from the two summary.json files
#   gk-eval-crop.ps1 clean     delete the video and the eval outputs
param([string]$cmd = 'compare')
$root = 'E:\SafeWatch'; $data = "$root\data"; $video = "$data\videos\DJI_20261020152638_0084_D.MP4"; $eval = "$data\eval"
New-Item -ItemType Directory -Force $eval | Out-Null
switch ($cmd) {
  'bg' {
    if (-not (Test-Path $video)) { "missing $video"; exit 2 }
    $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB
    if ($free -lt 4.5) { "NOT started: {0:N1} GB free" -f $free; exit 4 }
    $bat = "$eval\run.bat"
    $common = "set PPE_BACKEND=openvino& set OPENVINO_MODEL_DIR=$root\models\ppe_openvino_model& set MODEL_PATH=$root\models\ppe.pt& set INSIGHTFACE_ROOT=$root\insightface& set OV_THREADS=4& set APP_TZ=Asia/Manila& set PYTHONUNBUFFERED=1& set TEMP=$root\tmp& set TMP=$root\tmp"
    Set-Content $bat -Encoding ascii -Value @('@echo off', "cd /d $root\dev\server\AIserver", $common,
      "echo start %TIME% > $eval\crop.log",
      "set FACE_CROP=off& $root\venv\Scripts\python.exe scripts\eval_video.py --video $video --start 0 --dur 144 --fps 5 --sample-every 999 --out $eval\0084-off >> $eval\crop.log 2>&1",
      "set FACE_CROP=persons& $root\venv\Scripts\python.exe scripts\eval_video.py --video $video --start 0 --dur 144 --fps 5 --sample-every 999 --out $eval\0084-persons >> $eval\crop.log 2>&1",
      "echo DONE %TIME% >> $eval\crop.log")
    $si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ PriorityClass = [uint32]16384; ShowWindow = [uint16]0 }
    $r = Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{ CommandLine = "cmd.exe /c $bat"; CurrentDirectory = $root; ProcessStartupInformation = $si }
    "started detached: pid $($r.ProcessId) (rc $($r.ReturnValue)); log $eval\crop.log"
  }
  'compare' {
    foreach ($m in 'off', 'persons') {
      $f = "$eval\0084-$m\summary.json"
      if (-not (Test-Path $f)) { "$m`: no summary yet"; continue }
      $s = Get-Content $f -Raw | ConvertFrom-Json
      $found = 0; $gated = 0; $per = @()
      foreach ($w in $s.walkers) {
        $rej = 0; if ($w.face_rejects) { $w.face_rejects.PSObject.Properties | ForEach-Object { $rej += [int]$_.Value } }
        $found += $w.gated_faces + $rej; $gated += $w.gated_faces
        $per += "{0}:{1}+{2}" -f $w.track, $w.gated_faces, $rej
      }
      "{0,-8} walkers {1,3} | faces found {2,4} | gated {3,4} | distinct faces {4,2} | faceless walkers {5,2} | {6} s/frame | frames {7}" -f $m, @($s.walkers).Count, $found, $gated, $s.distinct_faces, $s.faceless_walkers, $s.s_per_frame, $s.frames
      "         per walker track:gated+rejected  " + ($per -join ' ')
      if ($m -eq 'persons') { "         rejects by reason: " + ((@($s.walkers) | ForEach-Object { $_.face_rejects.PSObject.Properties } | Group-Object Name | ForEach-Object { '{0}={1}' -f $_.Name, ($_.Group | Measure-Object Value -Sum).Sum }) -join ', ') }
    }
    Get-Content "$eval\crop.log" -Tail 2 -ErrorAction SilentlyContinue
  }
  'clean' { Remove-Item -Recurse -Force $data; "removed $data (video + eval outputs)" }
}
