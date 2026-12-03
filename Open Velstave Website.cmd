@echo off
rem Double-click to preview the Velstave website on this computer.
rem It builds the site if needed, opens it in Firefox (or your default browser)
rem and keeps running until you close this window.
title Velstave website preview
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is needed: install it from https://nodejs.org and try again. & pause & exit /b 1)
node scripts\website-preview.mjs %*
if errorlevel 1 pause
