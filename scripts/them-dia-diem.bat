@echo off
rem ============================================================
rem  Them dia diem vao SapaSense: tu dong add - commit - push
rem  Dat file nay trong thu muc scripts\ (canh add-place.mjs), roi double-click.
rem  Tuy chon (go sau ten file): --dry-run  --no-push  --no-git  --test  --yes  --no-pull
rem ============================================================
chcp 65001 >nul
setlocal
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua cai Node.js. Tai tai https://nodejs.org roi chay lai.
  goto :end
)
where git >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua cai Git. Tai tai https://git-scm.com roi chay lai.
  goto :end
)
if not exist "%~dp0add-place.mjs" (
  echo [LOI] Khong thay add-place.mjs canh file .bat nay. Hay dat ca hai file vao thu muc scripts\.
  goto :end
)

node "%~dp0add-place.mjs" %*

:end
echo.
pause
endlocal
