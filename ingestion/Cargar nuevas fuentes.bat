@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONIOENCODING=utf-8

echo ============================================
echo   CARGAR NUEVAS FUENTES A DESGRABES ULA
echo ============================================
echo.
echo Copia los archivos nuevos (PDF/PPTX/DOCX) en la
echo carpeta "pdfs" ANTES de continuar.
echo.
echo Indica la materia y el ano de los archivos nuevos.
echo (Si solo presionas Enter, usa los valores por defecto.)
echo.

set "MATERIA=Obstetricia y Ginecología"
set "ANIO=4to"
set /p "MATERIA=Materia [%MATERIA%]: "
set /p "ANIO=Ano [%ANIO%]: "

echo.
echo [1/2] Registrando archivos nuevos como: %MATERIA% - %ANIO%
".venv\Scripts\python.exe" append_manifest.py --course "%MATERIA%" --year "%ANIO%"

echo.
echo [2/2] Cargando a la base de datos (puede tardar unos minutos)...
".venv\Scripts\python.exe" -u ingest.py

echo.
echo ============================================
echo   LISTO. Ya puedes cerrar esta ventana.
echo ============================================
pause
