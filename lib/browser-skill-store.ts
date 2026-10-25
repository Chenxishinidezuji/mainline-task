import { DEFAULT_SKILLS, SKILL_KEYS, type SkillKey } from "@/lib/prompt-skills";

export const BROWSER_SKILLS_KEY = "doubao-workbench-prompt-skills-v1";

export type BrowserSkill = typeof DEFAULT_SKILLS[SkillKey] & { key: SkillKey; updatedAt: string | null; isCustom: boolean };

export function readBrowserSkills(): BrowserSkill[] {
  let saved: Partial<Record<SkillKey, { content: string; updatedAt: string }>> = {};
  try { saved = JSON.parse(localStorage.getItem(BROWSER_SKILLS_KEY) || "{}"); } catch { /* use defaults */ }
  return SKILL_KEYS.map((key) => ({ key, ...DEFAULT_SKILLS[key], content: saved[key]?.content || DEFAULT_SKILLS[key].content, updatedAt: saved[key]?.updatedAt || null, isCustom: Boolean(saved[key]?.content) }));
}

export function readBrowserSkillContent(key: SkillKey) {
  return readBrowserSkills().find((skill) => skill.key === key)?.content || DEFAULT_SKILLS[key].content;
}

export function saveBrowserSkill(key: SkillKey, content: string) {
  const current = Object.fromEntries(readBrowserSkills().filter((skill) => skill.isCustom).map((skill) => [skill.key, { content: skill.content, updatedAt: skill.updatedAt }]));
  current[key] = { content, updatedAt: new Date().toISOString() };
  localStorage.setItem(BROWSER_SKILLS_KEY, JSON.stringify(current));
}

export function resetBrowserSkill(key: SkillKey) {
  const current = Object.fromEntries(readBrowserSkills().filter((skill) => skill.isCustom && skill.key !== key).map((skill) => [skill.key, { content: skill.content, updatedAt: skill.updatedAt }]));
  localStorage.setItem(BROWSER_SKILLS_KEY, JSON.stringify(current));
}
