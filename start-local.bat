@echo off
cd /d "%~dp0"
start "" "http://localhost:8000/"
echo Dashboard laeuft auf http://localhost:8000  (Fenster offen lassen, zum Beenden schliessen)
py -m http.server 8000 || python -m http.server 8000
pause
