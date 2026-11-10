# SafeWatch dev on the UniThrift KIOSK PC (desktop-plnv8vd). This machine runs the LIVE UniThrift kiosk
# (UniThriftKioskDisplay, UniThriftBridge(+Watchdog), UniThriftCameraServer): never touch those. Everything of ours
# lives under C:\SafeWatch and runs at below-normal priority.
#   kiosk-setup.ps1 python   private Python 3.12 in C:\SafeWatch\py312 (the system 3.14 is too new for insightface);
#                            does NOT touch PATH, the py launcher or file associations
#   kiosk-setup.ps1 venv     C:\SafeWatch\venv + server/AIserver/requirements-cpu.txt + pytest (long: run in background)
#   kiosk-setup.ps1 status
param([string]$what = 'status')
$root = 'C:\SafeWatch'; $repo = "$root\dev"; $py = "$root\py312\python.exe"; $venvPy = "$root\venv\Scripts\python.exe"
$env:TEMP = "$root\tmp"; $env:TMP = "$root\tmp"; $env:PIP_CACHE_DIR = "$root\pip-cache"
New-Item -ItemType Directory -Force $env:TEMP, "$root\logs" | Out-Null
switch ($what) {
  'python' {
    if (Test-Path $py) { "present: " + (& $py --version); break }
    $ver = '3.12.10'; $exe = "$env:TEMP\python-$ver-amd64.exe"
    Invoke-WebRequest "https://www.python.org/ftp/python/$ver/python-$ver-amd64.exe" -OutFile $exe -UseBasicParsing
    $sig = Get-AuthenticodeSignature $exe
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Python Software Foundation') {
      "REFUSED: installer signature $($sig.Status) / $($sig.SignerCertificate.Subject)"; exit 5
    }
    "signature OK: $($sig.SignerCertificate.Subject -replace ',.*')"
    $p = Start-Process $exe -Wait -PassThru -ArgumentList @('/quiet', 'InstallAllUsers=0', "TargetDir=$root\py312",
      'PrependPath=0', 'Include_launcher=0', 'InstallLauncherAllUsers=0', 'AssociateFiles=0', 'Shortcuts=0',
      'Include_test=0', 'Include_doc=0', 'Include_tcltk=0')
    "installer exit $($p.ExitCode): " + (& $py --version)
  }
  'venv' {
    $log = "$root\logs\venv-setup.log"
    # A .bat file, not a cmd /c string: cmd strips the outer quotes of a /c string that starts with one.
    $bat = "$root\tmp\venv-setup.bat"
    Set-Content -Path $bat -Encoding ascii -Value @(
      '@echo off', "set TEMP=$root\tmp", "set TMP=$root\tmp", "set PIP_CACHE_DIR=$root\pip-cache",
      "echo start %DATE% %TIME% > $log",
      "if not exist $root\venv\Scripts\python.exe $py -m venv $root\venv >> $log 2>&1",
      "$venvPy -m pip install --upgrade pip >> $log 2>&1",
      "$venvPy -m pip install -r $repo\server\AIserver\requirements-cpu.txt pytest >> $log 2>&1",
      "if errorlevel 1 (echo VENV-FAILED >> $log) else (echo VENV-OK >> $log)")
    # WMI-created, so it outlives the ssh session (Start-Process children die with it); 16384 = BELOW_NORMAL.
    $si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ PriorityClass = [uint32]16384; ShowWindow = [uint16]0 }
    $r = Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{ CommandLine = "cmd.exe /c $bat"; CurrentDirectory = $root; ProcessStartupInformation = $si }
    "venv install started in background (pid $($r.ProcessId), rc $($r.ReturnValue), below-normal); log: $log"
  }
  'vcrt' {
    # The kiosk PC has NO Visual C++ 2015-2022 runtime (nothing in System32, no redistributable registered), so
    # OpenVINO fails with "DLL load failed ... _pyopenvino". Instead of a system-wide install on the live kiosk's
    # machine, deploy the runtime APP-LOCALLY (Microsoft's supported alternative) into OpenVINO's own libs folder, from
    # copies already inside C:\SafeWatch: Python's vcruntime140*.dll and the msvcp140 that numpy's wheel bundles.
    # Into the APPLICATION folder (py312: the venv's python.exe launches it, and Windows searches the app's own folder
    # for DLLs), so every package finds them (openvino needs msvcp140, onnxruntime also msvcp140_1). One matched,
    # Microsoft-signed 14.50 set, copied from the laptop's System32 into C:\SafeWatch\vcrt with
    # `node tools/dev-hosts.mjs push kiosk C:/Windows/System32/<dll> C:/SafeWatch/vcrt` (README).
    foreach ($f in Get-ChildItem "$root\vcrt" -Filter '*.dll') {
      $s = Get-AuthenticodeSignature $f.FullName
      if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch 'Microsoft') { "REFUSED $($f.Name): $($s.Status)"; exit 5 }
      Copy-Item $f.FullName "$root\py312\$($f.Name)" -Force
    }
    Get-ChildItem "$root\py312" -Filter '*140*.dll' | ForEach-Object { "{0,-20} v{1}" -f $_.Name, $_.VersionInfo.FileVersion }
  }
  'status' {
    "python: " + $(if (Test-Path $py) { & $py --version } else { 'missing' })
    "venv:   " + $(if (Test-Path $venvPy) { & $venvPy -c "import sys;print(sys.version.split()[0])" } else { 'missing' })
    if (Test-Path "$root\logs\venv-setup.log") { "venv log tail:"; Get-Content "$root\logs\venv-setup.log" -Tail 3 }
    "free RAM {0:N1} GB" -f ((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB / 1GB)
  }
}
