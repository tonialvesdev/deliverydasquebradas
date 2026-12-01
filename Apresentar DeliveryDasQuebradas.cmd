@echo off
chcp 65001 >nul
title Delivery das Quebradas - Apresentacao
cd /d "%~dp0"

if exist "launcher\DeliveryDasQuebradas.exe" (
  start "" "launcher\DeliveryDasQuebradas.exe"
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
