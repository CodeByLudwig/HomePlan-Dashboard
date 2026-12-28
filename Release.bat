@echo off
chcp 65001 >nul
title HomePlan Release
cd /d "%~dp0"
python release.py %*
pause
