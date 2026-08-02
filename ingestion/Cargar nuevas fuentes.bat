@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONIOENCODING=utf-8

echo ============================================
echo   CARGAR NUEVAS FUENTES A DESGRABES ULA
echo ============================================
echo.
echo Asegurate de haber copiado los PDF/PPTX/DOCX
echo nuevos en la carpeta "pdfs" antes de continuar.
echo.
pause

echo.
echo [1/2] Registrando archivos nuevos...
".venv\Scripts\python.exe" append_manifest.py

echo.
echo [2/2] Cargando a la base de datos (esto puede tardar unos minutos)...
".venv\Scripts\python.exe" -u ingest.py

echo.
echo ============================================
echo   LISTO. Ya puedes cerrar esta ventana.
echo ============================================
pause
