@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
if exist ".venv\Scripts\python.exe" goto install
where py >nul 2>nul
if errorlevel 1 (
  python -m venv .venv
) else (
  py -3 -m venv .venv
)
if errorlevel 1 goto failed
:install
set "PY=.venv\Scripts\python.exe"
"%PY%" -c "import sys;sys.exit(sys.version_info < (3,11))"
if errorlevel 1 goto failed
"%PY%" -c "import importlib.metadata as m; assert all(m.version(n)==v for n,v in (s.strip().split('==') for s in open('requirements.txt') if s.strip()))" >nul 2>nul
if errorlevel 1 (
  "%PY%" -m pip --version >nul 2>nul
  if errorlevel 1 (
    echo Restoring pip in the JustOnce virtual environment...
    "%PY%" -m ensurepip --default-pip
    if errorlevel 1 goto failed
  )
  echo Installing JustOnce dependencies...
  "%PY%" -m pip install --only-binary=:all: --disable-pip-version-check -r requirements.txt
  if errorlevel 1 (
    choice /C YN /M "Retry using Tsinghua University's PyPI mirror"
    if errorlevel 2 goto failed
    if not errorlevel 1 goto failed
    "%PY%" -m pip install --only-binary=:all: --disable-pip-version-check -i https://pypi.tuna.tsinghua.edu.cn/simple -r requirements.txt
    if errorlevel 1 goto failed
  )
)
"%PY%" -B -X utf8 -c "import docx,openpyxl,lxml.etree,PIL.Image,pymupdf"
if errorlevel 1 goto failed
if /i "%~1"=="--check" exit /b 0
"%PY%" -B -X utf8 -u server.py --open
if not errorlevel 1 exit /b 0
:failed
echo Check Python 3.11+, network access, write permission and port 8767. See README.md.
pause
exit /b 1

