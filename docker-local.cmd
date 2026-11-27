@echo off
cd /d "%~dp0"
bun scripts/docker-env.ts
if errorlevel 1 exit /b 1
docker compose --env-file .data/docker.env up -d --build
if errorlevel 1 exit /b 1
docker compose --env-file .data/docker.env ps
echo MarkBot: http://127.0.0.1:3000

