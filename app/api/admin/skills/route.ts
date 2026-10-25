import { NextResponse } from "next/server";
import { DEFAULT_SKILLS, SKILL_KEYS } from "@/lib/prompt-skills";

export async function GET() {
  try {
    return NextResponse.json({ skills: SKILL_KEYS.map((key) => ({ key, ...DEFAULT_SKILLS[key], updatedAt: null, isCustom: false })) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "读取 Skill 失败。" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  void request;
  return NextResponse.json({ error: "公开版 Skill 由浏览器本地保存，请通过管理页面修改。" }, { status: 410 });
}

export async function DELETE(request: Request) {
  void request;
  return NextResponse.json({ error: "公开版 Skill 由浏览器本地恢复，请通过管理页面操作。" }, { status: 410 });
}
