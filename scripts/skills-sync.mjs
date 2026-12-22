// Uploads the Agent Skills in skills/ to the Anthropic API: a new skill the
// first time, then a new version of it on every run (a version is a full
// snapshot). Prints the CAROUSEL_SKILLS value that pins those versions.
//
//   pnpm skills:sync            upload every skill
//   pnpm skills:sync brand-voice   upload only the named ones
//
// Needs ANTHROPIC_API_KEY (or an `ant auth login` profile). Skills are shared
// by the whole workspace of the key.

import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import Anthropic, { toFile } from "@anthropic-ai/sdk";

const ROOT = "skills";
const TYPES = { ".md": "text/markdown", ".json": "application/json", ".py": "text/x-python", ".txt": "text/plain" };

async function filesUnder(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : Promise.resolve(entry.isFile() ? [join(dir, entry.name)] : [])));
  return nested.flat().sort();
}

/** The name in SKILL.md's front matter, which identifies the skill. */
async function skillName(dir) {
  const text = await readFile(join(dir, "SKILL.md"), "utf8");
  const name = text.match(/^---\n[\s\S]*?^name:\s*(.+)$/m)?.[1].trim();
  if (!name) throw new Error(`${dir}/SKILL.md has no name in its front matter.`);
  return name;
}

async function uploads(dir, folder) {
  return Promise.all((await filesUnder(dir)).map(async (path) => {
    const inside = relative(dir, path).split(sep).join("/");
    const type = TYPES[path.slice(path.lastIndexOf("."))] ?? "application/octet-stream";
    // Every file sits under one folder named for the skill, SKILL.md at its top.
    return toFile(await readFile(path), `${folder}/${inside}`, { type });
  }));
}

const client = new Anthropic();
const wanted = process.argv.slice(2);
const folders = (await readdir(ROOT, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
for (const name of wanted) if (!folders.includes(name)) throw new Error(`There is no skills/${name}.`);

// Existing custom skills, by display name.
const existing = new Map();
for await (const skill of client.skills.list({ source: "custom" })) existing.set(skill.display_name, skill);

const pinned = new Map();
for (const folder of folders) {
  const dir = join(ROOT, folder);
  const name = await skillName(dir);
  const skill = existing.get(name);
  if (wanted.length && !wanted.includes(folder)) {
    if (skill) pinned.set(name, `${skill.id}@${skill.latest_version_id}`);
    continue;
  }
  const files = await uploads(dir, folder);
  if (skill) {
    const version = await client.skills.versions.create(skill.id, { files });
    pinned.set(name, `${skill.id}@${version.id}`);
    console.error(`${name}: new version ${version.id}`);
  } else {
    const created = await client.skills.create({ display_name: name, files });
    pinned.set(name, `${created.id}@${created.latest_version_id}`);
    console.error(`${name}: created ${created.id}`);
  }
}

console.log(`CAROUSEL_SKILLS=${[...pinned].map(([name, ref]) => `${name}=${ref}`).join(",")}`);
