@echo off
cd /d "%~dp0"
node prepare.cjs || (echo prepare failed & pause & exit /b 1)
docker-compose up -d --wait || (echo Docker is unavailable. Please start Docker Desktop and retry. & pause & exit /b 1)
cd runtime
if not exist node_modules\.bin\vite.cmd call npm install --registry=https://registry.npmjs.org --legacy-peer-deps --no-audit --no-fund
if errorlevel 1 (echo npm install failed & pause & exit /b 1)
set SERVER_HOST=127.0.0.1
set SERVER_PORT=8082
call node_modules\.bin\vite.cmd build || (echo vite build failed & pause & exit /b 1)
node -r ts-node/register/transpile-only -r tsconfig-paths/register server/main.ts
