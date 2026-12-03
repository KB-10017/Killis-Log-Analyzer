@echo off
setlocal
title Killis Log Analyzer (Wi-Fi Host)
cd /d "%~dp0"

set "WEB_PORT=8000"
set "OLLAMA_PORT=11434"
set "LAN_IP="
set "PYTHON=python"
set "PYTHON_ARGS="

where python >nul 2>&1
if errorlevel 1 (
    where py >nul 2>&1
    if errorlevel 1 (
        echo ERROR: Python was not found. Install Python and try again.
        goto :failed
    )
    set "PYTHON=py"
    set "PYTHON_ARGS=-3"
)

where ollama >nul 2>&1
if errorlevel 1 (
    echo ERROR: Ollama was not found. Install Ollama and try again.
    goto :failed
)

for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$route=Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1; $ips=Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.AddressState -eq 'Preferred' -and $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' }; if ($route) { $ips=$ips | Where-Object { $_.InterfaceIndex -eq $route.InterfaceIndex } }; $ips | Select-Object -First 1 -ExpandProperty IPAddress" 2^>nul`) do set "LAN_IP=%%I"
set "OLLAMA_ORIGINS=http://localhost:%WEB_PORT%,http://127.0.0.1:%WEB_PORT%"
if defined LAN_IP set "OLLAMA_ORIGINS=%OLLAMA_ORIGINS%,http://%LAN_IP%:%WEB_PORT%"

call :check_port %OLLAMA_PORT%
if not errorlevel 1 (
    powershell -NoProfile -Command "$listeners=Get-NetTCPConnection -State Listen -LocalPort %OLLAMA_PORT% -ErrorAction SilentlyContinue; if ($listeners.LocalAddress -contains '0.0.0.0' -or $listeners.LocalAddress -contains '::' -or $listeners.LocalAddress -contains '%LAN_IP%') { exit 0 } else { exit 1 }" >nul 2>&1
    if errorlevel 1 (
        echo ERROR: Something is using port %OLLAMA_PORT%, but it is not listening for Wi-Fi devices.
        echo Close the existing Ollama instance and run this launcher again.
        goto :failed
    )
    echo Reusing Ollama already listening for LAN connections...
) else (
    echo Starting Ollama for LAN access...
    start "Ollama (LAN)" /min "%ComSpec%" /k "set OLLAMA_HOST=0.0.0.0:%OLLAMA_PORT%&&set OLLAMA_ORIGINS=%OLLAMA_ORIGINS%&&ollama serve"
)

powershell -NoProfile -Command "$deadline=(Get-Date).AddSeconds(45); do { try { $null=Invoke-RestMethod -Uri 'http://127.0.0.1:%OLLAMA_PORT%/api/tags' -TimeoutSec 2; exit 0 } catch { Start-Sleep -Seconds 1 } } while ((Get-Date) -lt $deadline); exit 1" >nul 2>&1
if errorlevel 1 (
    echo ERROR: Ollama did not become ready within 45 seconds.
    echo Check the Ollama window and try again.
    goto :failed
)

powershell -NoProfile -Command "$listeners=Get-NetTCPConnection -State Listen -LocalPort %OLLAMA_PORT% -ErrorAction SilentlyContinue; if ($listeners.LocalAddress -contains '0.0.0.0' -or $listeners.LocalAddress -contains '::' -or $listeners.LocalAddress -contains '%LAN_IP%') { exit 0 } else { exit 1 }" >nul 2>&1
if errorlevel 1 (
    echo ERROR: Ollama responded locally but is not listening for Wi-Fi connections.
    echo Close existing Ollama instances, then run this launcher again.
    goto :failed
)

if defined LAN_IP (
    powershell -NoProfile -Command "$origin='http://%LAN_IP%:%WEB_PORT%'; $headers=@{ Origin=$origin; 'Access-Control-Request-Method'='POST'; 'Access-Control-Request-Headers'='content-type' }; try { $r=Invoke-WebRequest -UseBasicParsing -Method Options -Uri 'http://127.0.0.1:%OLLAMA_PORT%/api/chat' -Headers $headers -TimeoutSec 5; if ($r.Headers['Access-Control-Allow-Origin'] -eq '*' -or $r.Headers['Access-Control-Allow-Origin'] -eq $origin) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
    if errorlevel 1 (
        echo ERROR: Ollama is reachable, but it does not allow browser requests from this Wi-Fi host.
        echo Close Ollama completely and run this launcher again to apply its LAN CORS setting.
        goto :failed
    )
)

call :check_port %WEB_PORT%
if not errorlevel 1 (
    powershell -NoProfile -Command "try { $r=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:%WEB_PORT%/index.html' -TimeoutSec 3; if ($r.StatusCode -eq 200 -and $r.Content.Contains('<title>Killis Log Analyzer</title>')) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
    if errorlevel 1 (
        echo ERROR: Port %WEB_PORT% is already in use by a different service.
        echo Close that service or change WEB_PORT in this launcher.
        goto :failed
    )
    echo Reusing the Killis Analyzer web server on port %WEB_PORT%...
) else (
    echo Starting the Killis Analyzer web server...
    start "Killis Analyzer Web Server" /min "%ComSpec%" /k ""%PYTHON%" %PYTHON_ARGS% "%~dp0serve_analyzer.py" 0.0.0.0 %WEB_PORT%"
)

powershell -NoProfile -Command "$deadline=(Get-Date).AddSeconds(30); do { try { $r=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:%WEB_PORT%/index.html' -TimeoutSec 2; if ($r.StatusCode -eq 200 -and $r.Content.Contains('<title>Killis Log Analyzer</title>')) { exit 0 } } catch { }; Start-Sleep -Seconds 1 } while ((Get-Date) -lt $deadline); exit 1" >nul 2>&1
if errorlevel 1 (
    echo ERROR: The analyzer web server did not become ready within 30 seconds.
    echo Check the web server window and try again.
    goto :failed
)

echo.
echo ====================================================
echo   Killis Log Analyzer is running!
echo   This PC:   http://localhost:%WEB_PORT%/index.html
if defined LAN_IP (
    echo   Wi-Fi:    http://%LAN_IP%:%WEB_PORT%/index.html
    echo   Ollama:   http://%LAN_IP%:%OLLAMA_PORT%
) else (
    echo   Wi-Fi IP not found. Connect to Wi-Fi and run again.
)
echo   Keep the Ollama and web server windows open.
echo   Allow Python and Ollama on Private networks if prompted.
echo ====================================================
start "" "http://localhost:%WEB_PORT%/index.html"
echo.
echo Press any key to close this launcher. The server windows will keep running.
pause >nul
exit /b 0

:check_port
powershell -NoProfile -Command "$client=New-Object System.Net.Sockets.TcpClient; try { $client.Connect('127.0.0.1',%~1); exit 0 } catch { exit 1 } finally { $client.Dispose() }" >nul 2>&1
exit /b %errorlevel%

:failed
echo.
pause
exit /b 1
