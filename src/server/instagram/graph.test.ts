import assert from "node:assert/strict";
import test from "node:test";
import { createGraphClient, GraphError, redact } from "./graph";

// The Graph API client against a fake fetch: what it sends, how it reads answers,
// and that the access token never shows up in a URL, a body or an error.

const TOKEN = "EAAGsecretTOKENvalue1234567890";

interface Call { url: URL; method: string; headers: Record<string, string>; body: URLSearchParams | null }

function fakeFetch(answer: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const doFetch = (async (input: URL, init: RequestInit) => {
    const call = { url: new URL(input), method: init.method!, headers: init.headers as Record<string, string>, body: (init.body as URLSearchParams) ?? null };
    calls.push(call);
    return answer(call);
  }) as unknown as typeof fetch;
  return { calls, doFetch };
}

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const client = (doFetch: typeof fetch, timeoutMs?: number) =>
  createGraphClient({ userId: "1789", accessToken: TOKEN, version: "v27.0", fetch: doFetch, timeoutMs });

test("a carousel item is POSTed as a form with image_url, is_carousel_item and alt_text; the token only in Authorization", async () => {
  const { calls, doFetch } = fakeFetch(() => ok({ id: "111" }));
  const id = await client(doFetch).createImageItem({ imageUrl: "https://media.example.com/publish/c/01.jpg", altText: "Obývačka s balkónom" });
  assert.equal(id, "111");
  const [call] = calls;
  assert.equal(call.method, "POST");
  assert.equal(call.url.href, "https://graph.facebook.com/v27.0/1789/media");
  assert.equal(call.headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(call.body!.get("image_url"), "https://media.example.com/publish/c/01.jpg");
  assert.equal(call.body!.get("is_carousel_item"), "true");
  assert.equal(call.body!.get("alt_text"), "Obývačka s balkónom");
  assert.ok(!call.url.href.includes(TOKEN));
  assert.ok(!call.body!.toString().includes(TOKEN));

  await client(doFetch).createImageItem({ imageUrl: "https://media.example.com/x.jpg" });
  assert.equal(calls[1].body!.has("alt_text"), false, "no empty alt_text");
});

test("carousel, publish, status, permalink and the publishing limit hit the documented endpoints", async () => {
  const { calls, doFetch } = fakeFetch(({ url }) => {
    if (url.pathname.endsWith("/content_publishing_limit")) return ok({ data: [{ quota_usage: 7, config: { quota_total: 50, quota_duration: 86400 } }] });
    if (url.pathname.endsWith("/media_publish")) return ok({ id: "999" });
    if (url.pathname.endsWith("/1789/media")) return ok({ id: "555" });
    if (url.searchParams.get("fields") === "permalink") return ok({ permalink: "https://www.instagram.com/p/abc/" });
    return ok({ status_code: "FINISHED", id: "555" });
  });
  const graph = client(doFetch);
  assert.equal(await graph.createCarousel({ children: ["1", "2"], caption: "Text\n\n#a #b" }), "555");
  assert.equal(calls[0].body!.get("media_type"), "CAROUSEL");
  assert.equal(calls[0].body!.get("children"), "1,2");
  assert.equal(calls[0].body!.get("caption"), "Text\n\n#a #b");
  assert.deepEqual(await graph.containerStatus("555"), { statusCode: "FINISHED", status: undefined });
  assert.equal(calls[1].url.searchParams.get("fields"), "status_code,status");
  assert.equal(await graph.publish("555"), "999");
  assert.equal(calls[2].body!.get("creation_id"), "555");
  assert.equal(await graph.permalink("999"), "https://www.instagram.com/p/abc/");
  assert.deepEqual(await graph.publishingLimit(), { usage: 7, total: 50 });
  for (const call of calls) assert.ok(!call.url.href.includes(TOKEN));
});

test("a Graph error becomes a GraphError with Meta's message and codes, without the token", async () => {
  const { doFetch } = fakeFetch(() => new Response(JSON.stringify({
    error: { message: `Invalid OAuth access token - Cannot parse access token ${TOKEN}; see https://graph.facebook.com/x?access_token=${TOKEN}&a=1`, type: "OAuthException", code: 190, error_subcode: 463 },
  }), { status: 400 }));
  await assert.rejects(client(doFetch).publish("1"), (error: Error) => {
    assert.ok(error instanceof GraphError);
    assert.equal(error.status, 400);
    assert.equal(error.code, 190);
    assert.match(error.message, /Invalid OAuth access token/);
    assert.match(error.message, /code 190, subcode 463/);
    assert.ok(!error.message.includes(TOKEN), error.message);
    return true;
  });
});

test("network failures and timeouts are GraphErrors without the token; a non-JSON answer says so", async () => {
  const network = fakeFetch(() => {
    throw new TypeError(`fetch failed for https://graph.facebook.com/v27.0/1789/media?access_token=${TOKEN}`);
  });
  await assert.rejects(client(network.doFetch).publishingLimit(), (error: Error) => {
    assert.ok(error instanceof GraphError);
    assert.match(error.message, /недоступен/);
    assert.ok(!error.message.includes(TOKEN), error.message);
    return true;
  });

  const slow = fakeFetch(({ url }) => new Promise<Response>((_, reject) => {
    void url;
    setTimeout(() => reject(Object.assign(new Error("aborted"), { name: "TimeoutError" })), 5);
  }));
  await assert.rejects(client(slow.doFetch, 1000).permalink("1"), /не ответил за 1 с/);

  const html = fakeFetch(() => new Response("<html>502</html>", { status: 502 }));
  await assert.rejects(client(html.doFetch).permalink("1"), /не JSON \(HTTP 502/);
});

test("redact removes the given secrets and any access_token, client_secret or Bearer value", () => {
  const text = `token ${TOKEN} url ?access_token=abc123&x=1 json {"access_token":"zzz"} header Bearer abcdefghijkl client_secret=s3cr3t`;
  const result = redact(text, [TOKEN]);
  for (const secret of [TOKEN, "abc123", "zzz", "abcdefghijkl", "s3cr3t"]) assert.ok(!result.includes(secret), `${secret} in ${result}`);
});
