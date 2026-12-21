import assert from "node:assert/strict";
import test from "node:test";
import { createVidoroClient, VidoroUnavailableError } from "./client";

// The VIDORO API client over a fake fetch: which URLs it asks for, what it
// sends (never an Authorization header) and what it refuses to accept.

const BASE = "https://api.vidoro.net/api/v1";
const ORGANIZATION = "6f1c2a7e-3b0d-4c55-9a8e-1d2f3a4b5c6d";
const MB = 1024 * 1024;

function rawOffer(offerId: string) {
  return {
    offerId,
    title: `Villa ${offerId}`,
    location: "Pernera",
    type: "sale-ready",
    kind: "villa",
    priceAmount: 485000,
    priceCurrency: "EUR",
    beds: 3,
    baths: 3,
    area: "180 m²",
    areaM2: 180,
    plotM2: null,
    features: ["Private pool"],
    photos: [`https://cyprus357.com/media/${offerId}/1.jpg`],
    exteriorPhotos: [],
    description: "Near the beach.",
    broker: null,
    organizationId: ORGANIZATION,
    createdAt: "2026-11-02T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
  };
}

/** A fetch that records each request and answers with `answer(url)`; the response reports the URL it came from, as a real fetch does. */
function fakeFetch(answer: (url: string) => Response | Promise<Response>) {
  const requests: Request[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    const response = await answer(request.url);
    if (!response.url) Object.defineProperty(response, "url", { value: request.url });
    return response;
  };
  return { fetchImpl, requests };
}

const jpegBytes = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);
const image = (contentType: string | null, body: Uint8Array = jpegBytes(), headers: Record<string, string> = {}) =>
  new Response(body as Uint8Array<ArrayBuffer>, { headers: contentType ? { "content-type": contentType, ...headers } : headers });

// ── Offers ──────────────────────────────────────────────────────────────

test("listing asks {base}/offers for JSON without an Authorization header, narrowed to the configured organization", async () => {
  const offers = [rawOffer("LKV"), rawOffer("HAL-014")];

  const all = fakeFetch(() => Response.json(offers));
  const listed = await createVidoroClient({ apiUrl: BASE }, all.fetchImpl).listOffers();
  assert.deepEqual(listed.map((offer) => offer.offerId), ["LKV", "HAL-014"]);
  assert.equal(all.requests.length, 1);
  const [request] = all.requests;
  assert.equal(request.method, "GET");
  assert.equal(request.url, `${BASE}/offers`);
  assert.equal(request.headers.get("authorization"), null, "no Authorization header");
  assert.match(request.headers.get("accept") ?? "", /application\/json/);

  const narrowed = fakeFetch(() => Response.json(offers));
  await createVidoroClient({ apiUrl: BASE, organizationId: ORGANIZATION }, narrowed.fetchImpl).listOffers();
  const url = new URL(narrowed.requests[0].url);
  assert.equal(`${url.origin}${url.pathname}`, `${BASE}/offers`);
  assert.equal(url.searchParams.get("organizationId"), ORGANIZATION);
  assert.equal(narrowed.requests[0].headers.get("authorization"), null, "no Authorization header");
});

test("the configured organization is applied consistently to list and detail responses", async () => {
  const other = { ...rawOffer("OTHER"), organizationId: "another-organization" };
  const withoutOrg = { ...rawOffer("UNKNOWN"), organizationId: undefined };
  const own = rawOffer("OWN");
  const { fetchImpl } = fakeFetch((url) => {
    const id = new URL(url).pathname.split("/").at(-1);
    return Response.json(id === "offers" ? [own, other, withoutOrg] : [own, other, withoutOrg].find((offer) => offer.offerId === id));
  });
  const client = createVidoroClient({ apiUrl: BASE, organizationId: ORGANIZATION }, fetchImpl);
  assert.deepEqual((await client.listOffers()).map(({ offerId }) => offerId), ["OWN"]);
  assert.equal((await client.getOffer("OWN"))?.offerId, "OWN");
  assert.equal(await client.getOffer("OTHER"), null);
  assert.equal(await client.getOffer("UNKNOWN"), null);
});

test("an error status from VIDORO is a VidoroUnavailableError that names the status but not the body", async () => {
  const { fetchImpl } = fakeFetch(() => new Response("Internal stack: db password=hunter2", { status: 500 }));
  await assert.rejects(createVidoroClient({ apiUrl: BASE }, fetchImpl).listOffers(), (error: Error) => {
    assert.ok(error instanceof VidoroUnavailableError, `${error.name}: ${error.message}`);
    assert.match(error.message, /500/);
    assert.doesNotMatch(error.message, /hunter2|Internal stack/);
    return true;
  });
});

test("an answer that is not JSON, or JSON that is not a list, is a VidoroUnavailableError", async () => {
  const answers = [
    () => new Response("<html>Bad gateway</html>", { headers: { "content-type": "text/html" } }),
    () => Response.json({ offers: [rawOffer("LKV")] }),
  ];
  for (const answer of answers) {
    const { fetchImpl } = fakeFetch(answer);
    await assert.rejects(createVidoroClient({ apiUrl: BASE }, fetchImpl).listOffers(), VidoroUnavailableError);
  }
});

test("an unreachable VIDORO is a VidoroUnavailableError", async () => {
  const fetchImpl: typeof fetch = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(createVidoroClient({ apiUrl: BASE }, fetchImpl).listOffers(), VidoroUnavailableError);
  await assert.rejects(createVidoroClient({ apiUrl: BASE }, fetchImpl).getOffer("LKV"), VidoroUnavailableError);
});

test("a second listing within 60 seconds is answered from memory without asking VIDORO again", async () => {
  const { fetchImpl, requests } = fakeFetch(() => Response.json([rawOffer("LKV")]));
  const client = createVidoroClient({ apiUrl: BASE }, fetchImpl);

  const first = await client.listOffers();
  const second = await client.listOffers();

  assert.equal(requests.length, 1);
  assert.deepEqual(second.map((offer) => offer.offerId), first.map((offer) => offer.offerId));
});

test("getOffer asks {base}/offers/{id} without an Authorization header, answers null for an unknown id and VidoroUnavailableError for other errors", async () => {
  const known = fakeFetch(() => Response.json(rawOffer("HAL-014")));
  const offer = await createVidoroClient({ apiUrl: BASE }, known.fetchImpl).getOffer("HAL-014");
  assert.equal(offer?.offerId, "HAL-014");
  assert.equal(known.requests[0].url, `${BASE}/offers/HAL-014`);
  assert.equal(known.requests[0].headers.get("authorization"), null);

  const unknown = fakeFetch(() => Response.json({ message: "Offer not found" }, { status: 404 }));
  assert.equal(await createVidoroClient({ apiUrl: BASE }, unknown.fetchImpl).getOffer("NOPE"), null);

  const broken = fakeFetch(() => new Response("oops", { status: 502 }));
  await assert.rejects(createVidoroClient({ apiUrl: BASE }, broken.fetchImpl).getOffer("LKV"), VidoroUnavailableError);
});

// ── Photos ──────────────────────────────────────────────────────────────

test("fetchPhoto answers the bytes and content type of a JPEG", async () => {
  const url = "https://cyprus357.com/media/LKV/1.jpg";
  const { fetchImpl, requests } = fakeFetch(() => image("image/jpeg"));

  const photo = await createVidoroClient({ apiUrl: BASE }, fetchImpl).fetchPhoto(url);

  assert.equal(requests[0].url, url);
  assert.equal(photo.contentType, "image/jpeg");
  assert.deepEqual(new Uint8Array(photo.data), jpegBytes());
});

test("fetchPhoto resolves a path starting with / against https://cms.cyprusglobal.eu", async () => {
  const { fetchImpl, requests } = fakeFetch(() => image("image/webp"));

  const photo = await createVidoroClient({ apiUrl: BASE }, fetchImpl).fetchPhoto("/uploads/villa_1.webp");

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://cms.cyprusglobal.eu/uploads/villa_1.webp");
  assert.equal(photo.contentType, "image/webp");
});

test("fetchPhoto refuses a URL that is not https without requesting it", async () => {
  const { fetchImpl, requests } = fakeFetch(() => image("image/jpeg"));
  const client = createVidoroClient({ apiUrl: BASE }, fetchImpl);

  for (const url of ["http://cyprus357.com/media/LKV/1.jpg", "ftp://cyprus357.com/1.jpg", "file:///etc/passwd", "data:image/jpeg;base64,/9j/4AAQ", "uploads/1.jpg"]) {
    await assert.rejects(client.fetchPhoto(url), `refuses ${url}`);
  }
  assert.equal(requests.length, 0, "nothing was requested");
});

test("fetchPhoto refuses an answer that is an error, not an image, an SVG or has no content type", async () => {
  const answers: [string, () => Response][] = [
    ["404", () => new Response("Not found", { status: 404, headers: { "content-type": "image/jpeg" } })],
    ["text/html", () => image("text/html; charset=utf-8", new TextEncoder().encode("<html>login</html>"))],
    ["image/svg+xml", () => image("image/svg+xml", new TextEncoder().encode("<svg xmlns=\"http://www.w3.org/2000/svg\"/>"))],
    ["no content type", () => image(null)],
  ];
  for (const [label, answer] of answers) {
    const { fetchImpl } = fakeFetch(answer);
    await assert.rejects(createVidoroClient({ apiUrl: BASE }, fetchImpl).fetchPhoto("https://cyprus357.com/media/LKV/1.jpg"), `refuses ${label}`);
  }
});

test("fetchPhoto refuses a photo over 25 MB, whether Content-Length announces it or only the body is that big", async () => {
  const announced = fakeFetch(() => image("image/jpeg", jpegBytes(), { "content-length": String(26 * MB) }));
  await assert.rejects(createVidoroClient({ apiUrl: BASE }, announced.fetchImpl).fetchPhoto("https://cyprus357.com/media/LKV/1.jpg"), "announced size");

  const silent = fakeFetch(() => image("image/jpeg", new Uint8Array(26 * MB)));
  await assert.rejects(createVidoroClient({ apiUrl: BASE }, silent.fetchImpl).fetchPhoto("https://cyprus357.com/media/LKV/2.jpg"), "actual size");
});

test("fetchPhoto refuses a photo whose redirects end on a URL that is not https", async () => {
  const { fetchImpl } = fakeFetch(() => {
    const response = image("image/jpeg");
    Object.defineProperty(response, "url", { value: "http://cdn.example.com/1.jpg" });
    return response;
  });
  await assert.rejects(createVidoroClient({ apiUrl: BASE }, fetchImpl).fetchPhoto("https://cyprus357.com/media/LKV/1.jpg"));
});
