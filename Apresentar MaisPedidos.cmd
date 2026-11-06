@echo off
chcp 65001 >nul
title MaisPedidos - Apresentacao
cd /d "%~dp0"

if exist "launcher\MaisPedidos.exe" (
  start "" "launcher\MaisPedidos.exe"
  exit /b 0
)

echo.
echo   Executavel nao encontrado. Iniciando pelo modo alternativo...
echo.
node "launcher\painel.mjs" %*
if errorlevel 1 (
  echo.
  echo   Nao foi possivel iniciar. Leia as mensagens acima.
  pause
)
