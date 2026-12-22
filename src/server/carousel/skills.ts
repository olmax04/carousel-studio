// The Agent Skills in `skills/` (see skills/README.md): which step uses which,
// the CAROUSEL_SKILLS setting that names their uploaded versions, and their
// texts for the system prompt when they are not uploaded.

import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { Language } from "./generator.js";

export const SKILL_NAMES = ["real-estate-photo-curation", "listing-slide-copy", "instagram-caption", "anti-slop-editor", "brand-voice"] as const;
export type SkillName = (typeof SKILL_NAMES)[number];

/** The skills each generated step loads, in a fixed order (it is part of the prompt cache key). */
export const STEP_SKILLS = {
  photos: ["real-estate-photo-curation"],
  texts: ["listing-slide-copy", "anti-slop-editor", "brand-voice"],
  caption: ["instagram-caption", "anti-slop-editor", "brand-voice"],
} as const satisfies Record<string, readonly SkillName[]>;
export type GeneratedStep = keyof typeof STEP_SKILLS;

/** An uploaded skill, pinned to one version. */
export interface SkillRef {
  skill_id: string;
  version: string;
}
export type SkillRefs = Partial<Record<SkillName, SkillRef>>;

/**
 * Reads CAROUSEL_SKILLS: `name=skill_id@version` entries separated by commas,
 * as `pnpm skills:sync` prints them. Empty: undefined (skills go in the prompt).
 */
export function parseSkillRefs(value: string | undefined): SkillRefs | undefined {
  if (!value?.trim()) return undefined;
  const refs: SkillRefs = {};
  for (const entry of value.split(",").map((part) => part.trim()).filter(Boolean)) {
    const match = entry.match(/^([a-z0-9-]+)=([A-Za-z0-9_]+)@([A-Za-z0-9_]+)$/);
    if (!match) throw new Error(`CAROUSEL_SKILLS: "${entry}" is not name=skill_id@version (run pnpm skills:sync to get the value).`);
    const [, name, skill_id, version] = match;
    if (!(SKILL_NAMES as readonly string[]).includes(name)) throw new Error(`CAROUSEL_SKILLS: there is no skill "${name}" in skills/ (${SKILL_NAMES.join(", ")}).`);
    refs[name as SkillName] = { skill_id, version };
  }
  return refs;
}

/** Every file of every skill, by skill and path inside the skill folder ("SKILL.md", "reference/sk.md"). */
export type SkillLibrary = Record<SkillName, Record<string, string>>;

async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : Promise.resolve(entry.isFile() ? [join(dir, entry.name)] : [])));
  return nested.flat();
}

/** Reads `skills/` (the server runs from the repository root). */
export async function loadSkillLibrary(root = "skills"): Promise<SkillLibrary> {
  const library = {} as SkillLibrary;
  for (const name of SKILL_NAMES) {
    const dir = join(root, name);
    const files: Record<string, string> = {};
    for (const path of (await filesUnder(dir)).sort()) files[relative(dir, path).split(sep).join("/")] = await readFile(path, "utf8");
    if (!files["SKILL.md"]) throw new Error(`${dir}/SKILL.md is missing.`);
    library[name] = files;
  }
  return library;
}

/** The reference file of a brand, by the brand kit's name. */
export function brandFile(brand: string | null) {
  if (!brand) return null;
  if (/rocs/i.test(brand)) return "reference/rocs.md";
  if (/vidoro/i.test(brand)) return "reference/vidoro.md";
  return null;
}

const body = (markdown: string) => markdown.replace(/^---\n[\s\S]*?\n---\n/, "").trim();

/**
 * The skills' texts for a system prompt, when they are not loaded as Agent
 * Skills: each SKILL.md and only the reference files this request needs.
 */
export function inlineSkills(library: SkillLibrary, names: readonly SkillName[], context: { language?: Language; brand?: string | null }) {
  return names.map((name) => {
    const files = library[name];
    const parts = [`## Skill: ${name}`, body(files["SKILL.md"])];
    if (name === "listing-slide-copy" && context.language) {
      const reference = files[`reference/${context.language}.md`];
      if (reference) parts.push(`### reference/${context.language}.md`, reference.trim());
    }
    if (name === "brand-voice") {
      const file = brandFile(context.brand ?? null);
      if (file && files[file]) parts.push(`### ${file}`, files[file].trim());
    }
    if (name === "anti-slop-editor" && context.language) {
      const phrases = (JSON.parse(files["banned-phrases.json"] ?? "{}") as Record<string, string[]>)[context.language] ?? [];
      parts.push(`### banned-phrases.json (${context.language})`, phrases.map((phrase) => `- ${phrase}`).join("\n"));
    }
    return parts.join("\n\n");
  }).join("\n\n");
}
