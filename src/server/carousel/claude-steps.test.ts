import assert from "node:assert/strict";
import test from "node:test";
import { createClaudeStepGenerator } from "./claude-steps";
import { GenerationError, type CaptionStepInput, type PhotosStepInput, type SlideTexts, type TextsStepInput } from "./generator";
import { BANNED_PHRASES, slopWarnings } from "./quality";
import { STEP_SKILLS, inlineSkills, loadSkillLibrary, parseSkillRefs, type SkillRefs } from "./skills";

// The step generator against a fake Anthropic client: no network. The fake
// records every streamed request and answers with the queued messages.

type Params = Record<string, unknown> & {
  system: { text: string }[];
  messages: { role: string; content: Record<string, unknown>[] }[];
  tools?: { type: string; name: string }[];
  container?: { id?: string; skills: { type: string; skill_id: string; version: string }[] };
  output_config: { effort: string; format: unknown };
};
type ClientOption = Parameters<typeof createClaudeStepGenerator>[0]["client"];

function fakeAnthropic(...answers: Record<string, unknown>[]) {
  const calls: Params[] = [];
  const client = {
    beta: {
      messages: {
        stream(params: Params) {
          // Copy: the generator appends to its messages array between turns.
          calls.push({ ...params, messages: [...params.messages] });
          const answer = answers.shift();
          return { finalMessage: async () => { if (!answer) throw new Error("unexpected request"); return answer; } };
        },
      },
    },
  };
  return { calls, client: client as unknown as ClientOption };
}

const message = (body: unknown, overrides: Record<string, unknown> = {}) => ({
  id: "msg", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", container: null,
  content: [{ type: "text", text: JSON.stringify(body) }], usage: { input_tokens: 1, output_tokens: 1 }, ...overrides,
});

const OFFER = {
  kind: "sale" as const, title: "3-izbový byt", location: "Bratislava – Ružinov", price: 250000, currency: "EUR", area_m2: 85, rooms: 3,
  floor: "4", features: ["balkón"], description: "Svetlý byt.", cta: "Obhliadka", contact: "+421 900 000 000",
};
const TEXTS: SlideTexts = { headline: "3-izbový byt s balkónom", subline: "Predaj · Ružinov · 85 m²", price: "250 000 €", cta_title: "Dohodnite si obhliadku", cta_button: "Napíšte nám" };
const PLAN = { cover: 0, pairs: [[1, 2]], cta_photo: 3, panorama: { photo: 4, pages: 2 }, dropped: [5], notes: [{ photo: 0, note: "bright living room" }] };

const textsInput = (overrides: Partial<TextsStepInput> = {}): TextsStepInput => ({
  offer: OFFER, language: "sk", brand: "ROCS Global", notes: "Stress the balcony",
  plan: { cover: 0, pairs: [[1, 2]], cta_photo: 3, panorama: null, dropped: [], notes: [{ photo: 0, note: "bright living room" }] },
  limits: { headline: 60, subline: 80, price: 24, cta_title: 60, cta_button: 24 }, ...overrides,
});

const library = await loadSkillLibrary();
const ALL_SKILLS = parseSkillRefs([
  "real-estate-photo-curation=skill_photo@skver_photo", "listing-slide-copy=skill_copy@skver_copy", "instagram-caption=skill_cap@skver_cap",
  "anti-slop-editor=skill_slop@skver_slop", "brand-voice=skill_brand@skver_brand",
].join(","))!;

test("the request says whether the subline is a tagline or a line of facts", async () => {
  const { client, calls } = fakeAnthropic(message(TEXTS), message(TEXTS));
  const generator = createClaudeStepGenerator({ client, model: "m", library });
  await generator.texts(textsInput());
  await generator.texts(textsInput({ tagline: true }));
  const prompts = calls.map((call) => JSON.stringify(call.messages));
  assert.match(prompts[0], /Subline: a meta line/);
  assert.match(prompts[1], /Subline: a tagline.*No deal type/);
});

test("highlights are asked for only when the theme shows them, and come back one per line", async () => {
  const { client, calls } = fakeAnthropic(message({ ...TEXTS, highlights: [" Výhľad na more ", "", "Terasa"] }), message(TEXTS));
  const generator = createClaudeStepGenerator({ client, model: "m", library });
  assert.equal((await generator.texts(textsInput({ highlights: { max: 3, length: 28 } }))).highlights, "Výhľad na more\nTerasa");
  assert.equal((await generator.texts(textsInput())).highlights, undefined);
  assert.match(JSON.stringify(calls[0].messages), /Highlights: up to 3 lines of at most 28 characters/);
  assert.doesNotMatch(JSON.stringify(calls[1].messages), /Highlights:/);
});

test("the place's name is asked for in the slide's language only when the theme shows it", async () => {
  const { client, calls } = fakeAnthropic(message({ ...TEXTS, place: " Larnaka " }), message(TEXTS));
  const generator = createClaudeStepGenerator({ client, model: "m", library });
  assert.equal((await generator.texts(textsInput({ place: true }))).place, "Larnaka");
  assert.ok(!("place" in await generator.texts(textsInput())));
  assert.match(JSON.stringify(calls[0].messages), /Place: the offer's/);
  assert.doesNotMatch(JSON.stringify(calls[1].messages), /Place:/);
});

test("the place is described only when asked, with a rule against guessing, and may stay empty", async () => {
  const { client, calls } = fakeAnthropic(message({ ...TEXTS, region: " Pokojná štvrť. " }), message({ ...TEXTS, region: "" }), message(TEXTS));
  const generator = createClaudeStepGenerator({ client, model: "m", library });
  assert.equal((await generator.texts(textsInput({ region: { length: 130 } }))).region, "Pokojná štvrť.");
  assert.equal((await generator.texts(textsInput({ region: { length: 130 } }))).region, "");
  assert.ok(!("region" in await generator.texts(textsInput())));
  assert.match(JSON.stringify(calls[0].messages), /Region: .*at most 130 characters.*Return an empty string when you are not certain/);
  assert.doesNotMatch(JSON.stringify(calls[2].messages), /Region:/);
});

test("without uploaded skills, the step's skill texts go into the system prompt with only this language's and brand's references", async () => {
  const { calls, client } = fakeAnthropic(message(TEXTS));
  const generator = createClaudeStepGenerator({ client, model: "claude-opus-5-5", library });
  assert.deepEqual(await generator.texts(textsInput()), TEXTS);

  const [call] = calls;
  assert.equal(call.model, "claude-opus-5-5");
  assert.equal(call.output_config.effort, "high");
  assert.equal(call.fallbacks, "default");
  assert.equal(call.tools, undefined, "no code execution without skills");
  assert.equal(call.container, undefined);
  const system = call.system[0].text;
  for (const name of STEP_SKILLS.texts) assert.ok(system.includes(`## Skill: ${name}`), `${name} is inlined`);
  assert.ok(!system.includes("## Skill: instagram-caption"), "only the texts step's skills");
  assert.ok(system.includes("reference/sk.md") && !system.includes("reference/ru.md"), "only the Slovak reference");
  assert.ok(system.includes("reference/rocs.md") && !system.includes("reference/vidoro.md"), "only the brand's reference");
  assert.ok(system.includes(BANNED_PHRASES.sk[0]), "the Slovak banned phrases");
  assert.ok(!system.startsWith("---"), "front matter stripped");
  const prompt = String(call.messages[0].content[0].text);
  assert.match(prompt, /Language: sk \(Slovak\)\. Brand: ROCS Global\./);
  assert.match(prompt, /Stress the balcony/);
  assert.match(prompt, /bright living room/);
});

test("with every skill uploaded, the step loads its skills in a code-execution container at the pinned versions, in a fixed order", async () => {
  const { calls, client } = fakeAnthropic(message(TEXTS));
  await createClaudeStepGenerator({ client, model: "m", library, skills: ALL_SKILLS, effort: "xhigh" }).texts(textsInput());
  const [call] = calls;
  assert.deepEqual(call.tools, [{ type: "code_execution_20250825", name: "code_execution" }]);
  assert.deepEqual(call.container, { skills: [
    { type: "custom", skill_id: "skill_copy", version: "skver_copy" },
    { type: "custom", skill_id: "skill_slop", version: "skver_slop" },
    { type: "custom", skill_id: "skill_brand", version: "skver_brand" },
  ] });
  assert.equal(call.output_config.effort, "xhigh");
  assert.ok(!call.system[0].text.includes("## Skill:"), "no inlined texts");
  assert.match(call.system[0].text, /listing-slide-copy, anti-slop-editor, brand-voice/);
});

test("a step whose skills are not all uploaded puts them in the prompt", async () => {
  const { calls, client } = fakeAnthropic(message(TEXTS));
  const partial: SkillRefs = { "listing-slide-copy": ALL_SKILLS["listing-slide-copy"] };
  await createClaudeStepGenerator({ client, model: "m", library, skills: partial }).texts(textsInput());
  assert.equal(calls[0].container, undefined);
  assert.ok(calls[0].system[0].text.includes("## Skill: listing-slide-copy"));
});

test("a paused turn is continued in the same container with the paused content appended", async () => {
  const paused = { type: "server_tool_use", id: "t1", name: "code_execution", input: {} };
  const { calls, client } = fakeAnthropic(
    message(null, { stop_reason: "pause_turn", content: [paused], container: { id: "container_1", expires_at: "" } }),
    message(TEXTS),
  );
  assert.deepEqual(await createClaudeStepGenerator({ client, model: "m", library, skills: ALL_SKILLS }).texts(textsInput()), TEXTS);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].container?.id, "container_1");
  assert.equal(calls[1].container?.skills.length, 3);
  assert.deepEqual(calls[1].messages.map((m) => m.role), ["user", "assistant"]);
  assert.deepEqual(calls[1].messages[1].content, [paused]);
});

test("a turn that keeps pausing, a refusal, a cut-off answer and an answer of the wrong shape fail with a message for the user", async () => {
  const pause = message(null, { stop_reason: "pause_turn", content: [], container: { id: "c", expires_at: "" } });
  const cases: [Record<string, unknown>[], RegExp][] = [
    [Array.from({ length: 6 }, () => pause), /kept working/],
    [[message(null, { stop_reason: "refusal", content: [] })], /declined/],
    [[message(null, { stop_reason: "max_tokens" })], /cut off/],
    [[message({ headline: 1 })], /expected shape/],
  ];
  for (const [answers, pattern] of cases) {
    const { client } = fakeAnthropic(...answers);
    await assert.rejects(createClaudeStepGenerator({ client, model: "m", library }).texts(textsInput()),
      (error: unknown) => error instanceof GenerationError && pattern.test(error.message));
  }
});

test("after a server-side fallback, the answer is the last text after the last fallback block", async () => {
  const other = { ...TEXTS, headline: "Iný titulok" };
  const { client } = fakeAnthropic(message(null, { content: [
    { type: "text", text: "{\"headline\": \"partial" },
    { type: "fallback", model: "claude-opus-5" },
    { type: "text", text: JSON.stringify(other) },
  ] }));
  assert.deepEqual(await createClaudeStepGenerator({ client, model: "m", library }).texts(textsInput()), other);
});

test("the photo request labels every photo, names the excluded ones and the pinned cover, and drops a panorama nobody asked for", async () => {
  const { calls, client } = fakeAnthropic(message(PLAN), message(PLAN));
  const generator = createClaudeStepGenerator({ client, model: "m", library });
  const input: PhotosStepInput = {
    offer: OFFER, photos: [0, 1, 2, 3, 4, 5, 6].map((index) => ({ index, jpeg: new Uint8Array([index]) })),
    galleryPairs: 2, seamless: false, prefs: { cover: 0, excluded: [6] },
  };
  const plan = await generator.photos(input);
  assert.equal(plan.panorama, null, "not seamless");
  assert.deepEqual(plan.pairs, [[1, 2]]);
  const content = calls[0].messages[0].content;
  assert.equal(content.filter((block) => block.type === "image").length, 7);
  assert.equal(content[0].text, "Photo 0");
  assert.equal(content[12].text, "Photo 6 (excluded: do not use)");
  const prompt = String(content.at(-1)!.text);
  assert.match(prompt, /pinned photo 0 as the cover/);
  assert.match(prompt, /never use: 6/);
  assert.match(prompt, /No panorama/);
  assert.ok(calls[0].system[0].text.includes("## Skill: real-estate-photo-curation"));

  const seamless = await generator.photos({ ...input, seamless: true, problems: ["Photo 7 is used twice"] });
  assert.deepEqual(seamless.panorama, { photo: 4, pages: 2 });
  assert.match(String(calls[1].messages[0].content.at(-1)!.text), /previous answer had these problems[\s\S]*Photo 7 is used twice/);
});

test("the caption request lists the slides in order and asks for exactly one alt text each; a one-field rewrite shows the current text", async () => {
  const caption = { caption: "Svetlý byt, 85 m².", hashtags: ["#byt"], alt_texts: ["a", "b", "c"] };
  const { calls, client } = fakeAnthropic(message(caption));
  const input: CaptionStepInput = {
    offer: OFFER, language: "ru", texts: TEXTS, slides: ["cover", "gallery", "cta"], brand: null, notes: "", limit: 1500,
    current: caption, field: "hashtags",
  };
  assert.deepEqual(await createClaudeStepGenerator({ client, model: "m", library }).caption(input), caption);
  const prompt = String(calls[0].messages[0].content[0].text);
  assert.match(prompt, /Slides, in order \(3; write exactly 3 alt texts\):\n1\. cover\n2\. gallery page \(two photos\)\n3\. closing call-to-action slide/);
  assert.match(prompt, /Rewrite only "hashtags"/);
  const system = calls[0].system[0].text;
  assert.ok(system.includes("## Skill: instagram-caption"));
  assert.ok(system.includes(BANNED_PHRASES.ru[0]));
  assert.ok(!system.includes("reference/rocs.md"), "no brand reference without a brand");
});

test("slopWarnings finds stock phrases of the text's language, case-insensitively, in strings and lists", () => {
  assert.deepEqual(slopWarnings("sk", { headline: "Váš nový domov v Ružinove", caption: "Byt, 85 m²." }), [
    { code: "banned_phrase", field: "headline", phrase: "váš nový domov" },
  ]);
  assert.deepEqual(slopWarnings("en", { alt_texts: ["Kitchen", "A Stunning view"] }), [
    { code: "banned_phrase", field: "alt_texts", phrase: "stunning" },
  ]);
  assert.deepEqual(slopWarnings("ru", { headline: "Váš nový domov" }), [], "another language's list does not apply");
});

test("every skill folder has a SKILL.md with a name matching its folder; inlining a skill without a language adds no reference", () => {
  for (const [name, files] of Object.entries(library)) {
    assert.match(files["SKILL.md"], new RegExp(`^---\\nname: ${name}\\ndescription: .{20,1024}\\n---\\n`), `${name}/SKILL.md front matter`);
  }
  const text = inlineSkills(library, ["listing-slide-copy"], {});
  assert.ok(!text.includes("### reference/"));
});
