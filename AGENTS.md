# AGENTS.md

Форк OpenDesign (carousel-studio). Пакетный менеджер — pnpm (версия в `packageManager`), Node — из `.nvmrc`.

## Проверки

- Установка: `pnpm install`
- Typecheck: `pnpm typecheck` (сначала генерирует `src/server/render-bundle.generated.ts`, затем `tsc --noEmit`)
- Lint: `pnpm lint` (ESLint по `src` и `scripts`; предупреждения допустимы, ошибки — нет)
- Целевой тест (один файл), пример для `src/server/uploads.test.ts`:
  ```sh
  pnpm exec esbuild src/server/uploads.test.ts --bundle --platform=node --format=esm --outbase=src --outdir=.test-build --out-extension:.js=.mjs --loader:.css=empty --external:playwright --external:playwright-core "--external:@aws-sdk/*" --external:sharp "--external:@anthropic-ai/sdk" --log-level=warning && node --test .test-build/server/uploads.test.mjs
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
- Шрифты холста — `@fontsource/<семейство>/<вес>.css` в `src/client/fonts.ts`; из каждого файла остаются только подмножества latin, latin-ext и cyrillic, каждое со своим `unicode-range` (`scripts/font-subsets.mjs`, подключён в `vite.config.ts` и `scripts/build-render.mjs`). Новое семейство — так же: импорт весового файла, не `latin-<вес>.css`.
- Конвейер каруселей (`src/server/carousel/`, маршруты в `routes.ts`): оффер (`offers`, фото — URL `/api/uploads/<key>`, языки — подмножество sk/ru/pl/en) → `POST /api/offers/{id}/generate` (202, фоновый промис в процессе; 409, пока идёт другая; 503 без `ANTHROPIC_API_KEY`; 400 при 0 или больше 20 фото) → генератор `CarouselGenerator` (в `ServerDeps.generator`, `main.ts` создаёт его только при заданном ключе; в тестах — фейк) возвращает план: обложка, пары галереи, фото CTA, тексты на каждый язык → `validatePlan` (индексы, повтор фото, все языки, непустые тексты; ошибка — генерация `failed`, без «починки») → на каждый язык новый дизайн из страниц темы и строка `carousels` (перед записью проверяется, что оффер и генерация ещё есть; при ошибке записи уже созданные дизайны удаляются) (draft → approved через `PUT /api/carousels/{id}`). Фото вписываются как `object-fit: cover` (`cover-fit.ts`, размеры через `sharp` с учётом EXIF, не больше 4 фото одновременно; генератору передаётся порядок слайдов темы), логотип — `contain`. Число пар галереи, которое просим у модели: `min(4, floor((фото − 1 − есть_фото_CTA) / 2))`. Предупреждения качества (`quality.ts`: числа не из оффера, превышение лимита символов, текст вне 80 px, выброшенные фото, число `alt_texts` не равно числу слайдов) хранятся в карусели и ничего не блокируют. При старте незавершённые генерации помечаются `failed`.
- Генератор на Claude (`carousel/claude.ts`): `@anthropic-ai/sdk`, `client.beta.messages.create` с бетами `server-side-fallback-2026-07-01` и `structured-outputs-2025-12-15` и `fallbacks: "default"` (при отказе модели API сам пробует запасную), structured output через `betaZodOutputFormat` (схема на `zod/v4`); план читается из последнего текстового блока после последнего блока `fallback` (`parse()` не годится: он берёт первый текст, то есть частичный ответ отказавшей модели), сначала проверяется `stop_reason` (`refusal`, `max_tokens`), `effort: "medium"`, системный промпт с `cache_control`, фото — base64 JPEG до 1024 px перед текстом. Модель — `CAROUSEL_MODEL` (по умолчанию `claude-sonnet-5-5`); повторы HTTP делает SDK (`maxRetries: 1`), таймаут запроса 600 с. Ошибки API отображаются по HTTP-статусу (401/403 → 503 «ключ отклонён»).
- Темы — данные, не код: дизайн с `is_template = 1`, страницы которого названы по роли `cover`, `gallery`, `cta` (регистр не важен; нужна хотя бы `cover`; страницы с другими названиями копируются без изменений сразу после обложки). Поля: текст — `headline`, `subline`, `price`, `cta_title`, `cta_button`, `contact`; изображения — `cover_photo`, `left_photo`, `right_photo`, `cta_photo`, `logo` (первый логотип бренд-кита оффера; без него объекты `logo` удаляются). Текстам темы ставить `maxLines`, держать их в 80 px от боковых краёв. Встроенная тема «Estate» (`theme-estate`, 1080×1350) вставляется `seedThemes` при старте, только если её нет, и потом не перезаписывается.
- Входа нет. Сервер слушает только `127.0.0.1` (`HOST`); первый middleware в `createServerApp` отвечает 403 на чужой Host (DNS rebinding) и на запись (не GET/HEAD/OPTIONS) с не-loopback Origin (CSRF). Только локально: публичный домен и открытие в сеть запрещены, пока не появится вход.

## Деплой

Пока не определён. Публичный домен — только после появления входа.
