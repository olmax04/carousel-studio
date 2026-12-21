// Publishing approved carousels to Instagram through the Graph API, now or at a set time.
//
// One run: the slides are rendered (export.ts) and put on public R2 as
// publish/<carousel>/<NN>.jpg → one item container per slide (with its alt text) →
// every item FINISHED → the CAROUSEL container with caption and hashtags → FINISHED →
// /media_publish → permalink. The quota (content_publishing_limit) is checked first.
//
// A row is `publishing` while a run owns it. After a restart such a row is never
// published again: the Graph API is asked whether its container went out, and the
// row ends published or failed accordingly.

import type { Database } from "../db.js";
import { ExportError, postText, renderCarouselSlides, slideAltTexts, slideCount, type CarouselRow, type ExportDeps } from "../carousel/export.js";
import { RendererUnavailableError } from "../render/index.js";
import { GraphError, redact, type ContainerStatus, type GraphClient } from "./graph.js";
import type { MediaHost } from "./media.js";

export const MAX_SLIDES = 20;
export const MIN_SLIDES = 2;
export const MAX_CAPTION = 2200;
export const MAX_HASHTAGS = 30;
const MAX_ALT_TEXT = 1000;

export type PublicationStatus = "scheduled" | "publishing" | "published" | "failed" | "cancelled";

export interface Publication {
  id: string;
  carousel_id: string;
  status: PublicationStatus;
  scheduled_at: string;
  container_id: string | null;
  media_id: string | null;
  permalink: string | null;
  error: string | null;
  started_at: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

/** A request the publisher refuses: 404 unknown, 409 wrong state, 422 the carousel cannot be posted as is. */
export class PublishError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 | 422) {
    super(message);
  }
}

export interface PublisherDeps {
  db: Database;
  graph: GraphClient;
  media: MediaHost;
  /** The carousel's slides as JPEG in page order; export.ts with the app's page renderer in production. */
  renderSlides: (carousel: CarouselRow) => Promise<Uint8Array[]>;
  /** Kept out of every stored and returned text, in case an error echoes it. */
  secrets?: string[];
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  /** Between container status checks, default 5 s; at most `maxPolls` checks (default 60, so 5 minutes). */
  pollIntervalMs?: number;
  maxPolls?: number;
  log?: (message: string) => void;
}

export interface Publisher {
  /** Queues a publication (at `at`, or now and started at once); 409 unless the carousel is approved. */
  schedule(carouselId: string, at?: Date): Promise<Publication>;
  /** Runs one publication if it is still scheduled; resolves when it has ended. */
  run(publicationId: string): Promise<void>;
  /** Scheduler tick: checks interrupted runs, then runs every scheduled publication that is due. */
  tick(): Promise<void>;
  /** Resolves when every run started by this process has ended (tests, shutdown). */
  idle(): Promise<void>;
}

const SELECT = "SELECT * FROM publications";

/** publications.updated_at follows the datetime('now') format of the other tables. */
const touch = "updated_at = datetime('now')";

/** Graph timestamps end in +0000, which Date.parse does not take everywhere. */
const parseTime = (value: string | undefined) => (value ? Date.parse(value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2")) : NaN);

export function createPublisher(deps: PublisherDeps): Publisher {
  const { db, graph, media } = deps;
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const pollIntervalMs = deps.pollIntervalMs ?? 5_000;
  const maxPolls = deps.maxPolls ?? 60;
  const log = deps.log ?? ((message: string) => console.log(message));
  const clean = (text: string) => redact(text, deps.secrets ?? []);
  /** Runs this process owns: their rows are `publishing` and must not be "recovered". */
  const running = new Map<string, Promise<void>>();

  const getPublication = (id: string) => db.get<Publication>(`${SELECT} WHERE id = ?`, [id]);
  const getCarousel = (id: string) => db.get<CarouselRow>("SELECT * FROM carousels WHERE id = ?", [id]);

  /** The checks a carousel must pass to be posted; throws a PublishError naming the first that fails. */
  async function check(carousel: CarouselRow) {
    if (carousel.status !== "approved") throw new PublishError("Карусель не утверждена: утвердите слайды и подпись этого языка, чтобы публиковать.", 409);
    const slides = await slideCount(db, carousel);
    if (slides < MIN_SLIDES) throw new PublishError(`В карусели Instagram должно быть от ${MIN_SLIDES} до ${MAX_SLIDES} слайдов, а здесь ${slides}.`, 422);
    if (slides > MAX_SLIDES) throw new PublishError(`Instagram принимает не больше ${MAX_SLIDES} слайдов в карусели, а здесь ${slides}. Уберите лишние.`, 422);
    const text = postText(carousel);
    if ([...text].length > MAX_CAPTION) throw new PublishError(`Подпись с хэштегами длиннее ${MAX_CAPTION} символов (${[...text].length}). Сократите её.`, 422);
    const hashtags = text.match(/#[^\s#]+/g)?.length ?? 0;
    if (hashtags > MAX_HASHTAGS) throw new PublishError(`Instagram принимает не больше ${MAX_HASHTAGS} хэштегов, а здесь ${hashtags}.`, 422);
  }

  async function finish(id: string, change: { status: "published" | "failed"; error?: string | null; permalink?: string | null; mediaId?: string | null }) {
    await db.run(
      `UPDATE publications SET status = ?, error = ?, permalink = COALESCE(?, permalink), media_id = COALESCE(?, media_id),
         published_at = CASE WHEN ? = 'published' THEN ? ELSE published_at END, ${touch}
       WHERE id = ?`,
      [change.status, change.error === undefined ? null : change.error, change.permalink ?? null, change.mediaId ?? null,
        change.status, now().toISOString(), id]);
  }

  /** Polls a container until it is FINISHED; ERROR, EXPIRED or no answer in time throws. */
  async function waitFinished(containerId: string, what: string) {
    for (let attempt = 0; attempt < maxPolls; attempt++) {
      const { statusCode, status } = await graph.containerStatus(containerId);
      if (statusCode === "FINISHED" || statusCode === "PUBLISHED") return;
      if (statusCode === "ERROR" || statusCode === "EXPIRED") {
        throw new GraphError(`Instagram не принял ${what}: ${statusCode}${status ? ` (${status})` : ""}.`);
      }
      await sleep(pollIntervalMs);
    }
    throw new GraphError(`Instagram не обработал ${what} за ${Math.round((maxPolls * pollIntervalMs) / 1000)} с.`);
  }

  /** The run itself, on a row this process has just claimed (status publishing). */
  async function publish(publication: Publication) {
    const carousel = await getCarousel(publication.carousel_id);
    if (!carousel) throw new PublishError("Карусель удалена.", 404);
    await check(carousel);

    const { usage, total } = await graph.publishingLimit();
    if (usage >= total) throw new PublishError(`Исчерпан лимит Instagram: ${usage} из ${total} публикаций через API за 24 часа. Запланируйте позже.`, 409);

    const slides = await deps.renderSlides(carousel);
    if (slides.length < MIN_SLIDES || slides.length > MAX_SLIDES) throw new PublishError(`В карусели должно быть от ${MIN_SLIDES} до ${MAX_SLIDES} слайдов, а отрисовано ${slides.length}.`, 422);
    const altTexts = slideAltTexts(carousel, slides.length);
    const keys = slides.map((_, index) => `publish/${carousel.id}/${String(index + 1).padStart(2, "0")}.jpg`);
    try {
      const urls: string[] = [];
      for (const [index, jpeg] of slides.entries()) urls.push(await media.put(keys[index], jpeg, "image/jpeg"));

      const children: string[] = [];
      for (const [index, imageUrl] of urls.entries()) {
        children.push(await graph.createImageItem({ imageUrl, altText: [...altTexts[index]].slice(0, MAX_ALT_TEXT).join("") || undefined }));
      }
      for (const [index, child] of children.entries()) await waitFinished(child, `слайд ${index + 1}`);

      const containerId = await graph.createCarousel({ children, caption: postText(carousel) });
      // From here a restart must not publish again: recovery asks the Graph API about this container.
      await db.run(`UPDATE publications SET container_id = ?, ${touch} WHERE id = ?`, [containerId, publication.id]);
      await waitFinished(containerId, "карусель");

      const mediaId = await graph.publish(containerId);
      await db.run(`UPDATE publications SET media_id = ?, ${touch} WHERE id = ?`, [mediaId, publication.id]);
      const permalink = await graph.permalink(mediaId).catch(() => null);
      await finish(publication.id, { status: "published", mediaId, permalink });
      log(`instagram: carousel ${carousel.id} published as ${mediaId}`);
    } finally {
      // Meta has its copies once the containers are made; the public files are not kept.
      await Promise.all(keys.map((key) => media.delete(key).catch(() => undefined)));
    }
  }

  async function runClaimed(id: string) {
    const publication = (await getPublication(id))!;
    try {
      await publish(publication);
    } catch (error) {
      const message = error instanceof PublishError || error instanceof GraphError || error instanceof ExportError || error instanceof RendererUnavailableError
        ? error.message
        : `Внутренняя ошибка: ${(error as Error)?.message ?? String(error)}`;
      const safe = clean(message);
      // After /media_publish the post is out even if a later call failed.
      const row = await getPublication(id);
      if (row?.media_id) await finish(id, { status: "published", error: safe });
      else await finish(id, { status: "failed", error: safe });
      log(`instagram: publication ${id} ${row?.media_id ? "published with an error" : "failed"}: ${safe}`);
    }
  }

  function run(id: string): Promise<void> {
    const existing = running.get(id);
    if (existing) return existing;
    const promise = (async () => {
      const claimed = await db.run(
        `UPDATE publications SET status = 'publishing', started_at = ?, error = NULL, ${touch} WHERE id = ? AND status = 'scheduled'`,
        [now().toISOString(), id]);
      if (claimed.changes === 0) return;
      await runClaimed(id);
    })().finally(() => running.delete(id));
    running.set(id, promise);
    return promise;
  }

  /**
   * A `publishing` row no run of this process owns: the server stopped mid-run.
   * Never published again. Its container is looked up; a Graph error leaves the
   * row for the next tick.
   */
  async function recover(publication: Publication) {
    if (publication.media_id) {
      const permalink = await graph.permalink(publication.media_id).catch(() => null);
      await finish(publication.id, { status: "published", permalink, error: null });
      return;
    }
    if (!publication.container_id) {
      await finish(publication.id, { status: "failed", error: "Публикация прервана перезапуском сервера до отправки в Instagram; в Instagram ничего не опубликовано. Запустите её снова." });
      return;
    }
    let statusCode: ContainerStatus;
    try {
      ({ statusCode } = await graph.containerStatus(publication.container_id));
    } catch (error) {
      log(`instagram: cannot check interrupted publication ${publication.id} yet: ${clean((error as Error).message)}`);
      return;
    }
    if (statusCode !== "PUBLISHED") {
      await finish(publication.id, { status: "failed", error: `Публикация прервана перезапуском сервера; пост не вышел (контейнер ${statusCode}). Запустите публикацию снова.` });
      return;
    }
    // Published, but the media id was not saved: find the post among the newest by caption and time.
    const carousel = await getCarousel(publication.carousel_id);
    const caption = carousel ? postText(carousel).trim() : undefined;
    const since = parseTime(publication.started_at ?? publication.scheduled_at) - 60_000;
    const found = await graph.recentMedia(10).then(
      (items) => items.find((item) => (item.caption ?? "").trim() === caption && !(parseTime(item.timestamp) < since)),
      () => undefined);
    await finish(publication.id, {
      status: "published",
      mediaId: found?.id ?? null,
      permalink: found?.permalink ?? null,
      error: found ? null : "Пост опубликован, но ссылку на него найти не удалось — проверьте профиль в Instagram.",
    });
  }

  return {
    async schedule(carouselId, at) {
      const carousel = await getCarousel(carouselId);
      if (!carousel) throw new PublishError("Not found", 404);
      await check(carousel);
      const when = at ?? now();
      if (at && at.getTime() < now().getTime() - 60_000) throw new PublishError("Время публикации уже прошло.", 400);
      const id = await db.atomic((tx) => {
        const active = tx.get<{ id: string }>(`SELECT id FROM publications WHERE carousel_id = ? AND status IN ('scheduled', 'publishing')`, [carouselId]);
        if (active) throw new PublishError("Эта карусель уже запланирована или публикуется. Отмените прежнюю публикацию, чтобы назначить новую.", 409);
        const published = tx.get<{ id: string }>(`SELECT id FROM publications WHERE carousel_id = ? AND status = 'published'`, [carouselId]);
        if (published) throw new PublishError("Эта карусель уже опубликована.", 409);
        return tx.get<{ id: string }>(
          "INSERT INTO publications (carousel_id, status, scheduled_at) VALUES (?, 'scheduled', ?) RETURNING id", [carouselId, when.toISOString()])!.id;
      });
      // Started in the background; its outcome lands in the row (a database failure is only logged).
      if (!at) run(id).catch((error) => log(`instagram: publication ${id} could not start: ${clean((error as Error)?.message ?? String(error))}`));
      return (await getPublication(id))!;
    },

    run,

    async tick() {
      const interrupted = await db.query<Publication>(`${SELECT} WHERE status = 'publishing' ORDER BY rowid`);
      for (const publication of interrupted) if (!running.has(publication.id)) await recover(publication);
      const due = await db.query<{ id: string }>(`SELECT id FROM publications WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at, rowid`, [now().toISOString()]);
      for (const { id } of due) await run(id);
    },

    async idle() {
      while (running.size) await Promise.all([...running.values()]);
    },
  };
}

/** A carousel's publications, newest first; 404 for an unknown carousel. Needs no Graph settings. */
export async function listPublications(db: Database, carouselId: string): Promise<Publication[]> {
  if (!(await db.get("SELECT id FROM carousels WHERE id = ?", [carouselId]))) throw new PublishError("Not found", 404);
  return db.query<Publication>(`${SELECT} WHERE carousel_id = ? ORDER BY created_at DESC, rowid DESC`, [carouselId]);
}

/** Cancels a scheduled publication; 409 once it has started or ended. Needs no Graph settings. */
export async function cancelPublication(db: Database, id: string): Promise<Publication> {
  const result = await db.run(`UPDATE publications SET status = 'cancelled', ${touch} WHERE id = ? AND status = 'scheduled'`, [id]);
  const publication = await db.get<Publication>(`${SELECT} WHERE id = ?`, [id]);
  if (!publication) throw new PublishError("Not found", 404);
  if (result.changes === 0) throw new PublishError("Отменить можно только запланированную публикацию.", 409);
  return publication;
}

/** The production slide source: export.ts with the app's page renderer. */
export const exportSlides = (deps: ExportDeps) => (carousel: CarouselRow) => renderCarouselSlides(deps, carousel);

/** Calls `tick` now and every `intervalMs` (default 60 s), one tick at a time. Returns a stop function. */
export function startPublishScheduler(publisher: Publisher, { intervalMs = 60_000, log = console.error }: { intervalMs?: number; log?: (message: string) => void } = {}) {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await publisher.tick();
    } catch (error) {
      log(`instagram scheduler: ${(error as Error)?.message ?? String(error)}`);
    } finally {
      busy = false;
    }
  };
  void tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
