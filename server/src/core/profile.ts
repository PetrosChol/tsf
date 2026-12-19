import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import { type Profile, ProfileSchema } from "./schemas.js";

export const FACTORY_DIR = ".factory";

export async function loadProfile(repo: string): Promise<Profile> {
  const file = join(repo, FACTORY_DIR, "profile.yaml");
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch {
    throw new Error(`No factory profile at ${file}. Add .factory/profile.yaml to the repo first.`);
  }
  const parsed = ProfileSchema.safeParse(parse(raw));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`Invalid ${file}:\n${issues.join("\n")}`);
  }
  return parsed.data;
}
