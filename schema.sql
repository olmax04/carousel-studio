CREATE TABLE IF NOT EXISTS designs (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  name TEXT DEFAULT 'Untitled Design',
  canvas_json TEXT DEFAULT '{}',
  width INTEGER DEFAULT 1080,
  height INTEGER DEFAULT 1080,
  thumbnail_url TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  -- 1: offered under "Start from a template", next to the starter templates.
  is_template INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  canvas_json TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  thumbnail_url TEXT,
  sort_order INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  design_id TEXT NOT NULL,
  title TEXT DEFAULT 'Page 1',
  canvas_json TEXT DEFAULT '{}',
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (design_id) REFERENCES designs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pages_design ON pages(design_id);

CREATE INDEX IF NOT EXISTS idx_templates_category ON templates(category);

CREATE TABLE IF NOT EXISTS brand_kits (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  name TEXT NOT NULL DEFAULT 'My Brand',
  -- JSON arrays/objects, kept as TEXT so the whole kit round-trips through
  -- export/import as one portable blob.
  colors TEXT NOT NULL DEFAULT '[]',
  heading_font TEXT NOT NULL DEFAULT 'Montserrat',
  body_font TEXT NOT NULL DEFAULT 'Inter',
  logos TEXT NOT NULL DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Carousel pipeline: an offer (one property) → a generation (one Claude run) →
-- one carousel per language, each a design of its own.
CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  kind TEXT NOT NULL DEFAULT 'sale',
  title TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  price REAL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  area_m2 REAL,
  rooms INTEGER,
  floor TEXT,
  -- JSON arrays, like brand_kits. photos: /api/uploads/<key> URLs in the user's order;
  -- languages: a subset of sk, ru, pl, en.
  features TEXT NOT NULL DEFAULT '[]',
  description TEXT NOT NULL DEFAULT '',
  cta TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  photos TEXT NOT NULL DEFAULT '[]',
  languages TEXT NOT NULL DEFAULT '[]',
  -- A template design used as the theme; checked when written and when generating.
  theme_design_id TEXT NOT NULL,
  brand_kit_id TEXT,
  -- Slide format, '4:5' (1080×1350) or '3:4' (1080×1440).
  format TEXT NOT NULL DEFAULT '4:5',
  -- 1: one wide photo runs across consecutive slides.
  seamless INTEGER NOT NULL DEFAULT 0,
  -- Free-form directions for Claude, used when it writes the texts.
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS generations (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  offer_id TEXT NOT NULL,
  -- queued | running | done | failed
  status TEXT NOT NULL DEFAULT 'queued',
  error TEXT,
  -- The validated plan (photo choice and texts), JSON.
  plan TEXT,
  model TEXT,
  -- The step it ran for (photos | texts | slides | caption); NULL for a whole-offer generation.
  step TEXT,
  -- The language of a per-language step.
  language TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  finished_at TEXT,
  FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_generations_offer ON generations(offer_id);

CREATE TABLE IF NOT EXISTS carousels (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  offer_id TEXT NOT NULL,
  generation_id TEXT NOT NULL,
  language TEXT NOT NULL,
  -- Deleting the offer keeps the design; deleting the design drops the carousel.
  design_id TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  -- JSON arrays
  hashtags TEXT NOT NULL DEFAULT '[]',
  alt_texts TEXT NOT NULL DEFAULT '[]',
  warnings TEXT NOT NULL DEFAULT '[]',
  -- draft | approved
  status TEXT NOT NULL DEFAULT 'draft',
  approved_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE CASCADE,
  FOREIGN KEY (generation_id) REFERENCES generations(id) ON DELETE CASCADE,
  FOREIGN KEY (design_id) REFERENCES designs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_carousels_offer ON carousels(offer_id);
CREATE INDEX IF NOT EXISTS idx_carousels_generation ON carousels(generation_id);
CREATE INDEX IF NOT EXISTS idx_carousels_design ON carousels(design_id);

-- VIDORO CRM objects imported as offers (POST /api/vidoro/objects/{id}/import):
-- importing the same object again refreshes its offer instead of adding one.
CREATE TABLE IF NOT EXISTS vidoro_imports (
  vidoro_id TEXT PRIMARY KEY,
  offer_id TEXT NOT NULL UNIQUE,
  -- JSON: the VIDORO photo URLs (first 20) last downloaded
  source_photos TEXT NOT NULL DEFAULT '[]',
  imported_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE CASCADE
);

-- Starter templates are NOT seeded here: the server applies this file on every
-- start, so the rows live in src/server/seed-templates.ts and are inserted by
-- seedTemplates() at startup, once, while the table is empty.

-- The approval flow of an offer: one row per step, and per language for the
-- per-language steps (texts, slides, caption). See src/server/carousel/steps.ts.
CREATE TABLE IF NOT EXISTS offer_steps (
  offer_id TEXT NOT NULL,
  -- object | photos | design | texts | slides | caption
  step TEXT NOT NULL,
  -- '' for the steps every language shares
  language TEXT NOT NULL DEFAULT '',
  -- empty | generating | ready | approved | stale | failed
  status TEXT NOT NULL DEFAULT 'empty',
  -- The step's result, JSON (NULL until there is one; object and design live in offers)
  data TEXT,
  warnings TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  model TEXT,
  -- Bumped whenever the step or one it depends on changes; a generation that
  -- started on an older revision lands as stale.
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now')),
  approved_at TEXT,
  PRIMARY KEY (offer_id, step, language),
  FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE CASCADE
);

-- Instagram publications of a carousel (src/server/instagram/publisher.ts): one row per
-- "publish now" or scheduled time. A row is publishing while a run owns it; after a
-- restart such a row is checked through the Graph API, never published again.
CREATE TABLE IF NOT EXISTS publications (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  carousel_id TEXT NOT NULL,
  -- scheduled | publishing | published | failed | cancelled
  status TEXT NOT NULL DEFAULT 'scheduled',
  -- ISO 8601 UTC (toISOString), compared as text by the scheduler
  scheduled_at TEXT NOT NULL,
  -- The CAROUSEL container, once made; what recovery asks the Graph API about
  container_id TEXT,
  media_id TEXT,
  permalink TEXT,
  error TEXT,
  started_at TEXT,
  published_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (carousel_id) REFERENCES carousels(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_publications_carousel ON publications(carousel_id);
CREATE INDEX IF NOT EXISTS idx_publications_due ON publications(status, scheduled_at);
