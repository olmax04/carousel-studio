# AGENTS.md

Форк OpenDesign (carousel-studio). Пакетный менеджер — pnpm (версия в `packageManager`), Node — из `.nvmrc`.

## Проверки

- Установка: `pnpm install`
- Typecheck: `pnpm typecheck` (сначала генерирует `src/server/render-bundle.generated.ts`, затем `tsc --noEmit`)
- Lint: `pnpm lint` (ESLint по `src` и `scripts`; предупреждения допустимы, ошибки — нет)
- Целевой тест (один файл), пример для `src/server/uploads.test.ts`:
  ```sh
  pnpm exec esbuild src/server/uploads.test.ts --bundle --platform=node --format=esm --outbase=src --outdir=.test-build --out-extension:.js=.mjs --loader:.css=empty --log-level=warning && node --test .test-build/server/uploads.test.mjs
  ```
  Для другого файла подставить его путь; выход лежит в `.test-build/<путь от src>/<имя>.test.mjs`.
- Полный сьют: `pnpm test` — список файлов задан в `package.json`; новый тестовый файл нужно добавить туда. Гоняется в CI, локально не запускать.
- Сборка: `pnpm build` — делает CI, вручную не запускать.

CI (`.github/workflows/ci.yml`, статус `CI`) на каждый push и PR: gitleaks, lint, typecheck, build, полный сьют.

## Ветки и коммиты

- `main` — прод, `dev` — интеграция. Прямой push в них запрещён.
- Ветка задачи от `dev`: `feat|fix|chore/<кратко>`, одна на задачу.
- Conventional commits (commitlint в хуке `commit-msg`); `pre-commit` — lint-staged и typecheck. Без `--no-verify`.
- PR в `dev`, слияние squash при зелёном `CI`. Релиз `dev` → `main` — PR с merge-коммитом.

## Деплой

Пока не определён.
