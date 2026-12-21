<img src="readme-banner.png" alt="OpenDesign preview" width="100%" />

# OpenDesign: The Open-Source Canva Alternative for SaaS

A design editor for creating professional social media graphics — LinkedIn posts, quote cards, announcements, and more. Zero cloud dependencies — runs locally on Node.js with SQLite; uploads go to a local folder or to Cloudflare R2.

Built with **Preact + Fabric.js + Tailwind CSS + Hono + SQLite**. Ships with a Figma-inspired dark editor UI, retina canvas rendering, and pre-built LinkedIn post templates.

## What Is It?

OpenDesign is a production-ready graphic design editor. Think of it as an open-source Canva alternative — a visual design tool you can self-host, customize, and embed in any SaaS product.

Unlike Canva or Adobe Express, this runs entirely on your own infrastructure. No subscriptions, no watermarks, no vendor lock-in. Create pixel-perfect social media graphics with professional typography and export at 2x resolution.

## Features

- **Template fields** — name any text or image object, then fill it from data or an agent over the API; one name can drive several objects and pages at once
- **Variables inside text** — write `{{name}}` in a sentence and fill only that part; the value keeps the variable's colour and weight
- **Shrink to fit** — a text can shrink so a longer value stays on the lines the layout has room for
- **Your own templates** — mark any design as a template and start new designs from it, every page included
- **Fabric.js canvas** — full object manipulation with retina/HiDPI rendering (2x device pixel ratio)
- **Pre-built templates** — LinkedIn-optimized: Quote Card, Stats Highlight, Announcement, Tips List, Profile Card, Minimal Text
- **10 Google Fonts** — Inter (up to Black, 900), Playfair Display, Montserrat, Poppins, Roboto, Open Sans, Lora, Raleway, Source Sans Pro, Merriweather
- **Custom fonts** — click **Import font from computer…** in a text or brand-kit font selector to upload TTF, OTF, WOFF or WOFF2 files (up to 10 MB). Fonts are saved with the app, load before the canvas renders, and travel with exported brand kits.
- **Text editing** — font family, size, weight, alignment, color, line height, letter spacing
- **Shapes** — rectangles, circles, triangles, lines with fill, stroke, border radius
- **Image uploads** — drag or choose images to place them on the canvas. Reuse saved images from Uploads in any design.
- **Split into layers** — select an image and click **Split into layers**: the background and each element (product, text, logo) come back as separate images in their original places, ready to move, swap or delete. Uses Gemini Nano Banana 3 through OpenRouter, so it needs an `OPENROUTER_API_KEY`
- **Brand kits** — save a palette, a heading/body font pair and your logos, then apply them to any design in one click. Brand swatches appear wherever you pick a color. Kits export and import as plain JSON, so a kit moves between installs or over to a client instead of being stranded in one account
- **Backgrounds** — solid colors, gradients, uploaded images
- **Canvas sizes** — LinkedIn Square (1080x1080), LinkedIn Carousel (1080x1350), LinkedIn Landscape (1200x627), LinkedIn Portrait (1200x1500), Instagram Story (1080x1920)
- **Undo/Redo** — full history with keyboard shortcuts (Cmd+Z / Cmd+Shift+Z)
- **Carousel PDF export**: every page in one multi-page PDF, the only format LinkedIn accepts for a swipeable carousel
- **2x PNG export**: this page or every page, at exactly 2x the design size on any display
- **Auto-save** — designs persist to SQLite with debounced saves
- **Dual-mode UI** — human-optimized + AI-agent-optimized (`?agent=true`)

## Carousels

A swipeable carousel on LinkedIn is a **document post**. LinkedIn's own help pages
document the format (PDF, DOC/DOCX or PPT/PPTX, up to 300 pages and 100 MB), and the
short-lived native multi-image carousel it shipped in 2022 was removed in June 2023,
with existing carousel posts deleted that December. Uploading a document is the way.

OpenDesign builds one end to end: add a page per slide, then **Export → Carousel PDF**
writes them all into a single file, in canvas order, at the slide's own aspect ratio.
Upload that PDF to LinkedIn as a document.

Format and limits per [LinkedIn Help: upload and share documents](https://www.linkedin.com/help/linkedin/answer/a518909).
Note that *Carousel Ads* is a separate paid ads product, unrelated to this.

Use the **LinkedIn Carousel** canvas size (1080x1350, 4:5). It takes up the most room
on a phone screen. Exports are assembled in the browser, so nothing leaves the machine.

## Запуск

### Docker (основной способ)

Нужен Docker с Compose (Docker Desktop). Из корня репозитория:

```bash
docker compose up -d --build   # собрать образы и поднять приложение в фоне
```

Редактор и API — на `http://localhost:8787` (production-сборка). Поднимаются два контейнера: `app` (сервер и редактор) и `renderer` (headless Chromium под `playwright run-server`, рендер PNG). `app` подключается к `renderer` по WebSocket (`PLAYWRIGHT_WS_ENDPOINT=ws://renderer:3000/`) через внутреннюю сеть `render`: у `renderer` нет опубликованных портов и нет выхода в интернет. Если `renderer` остановлен, рендер отвечает 503, остальное работает; после `docker compose start renderer` рендер снова доступен без перезапуска `app`. Контейнеры перезапускаются сами, пока их не остановить.

```bash
docker compose ps               # статус, включая healthcheck
docker compose logs -f          # логи
docker compose down             # остановить; данные остаются
docker compose down -v          # остановить и стереть все данные
```

Дизайны (SQLite) и загрузки лежат в Docker-томе `data` (внутри контейнера — `/data`), поэтому переживают перезапуск и пересборку. Ключи из `.env` (если файл есть) подхватываются автоматически; `HOST`, `PORT`, `DATABASE_PATH`, `UPLOADS_DIR` и `PLAYWRIGHT_WS_ENDPOINT` задаёт `compose.yaml`. Порт открыт только на `127.0.0.1` хоста.

### Локально без Docker

Нужны Node.js 24 (см. `.nvmrc`) и pnpm.

```bash
pnpm install
pnpm exec playwright install chromium   # для серверного рендера PNG (без PLAYWRIGHT_WS_ENDPOINT Chromium запускается локально)
cp .env.example .env                    # необязательно: все ключи имеют значения по умолчанию
pnpm dev
```

`pnpm dev` поднимает Vite на `http://localhost:5173` и API на `http://127.0.0.1:8787` (Vite проксирует `/api`).
Дизайны хранятся в SQLite-файле `./data.db`, загрузки — в папке `./uploads`.

Сборка и запуск собранного сервера (он же раздаёт `dist/`):

```bash
pnpm build
pnpm start     # http://127.0.0.1:8787
```

Входа в приложение пока нет, поэтому сервер слушает только `127.0.0.1`. Не открывайте его в сеть и не ставьте на публичный домен, пока не появится вход.

Настройки — в `.env` (см. `.env.example`):

- `STORAGE_DRIVER=r2` и `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` — хранить загрузки в Cloudflare R2 (через S3 API) вместо локальной папки.
- `OPENROUTER_API_KEY` — ключ [OpenRouter](https://openrouter.ai/keys) для **Split into layers** и AI-элементов.

### Карусели для VIDORO

1. Скопируйте `.env.example` в `.env` и задайте:
   - `VIDORO_API_URL=https://api.vidoro.net/api/v1` — каталог объектов, доступный на чтение без токена.
   - `VIDORO_ORGANIZATION_ID` — UUID организации, если показывать нужно только её объекты. Без него подключается весь публичный каталог.
   - `ANTHROPIC_API_KEY` — серверный ключ для генерации текста и плана слайдов. Без него импорт работает, генерация — нет. Ключ не добавляйте в Git.
2. Запустите `docker compose up -d --build` и откройте [Карусели](http://127.0.0.1:8787/offers). Для локальной разработки с Node и установленным Chromium: `pnpm dev`, затем [Карусели](http://localhost:5173/offers).
3. Нажмите **Выбрать из VIDORO**, найдите объект, выберите **VIDORO · Night** или **VIDORO · Light** и импортируйте. Если часть фотографий не загрузилась, можно повторить скачивание перед открытием оффера. Повторный импорт обновляет тот же оффер и сохраняет выбранную тему и языки.
4. Проверьте фото, языки и контакты. Сохраните изменения, сгенерируйте, проверьте слайды и подписи, затем утвердите карусель и скачайте ZIP. В архиве: JPEG 1080×1350, подпись, хэштеги и alt-тексты.

По публичным обложкам [@rocsglobal.sk](https://www.instagram.com/rocsglobal.sk/) добавлены две фирменные темы: **ROCS Global · Signature** (крупный заголовок на фото, золотой акцент) и **ROCS Global · Offer** (фото с отдельным светлым блоком цены). Они не меняют тему по умолчанию для остальных клиентов VIDORO. Дополнительные редакционные темы: **VIDORO · Limestone** (светлая журнальная вёрстка) и **VIDORO · Obsidian** (тёмная обложка с фотографией во весь кадр). Все темы редактируются в Studio; обновление приложения не перезаписывает правки. Приложение пока без входа: оставляйте его на localhost. Встраивание в страницу офферов VIDORO — отдельный этап после проверки работы генератора.

### Публикация в Instagram

Утверждённую карусель (утверждены слайды и подпись языка) можно опубликовать в Instagram напрямую через Meta Graph API — сразу или в заданное время. Пост публичный: проверяйте сначала на тестовом аккаунте.

1. Нужен профессиональный аккаунт Instagram, приложение Meta с правом `instagram_content_publish` и долгоживущий токен. В `.env`: `IG_USER_ID` (числовой id аккаунта), `IG_ACCESS_TOKEN`, при необходимости `GRAPH_API_VERSION` (по умолчанию `v27.0`) и `GRAPH_API_HOST` (`graph.facebook.com` или `graph.instagram.com`).
2. Meta скачивает слайды по публичному HTTPS, поэтому нужен Cloudflare R2 с публичным доменом: `PUBLIC_MEDIA_BASE_URL=https://…` и либо `STORAGE_DRIVER=r2`, либо отдельный `R2_PUBLISH_BUCKET` с ключами R2. Слайды кладутся в `publish/<карусель>/<NN>.jpg` и удаляются после публикации.
3. Перезапустите сервер; в логе появится строка `Instagram: account …`. Чего не хватает, видно в панели публикации и в ответе 503.

Запланированные публикации выполняет сам сервер (проверка раз в минуту): в назначенное время он должен работать, иначе пост выйдет после следующего запуска. Если сервер остановился посреди публикации, после запуска он не публикует пост повторно, а спрашивает Graph API, вышел ли он. Ограничения Instagram: 2–20 слайдов, подпись с хэштегами до 2200 символов, не больше 30 хэштегов, лимит публикаций через API за 24 часа (проверяется перед публикацией). Alt-тексты слайдов передаются как `alt_text` каждого изображения.

### Agent Mode (for coding assistants)

Append `?agent=true` to the URL:

```
http://localhost:5178/?agent=true
```

This activates an agent-friendly UI with:
- Explicit buttons always visible (no hover-to-reveal)
- Large click targets for reliable browser automation
- All controls accessible without drag interactions
- Semantic labels for AI navigation

### Using with Claude Code

Claude Code can interact with the design editor through the REST API:

```bash
# Create a new design
curl -X POST http://localhost:8787/api/designs \
  -H "Content-Type: application/json" \
  -d '{"name": "Q1 Results", "width": 1080, "height": 1080}'

# Load a template
curl http://localhost:8787/api/templates/1

# Update design with canvas JSON
curl -X PUT http://localhost:8787/api/designs/1 \
  -H "Content-Type: application/json" \
  -d '{"canvas_json": "{...}"}'
```

AI assistants with browser access can also use it to visually interact with the editor — navigate, click templates, edit text, and export PNGs.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Frontend** | Preact, TypeScript, Tailwind CSS v4, Vite |
| **Canvas** | Fabric.js v6 (retina rendering, object manipulation) |
| **Backend** | Hono, Node.js |
| **Database** | SQLite (`node:sqlite`) |
| **Uploads** | Local folder or Cloudflare R2 (S3 API) |
| **Server render** | Playwright (headless Chromium) |
| **Fonts** | Google Fonts (WebFontLoader) |
| **Icons** | Lucide |

### Prerequisites

- Node.js 24+
- pnpm (or npm/yarn)

## Architecture

```
schema.sql      — SQLite schema (designs, templates, pages)
demo/seed.sql   — Sample designs for a demo workspace
src/
  server/
    main.ts     — Node entry: config from env, DB, storage, renderer, HTTP server
    app.ts      — Hono REST API (designs CRUD, templates, fields, uploads, render)
    config.ts   — Environment settings (.env.example)
    db.ts       — SQLite (node:sqlite): schema on start, query/get/run
    storage/    — Uploads storage: local folder or Cloudflare R2
    render/     — PNG renderer: headless Chromium via Playwright (local launch, or a remote `playwright run-server` from PLAYWRIGHT_WS_ENDPOINT)
    render-design.ts — GET /api/designs/:id/render
    fields.ts   — Template fields: read the fill schema, substitute values
    uploads.ts  — Image, font and element uploads in storage
    seed-templates.ts — Starter templates, inserted on server start
  client/
    app.tsx           — Root component
    fonts.ts          — Bundled canvas fonts
    context.tsx       — Editor context + canvas size presets
    hooks/
      use-canvas.ts   — Fabric.js state, undo/redo, zoom, export
      use-designs.ts  — Designs CRUD + auto-save + template loading
    components/
      editor.tsx        — Main layout (toolbar + sidebars + canvas)
      home.tsx          — Home screen: templates and recent designs
      canvas-area.tsx   — Scrollable area holding every page's canvas
      page-canvas.tsx   — One page's Fabric.js canvas
      pages-bar.tsx     — Add, rename, duplicate and delete pages
      toolbar.tsx       — Size picker, undo/redo, zoom, export, save
      left-sidebar.tsx  — Templates, text, shapes, images, backgrounds
      right-sidebar.tsx — Properties panel (context-aware per selection)
      template-card.tsx — Template thumbnail in gallery
      design-list.tsx   — Saved designs list with rename/delete
```

### Data Model

```sql
designs   (id, name, canvas_json, width, height, thumbnail_url, created_at, updated_at)
templates (id, name, category, canvas_json, width, height, thumbnail_url, sort_order)
```

### API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/designs` | List all designs |
| POST | `/api/designs` | Create a design |
| GET | `/api/designs/:id` | Get a design |
| PUT | `/api/designs/:id` | Update a design |
| DELETE | `/api/designs/:id` | Delete a design |
| GET | `/api/designs/:id/fields` | List the design's fillable fields |
| POST | `/api/designs/:id/fill` | Fill those fields with values |
| GET | `/api/designs/:id/render` | Render a page to PNG (headless Chromium) |
| GET | `/api/templates` | List all templates |
| GET | `/api/templates/:id` | Get a template |
| GET | `/api/uploads` | List saved images. Pass the returned cursor to load the next page. |
| POST | `/api/uploads` | Upload an image file |
| GET | `/api/uploads/:filename` | Serve an uploaded image or font |
| GET | `/api/fonts` | List imported fonts |
| POST | `/api/fonts` | Import a font file (multipart `file`, up to 10 MB) |

## Template Fields

Design something once, then produce as many variants of it as you have rows of
data — without anything on the outside having to understand canvas JSON.

Select a text or image object in the editor and give it a **Field name** in the
properties panel. That object is now a fill slot:

```bash
curl localhost:8787/api/designs/$ID/fields
```

```json
[
  { "name": "headline", "type": "text",  "value": "Your inspiring quote goes here", "page_ids": ["p1"] },
  { "name": "logo",     "type": "image", "value": "https://.../old.png",            "page_ids": ["p1", "p2"] }
]
```

Fill it. Text fields take a string (numbers are accepted and stringified),
image fields take a URL:

```bash
curl -X POST localhost:8787/api/designs/$ID/fill \
  -H 'content-type: application/json' \
  -d '{"values": {"headline": "Q3 revenue up 40%", "logo": "https://.../new.png"}}'
```

The response carries the filled pages plus `filled` and `unmatched`, so a name
that matches nothing is reported rather than failing the request. The stored
design is left alone — add `"save": true` (and optionally `"name"`) to persist
the result as a new design instead.

### Variables inside a text

A field can also be part of a sentence. Write `{{name}}` in any text and `name`
becomes a field: "for `{{to_label}}` since `{{since}}`". Style the variable the
way the value should look. The value takes that style and the rest of the
sentence keeps its own, so a blue `{{to_label}}` fills blue with grey words
around it. A whole-object field follows the same rule: its new text takes the
style of the old text's first character.

### Shrink to fit

Set **Shrink to fit** on a text (`maxLines` in the JSON) and a longer value
shrinks to stay on that many lines instead of wrapping into the next element.
It never goes below 40% of the designed size, and grows back when the value is
short again.

### Your own templates

Tick **Template** in the toolbar and the design is offered under "Start from a
template", ahead of the starters. Starting from it copies every page with its
fields; the copy is an ordinary design.

### How far this scales today

`save: true` writes a **new editable design**, not a rendered image, because
there is no server-side rasterizer. That makes it the right tool for a handful
of variants — an agent fills a card, opens it, exports it — and the wrong one
for a spreadsheet:

- Each saved variant is a row in `designs`, and `GET /api/designs` returns every
  row with its full `canvas_json` and no pagination. A three-object card is
  ~2.5 KB serialised; a branded design with an image is 10-40 KB. A few hundred
  variants turn the gallery response into megabytes.
- So a few hundred saved variants give you a few hundred gallery entries, not a
  few hundred finished graphics.

For real bulk output, drive `fill` without `save` and rasterize in the browser —
the canvas is already there, and that loop is the missing piece rather than a
server-side renderer. Until it exists, treat `save: true` as a small-N
convenience.

Worth knowing:

- A field name may repeat. One `logo` across five pages fills all five, which is
  what you want for a carousel.
- What gets written depends on the object, not the declared type: text objects
  take `text`, image objects take `src`.
- A replacement image keeps the original object's box, so a different aspect
  ratio will be stretched. Size the slot for the images you intend to feed it.
- Only text and image objects can be fields. Naming a shape does nothing.
- PNG and PDF exports in the editor are made in the browser. The server can
  render one page to PNG with `GET /api/designs/:id/render` (headless Chromium).

## Community & Contributions

Contributions are welcome — open an issue or submit a PR.

## License

MIT

### Carousel Studio внутри оффера VIDORO (локальная проверка)

CRM в dev на `http://localhost:3000` может открыть Studio внутри карточки выбранного оффера. Задайте в Studio `VIDORO_CRM_EMBED_ORIGIN=http://localhost:3000`; в CRM задайте `NEXT_PUBLIC_LOCAL_CAROUSEL_STUDIO_URL=http://127.0.0.1:8787` (Docker) или `http://127.0.0.1:5173` (Vite с `--host 127.0.0.1`). В обычной конфигурации Studio не встраивается никуда. Встраивание по `localhost`/ `127.0.0.1` не является авторизацией для общей выкладки: держите оба сервиса локально.

Ссылка из CRM несёт только публичный код, например `/offers/new?vidoro=HAL-014`. Studio показывает точный объект и ничего не импортирует, пока оператор не подтвердит действие. Из редактора есть возврат к этому офферу после сохранения слайдов.
