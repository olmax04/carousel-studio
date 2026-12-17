import assert from "node:assert/strict";
import test from "node:test";
import { createClaudeGenerator } from "./claude";
import { GenerationError, type GenerationInput, type Plan } from "./generator";

// The Anthropic SDK client is injected, so these tests never reach the network:
// the fake records every call on both the beta and the plain messages API and
// answers with whatever the test sets.

type ClientOption = Parameters<typeof createClaudeGenerator>[0]["client"];
type Params = Record<string, unknown> & {
  messages?: { role: string; content: Record<string, unknown>[] }[];
  system?: unknown;
  output_config?: { effort?: string; format?: { type?: string; schema?: unknown } };
  thinking?: { type?: string; budget_tokens?: number };
};

function fakeAnthropic(answer: () => Promise<unknown>) {
  const calls: { method: string; params: Params }[] = [];
  const record = (method: string) => async (params: Params) => {
    calls.push({ method, params });
    return answer();
  };
  const client = {
    messages: { create: record("messages.create"), parse: record("messages.parse") },
    beta: { messages: { create: record("beta.messages.create"), parse: record("beta.messages.parse") } },
  };
  return { calls, client: client as unknown as ClientOption };
}

const PLAN: Plan = {
  cover: 0,
  pairs: [[1, 2]],
  cta_photo: null,
  dropped: [],
  languages: (["sk", "en"] as const).map((language) => ({
    language,
    headline: language === "sk" ? "3-izbový byt v Ružinove" : "3-room flat in Ružinov",
    subline: "Bratislava · 85 m² · 3",
    price: "€250 000",
    cta_title: language === "sk" ? "Dohodnite si obhliadku" : "Book a viewing",
    cta_button: language === "sk" ? "Napíšte nám" : "Message us",
    caption: language === "sk" ? "Svetlý byt, 85 m²." : "Bright flat, 85 m².",
    hashtags: ["#bratislava"],
    alt_texts: ["Living room", "Kitchen and bedroom", "Balcony"],
  })),
};

const message = (overrides: Record<string, unknown>) => ({
  id: "msg_test",
  type: "message",
  role: "assistant",
  model: "claude-sonnet-5-5",
  content: [{ type: "text", text: JSON.stringify(PLAN) }],
  stop_reason: "end_turn",
  usage: { input_tokens: 1, output_tokens: 1 },
  parsed_output: PLAN,
  ...overrides,
});

const JPEGS = [0, 1, 2].map((index) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, index, 0xff, 0xd9]));

const INPUT: GenerationInput = {
  offer: {
    kind: "sale",
    title: "3-izbový byt, Bratislava – Ružinov",
    location: "Bratislava – Ružinov",
    price: 250000,
    currency: "EUR",
    area_m2: 85,
    rooms: 3,
    floor: "4",
    features: ["balkón", "pivnica"],
    description: "Svetlý byt po rekonštrukcii.",
    cta: "Dohodnite si obhliadku",
    contact: "+421 900 000 000",
  },
  languages: ["sk", "en"],
  photos: JPEGS.map((jpeg, index) => ({ index, jpeg })),
  galleryPairs: 1,
  limits: { headline: 60, subline: 80, price: 24, cta_title: 60, cta_button: 24, caption: 1500 },
};

test("the Claude generator sends the photos as base64 JPEG blocks before the offer text, asks for structured output and returns the plan", async () => {
  const { calls, client } = fakeAnthropic(async () => message({}));
  const generator = createClaudeGenerator({ client, model: "claude-model-from-config" });

  assert.deepEqual(await generator.generate(INPUT), PLAN);

  assert.equal(calls.length, 1, "one request, retries are left to the SDK");
  const [{ method, params }] = calls;
  // Server-side fallbacks are a beta feature.
  assert.match(method, /^beta\.messages\.(create|parse)$/);
  assert.ok(Array.isArray(params.betas) && params.betas.includes("server-side-fallback-2026-07-01"), "server-side fallback beta");
  assert.equal(params.fallbacks, "default");
  assert.equal(params.model, "claude-model-from-config");
  assert.ok(typeof params.max_tokens === "number" && params.max_tokens > 0, "max_tokens is set");

  // Structured output at medium effort; adaptive thinking left alone; no sampling knobs.
  assert.equal(params.output_config?.effort, "medium");
  assert.equal(params.output_config?.format?.type, "json_schema");
  assert.equal(typeof params.output_config?.format?.schema, "object");
  assert.equal(params.output_format, undefined, "the deprecated output_format is not used");
  assert.notEqual(params.thinking?.type, "disabled");
  assert.equal(params.thinking?.budget_tokens, undefined);
  assert.equal(params.temperature, undefined);
  assert.equal(params.top_p, undefined);

  // The stable system prompt is cached.
  assert.ok(Array.isArray(params.system), "system is a list of blocks");
  assert.ok((params.system as { cache_control?: { type?: string } }[]).some((block) => block.cache_control?.type === "ephemeral"),
    "a system block carries cache_control ephemeral");

  // One user turn, no assistant prefill: three photos in order, then the text.
  assert.equal(params.messages?.length, 1);
  const [turn] = params.messages!;
  assert.equal(turn.role, "user");
  assert.deepEqual(turn.content.slice(0, 3), JPEGS.map((jpeg) => ({
    type: "image",
    source: { type: "base64", media_type: "image/jpeg", data: Buffer.from(jpeg).toString("base64") },
  })));
  const rest = turn.content.slice(3);
  assert.ok(rest.length > 0 && rest.every((block) => block.type === "text"), "only text follows the photos");
  const text = rest.map((block) => String(block.text)).join("\n");
  assert.ok(text.includes(INPUT.offer.title), "the offer title is in the request");
  assert.match(text, /\bsk\b/);
  assert.match(text, /\ben\b/);
});

test("a refusal or an answer without a parsable plan fails the generation with a clear message", async () => {
  const refused = createClaudeGenerator({ client: fakeAnthropic(async () => message({ stop_reason: "refusal", content: [], parsed_output: null })).client, model: "claude-sonnet-5-5" });
  await assert.rejects(refused.generate(INPUT), (error: unknown) => {
    assert.ok(error instanceof GenerationError, `expected a GenerationError, got ${error}`);
    assert.match(error.message, /refus|declin/i);
    return true;
  });

  const unparsable = createClaudeGenerator({
    client: fakeAnthropic(async () => message({ content: [{ type: "text", text: "Sorry, no plan today." }], parsed_output: null })).client,
    model: "claude-sonnet-5-5",
  });
  await assert.rejects(unparsable.generate(INPUT), (error: unknown) => {
    assert.ok(error instanceof GenerationError, `expected a GenerationError, got ${error}`);
    assert.ok(error.message.length > 0);
    assert.doesNotMatch(error.message, /\n\s+at /, "no stack trace in the message");
    return true;
  });
});

test("a rejected Anthropic key makes the generator unavailable with a 503 that says the key was rejected", async () => {
  // Shaped like the SDK's AuthenticationError (an APIError with status 401):
  // the generator maps API errors by their HTTP status.
  const rejected = Object.assign(new Error("401 invalid x-api-key"), { name: "AuthenticationError", status: 401 });
  const generator = createClaudeGenerator({ client: fakeAnthropic(async () => { throw rejected; }).client, model: "claude-sonnet-5-5" });

  await assert.rejects(generator.generate(INPUT), (error: unknown) => {
    assert.ok(error instanceof GenerationError, `expected a GenerationError, got ${error}`);
    assert.equal(error.status, 503);
    assert.match(error.message, /key/i);
    assert.match(error.message, /reject|invalid/i);
    return true;
  });
});

test("an answer cut off at max_tokens fails the generation instead of returning a partial plan", async () => {
  const generator = createClaudeGenerator({
    client: fakeAnthropic(async () => message({ stop_reason: "max_tokens", parsed_output: null })).client,
    model: "claude-sonnet-5-5",
  });
  await assert.rejects(generator.generate(INPUT), (error: unknown) => {
    assert.ok(error instanceof GenerationError, `expected a GenerationError, got ${error}`);
    assert.match(error.message, /cut off|incomplete|too long/i);
    return true;
  });
});

test("an answer cut off at max_tokens in the middle of the JSON fails as cut off, not as a parse error", async () => {
  const truncated = JSON.stringify(PLAN).slice(0, 80);
  const generator = createClaudeGenerator({
    client: fakeAnthropic(async () => message({ stop_reason: "max_tokens", content: [{ type: "text", text: truncated }], parsed_output: null })).client,
    model: "claude-sonnet-5-5",
  });
  await assert.rejects(generator.generate(INPUT), (error: unknown) => {
    assert.ok(error instanceof GenerationError, `expected a GenerationError, got ${error}`);
    assert.match(error.message, /cut off/i);
    return true;
  });
});

test("after a server-side fallback the plan is read from the text that follows the last fallback block", async () => {
  const { calls, client } = fakeAnthropic(async () => message({
    content: [
      { type: "text", text: "I can't help with" },
      { type: "fallback", from: { model: "claude-sonnet-5-5" }, to: { model: "claude-fallback" }, trigger: { type: "refusal" } },
      { type: "text", text: JSON.stringify(PLAN) },
    ],
    // What the SDK's parse() would report: the first text block, the refused one.
    parsed_output: null,
  }));
  const generator = createClaudeGenerator({ client, model: "claude-sonnet-5-5" });

  assert.deepEqual(await generator.generate(INPUT), PLAN);
  assert.equal(calls[0].method, "beta.messages.create");
  assert.ok((calls[0].params.betas as string[]).includes("structured-outputs-2025-12-15"), "the structured outputs beta is sent");
});
