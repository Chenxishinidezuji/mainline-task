import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { promptSkills } from "@/db/schema";
import { DEFAULT_SKILLS, type SkillKey } from "@/lib/prompt-skills";

export async function getPromptSkill(key: SkillKey) {
  try {
    const row = await getDb().select().from(promptSkills).where(eq(promptSkills.key, key)).get();
    if (row) return { ...DEFAULT_SKILLS[key], content: row.content, updatedAt: row.updatedAt, isCustom: true };
  } catch (error) {
    console.error(`读取 Skill ${key} 失败，已回退默认值`, error);
  }
  return { ...DEFAULT_SKILLS[key], updatedAt: null, isCustom: false };
}

export async function savePromptSkill(key: SkillKey, content: string) {
  const updatedAt = new Date().toISOString();
  await getDb().insert(promptSkills).values({ key, content, updatedAt }).onConflictDoUpdate({ target: promptSkills.key, set: { content, updatedAt } });
  return { ...DEFAULT_SKILLS[key], content, updatedAt, isCustom: true };
}

export async function resetPromptSkill(key: SkillKey) {
  await getDb().delete(promptSkills).where(eq(promptSkills.key, key));
  return { ...DEFAULT_SKILLS[key], updatedAt: null, isCustom: false };
}
