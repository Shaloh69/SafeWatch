@echo off
REM RETIRED 2026-11-10 (R-30, user): "I dont want any dev servers on my laptop". The dev stack runs on three
REM other PCs; drive it from here with: node tools\dev-hosts.mjs  (see deploy\dev-hosts\README.md).
REM The old local stack below is kept for reference only and never runs: this guard exits first.
echo start.bat is retired: no dev servers on this laptop. Use: node tools\dev-hosts.mjs (deploy\dev-hosts\README.md)
exit /b 2

@echo off
setlocal enabledelayedexpansion

REM ============================================================
REM SafeWatch — local dev stack, one command.
REM
REM Brings up: MySQL (Docker, persistent named container), default
REM login accounts (seeded, idempotent), AIserver, APIserver, Admin
REM Console, Teacher Portal. Each service opens in its own console
REM window so its logs stay visible while it runs -- close a window
REM to stop that service.
REM
REM Safe to re-run: the MySQL container is reused if it already
REM exists, schema.sql uses CREATE TABLE IF NOT EXISTS, and seeding
REM skips any account that's already there.
REM ============================================================

set ROOT=%~dp0
REM Own dedicated name/port, deliberately not "safewatch-test-mysql" -- that
REM name/port has been used ad-hoc for disposable testing outside this
REM script and may be busy with something else. This container is this
REM script's own, independent of that.
set MYSQL_CONTAINER=safewatch-dev-mysql
set MYSQL_PORT=33062
set MYSQL_ROOT_PASSWORD=testpass123
set MYSQL_DB=safewatch
set AISERVER_PY=%ROOT%server\AIserver\.venv-test\Scripts\python.exe

echo ============================================================
echo  SafeWatch -- Local Dev Stack
echo ============================================================
echo.

REM --- Docker daemon reachable? ---------------------------------
docker info >nul 2>&1
if errorlevel 1 (
    echo ERROR: Docker doesn't seem to be running.
    echo Start Docker Desktop first, then re-run this script.
    pause
    exit /b 1
)

REM --- MySQL container: reuse if present, create if not ---------
REM Docker's own filter (exact-match regex), not `findstr` piping --
REM findstr against a piped `docker ps` line was found to misreport
REM existing containers as missing when run from inside a .bat (worked fine
REM interactively, failed inside the script -- a real, observed difference,
REM not a hypothetical one), which then made `docker run` fail on a name
REM conflict against a container that already existed.
for /f "delims=" %%i in ('docker ps -a -q -f "name=^%MYSQL_CONTAINER%$"') do set MYSQL_CID=%%i

if "%MYSQL_CID%"=="" (
    echo Creating MySQL container [%MYSQL_CONTAINER%]...
    docker run -d --name %MYSQL_CONTAINER% ^
        -p %MYSQL_PORT%:3306 ^
        -e MYSQL_ROOT_PASSWORD=%MYSQL_ROOT_PASSWORD% ^
        -e MYSQL_DATABASE=%MYSQL_DB% ^
        mysql:8.0 >nul
) else (
    echo Starting MySQL container [%MYSQL_CONTAINER%]...
    docker start %MYSQL_CONTAINER% >nul
)

echo Waiting for MySQL to accept connections...
REM A real authenticated query, not `mysqladmin ping` -- on a container's
REM FIRST boot, the official mysql image's entrypoint does an internal
REM restart cycle (bootstraps, applies MYSQL_ROOT_PASSWORD, restarts) and
REM `ping` can succeed WHILE that's still happening, before the root
REM password is actually usable -- observed directly (this exact loop
REM reported ready, then the schema-apply step immediately below it failed
REM with "Access denied for user 'root'@'localhost'"). A real `-uroot -p...`
REM query only succeeds once auth is genuinely ready, so retrying THAT
REM instead waits out the real thing, not a false-positive proxy for it.
set /a TRIES=0
:wait_mysql
docker exec %MYSQL_CONTAINER% mysql -uroot -p%MYSQL_ROOT_PASSWORD% -e "SELECT 1;" >nul 2>&1
if errorlevel 1 (
    set /a TRIES+=1
    if !TRIES! GEQ 30 (
        echo ERROR: MySQL did not become ready in time. Check "docker logs %MYSQL_CONTAINER%".
        pause
        exit /b 1
    )
    timeout /t 2 >nul
    goto wait_mysql
)
echo MySQL is ready.
echo.

REM --- Schema (idempotent -- CREATE TABLE IF NOT EXISTS) --------
echo Applying schema...
docker exec -i %MYSQL_CONTAINER% mysql -uroot -p%MYSQL_ROOT_PASSWORD% %MYSQL_DB% < "%ROOT%server\database\schema.sql"
if errorlevel 1 (
    echo ERROR: schema.sql failed to apply -- check the output above.
    pause
    exit /b 1
)
echo.

REM --- Default dev login accounts (idempotent) -------------------
echo Seeding default dev accounts...
if not exist "%ROOT%server\APIserver\node_modules" (
    echo   node_modules missing in APIserver -- running npm install first...
    call npm install --prefix "%ROOT%server\APIserver"
)
node "%ROOT%server\APIserver\scripts\seed-dev-data.js"
echo.

REM --- AIserver (FastAPI, Python) ---------------------------------
if not exist "%AISERVER_PY%" (
    echo WARNING: %AISERVER_PY% not found -- skipping AIserver.
    echo   Create the venv and install server\AIserver\requirements.txt first.
) else (
    echo Starting AIserver on http://localhost:8000 ...
    start "SafeWatch - AIserver" cmd /k "cd /d "%ROOT%server\AIserver" && "%AISERVER_PY%" -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload"
)

REM --- APIserver (Express, Node) -----------------------------------
if not exist "%ROOT%server\APIserver\node_modules" (
    call npm install --prefix "%ROOT%server\APIserver"
)
echo Starting APIserver on http://localhost:3001 ...
start "SafeWatch - APIserver" cmd /k "cd /d "%ROOT%server\APIserver" && npm run dev"

REM --- Admin Console (Next.js) --------------------------------------
if not exist "%ROOT%client\adminConsole\node_modules" (
    call npm install --prefix "%ROOT%client\adminConsole"
)
echo Starting Admin Console on http://localhost:3000 ...
start "SafeWatch - Admin Console" cmd /k "cd /d "%ROOT%client\adminConsole" && npm run dev"

REM --- Teacher Portal (Next.js) --------------------------------------
if not exist "%ROOT%client\teacherPortal\node_modules" (
    call npm install --prefix "%ROOT%client\teacherPortal"
)
echo Starting Teacher Portal on http://localhost:3002 ...
start "SafeWatch - Teacher Portal" cmd /k "cd /d "%ROOT%client\teacherPortal" && npm run dev"

echo.
echo ============================================================
echo  All services launching -- each has its own window with live
echo  logs. Give the frontends 10-20s to finish their first compile.
echo ============================================================
echo   Admin Console:   http://localhost:3000
echo   Teacher Portal:  http://localhost:3002
echo   APIserver API:   http://localhost:3001
echo   AIserver API:    http://localhost:8000
echo   MySQL:           127.0.0.1:%MYSQL_PORT%  (user root / %MYSQL_ROOT_PASSWORD%, db %MYSQL_DB%)
echo.
echo   Default admin login:    admin@safewatch.local   / password123
echo   Default teacher login:  teacher@safewatch.local / password123
echo.
echo   NOTE: no trained PPE model exists yet at
echo   server\AIserver\models\ppe.pt -- PPE detection endpoints will
echo   error until one is trained/copied there. Face recognition and
echo   everything else work without it.
echo ============================================================
pause
