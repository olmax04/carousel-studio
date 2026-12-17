# AGENTS.md

Форк OpenDesign (carousel-studio). Пакетный менеджер — pnpm (версия в `packageManager`), Node — из `.nvmrc`.

## Проверки

- Установка: `pnpm install`
- Typecheck: `pnpm typecheck` (сначала генерирует `src/server/render-bundle.generated.ts`, затем `tsc --noEmit`)
- Lint: `pnpm lint` (ESLint по `src` и `scripts`; предупреждения допустимы, ошибки — нет)
- Целевой тест (один файл), пример для `src/server/uploads.test.ts`:
  ```sh
  pnpm exec esbuild src/server/uploads.test.ts --bundle --platform=node --format=esm --outbase=src --outdir=.test-build --out-extension:.js=.mjs --loader:.css=empty --external:playwright --external:playwright-core "--external:@aws-sdk/*" --log-level=warning && node --test .test-build/server/uploads.test.mjs
  ```
  Для другого файла подставить его путь; выход лежит в `.test-build/<путь от src>/<имя>.test.mjs`.
- Полный сьют: `pnpm test` — список файлов задан в `package.json`; новый тестовый файл нужно добавить туда. Гоняется в CI, локально не запускать.
- Сборка: `pnpm build` — делает CI, вручную не запускать. Собирает клиент в `dist/` и сервер в `dist-server/main.mjs` (esbuild, зависимости из `node_modules` не бандлятся).
- Docker: `docker compose up -d --build` — всё приложение (production-сборка) на `http://localhost:8787`, два сервиса в `compose.yaml`: `app` (образ из `Dockerfile`, без Chromium; внутри `HOST=0.0.0.0`, порт опубликован только на `127.0.0.1` хоста; данные в томе `data`, `/data`) и `renderer` (`node:24-bookworm-slim` + `playwright` и только chromium headless shell, `playwright run-server` на порту 3000, пользователь `node`, без опубликованных портов, только во внутренней сети `render` без выхода в интернет). `app` ходит в него по `PLAYWRIGHT_WS_ENDPOINT=ws://renderer:3000/`. Логи `docker compose logs -f`, остановка `docker compose down` (данные остаются), `docker compose down -v` — стереть данные.
- Запуск: `pnpm dev` (Vite + API через `node --watch-path=src --import tsx`, `.env` грузит `scripts/load-env.mjs`, порт API 8787), `pnpm start` (собранный сервер, раздаёт и `dist/`). Для серверного рендера один раз: `pnpm exec playwright install chromium`.

CI (`.github/workflows/ci.yml`, статус `CI`) на каждый push и PR: gitleaks, lint, typecheck, build, полный сьют.

## Ветки и коммиты

- `main` — прод, `dev` — интеграция. Прямой push в них запрещён.
- Ветка задачи от `dev`: `feat|fix|chore/<кратко>`, одна на задачу.
- Conventional commits (commitlint в хуке `commit-msg`); `pre-commit` — lint-staged и typecheck. Без `--no-verify`.
- PR в `dev`, слияние squash при зелёном `CI`. Релиз `dev` → `main` — PR с merge-коммитом.

## Архитектура

- Node 24 + Hono. `src/server/main.ts` — точка входа: читает env (`config.ts`, ключи в `.env.example`), открывает SQLite, сидирует шаблоны, поднимает `@hono/node-server`. Все маршруты — в `createServerApp(deps)` (`src/server/app.ts`); зависимости передаются явно: `{ db, storage, renderer, config }`, глобального состояния нет. Тесты маршрутов собирают приложение с in-memory SQLite, локальным хранилищем во временной папке и фейковым рендерером.
- БД — `node:sqlite` (`src/server/db.ts`): `schema.sql` из корня репозитория применяется при каждом старте (все `IF NOT EXISTS`), `PRAGMA foreign_keys = ON`, WAL для файла. API: `query/get/run`, `get` на промахе — `undefined`. Сервер запускается из корня репозитория.
- Хранилище загрузок — интерфейс `Storage` (`src/server/storage/`), драйвер по `STORAGE_DRIVER`: `local` (папка `UPLOADS_DIR`, метаданные в `@meta/<key>.json`) или `r2` (Cloudflare R2 через `@aws-sdk/client-s3`, метаданные в user metadata, percent-encoded). Листинг — по возрастанию ключа.
- Рендер PNG — интерфейс `Renderer` (`src/server/render/`), реализация на Playwright: один общий Chromium, новый контекст на рендер. Два режима по `PLAYWRIGHT_WS_ENDPOINT` (`config.renderer.wsEndpoint`, только `ws:`/`wss:`): пусто — `chromium.launch()` локально (`pnpm dev`); задан — `chromium.connect()` к `playwright run-server` с таймаутом 10 с (Docker: сервис `renderer`). Chromium не запустился, endpoint недоступен или рендер не уложился в 30 с (браузер тогда сбрасывается) — `RendererUnavailableError`, маршрут отвечает 503 с её текстом; при обрыве соединения следующий рендер подключается заново. Endpoint в логах и ошибках печатается без логина, пароля и query (`redactEndpoint`). Готовые PNG кешируются в памяти (LRU, 50 записей по sha256 HTML).
- Версии Playwright спарены: клиент и `run-server` обязаны совпадать точно. `playwright` в `package.json` закреплён без `^` и совпадает с `PLAYWRIGHT_VERSION` сервиса `renderer` в `compose.yaml`; Dependabot его не обновляет — поднимать вручную, оба места одним коммитом.
- Входа нет. Сервер слушает только `127.0.0.1` (`HOST`); первый middleware в `createServerApp` отвечает 403 на чужой Host (DNS rebinding) и на запись (не GET/HEAD/OPTIONS) с не-loopback Origin (CSRF). Только локально: публичный домен и открытие в сеть запрещены, пока не появится вход.

## Деплой

Пока не определён. Публичный домен — только после появления входа.
