import { NextResponse } from "next/server";
import { DEFAULT_SKILLS } from "@/lib/prompt-skills";

export const maxDuration = 60;

type Recommendation = { title: string; reason: string; todayNode: string; firstAction: string; evidence: string };

function validRecommendation(value: unknown): value is Recommendation {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return ["title", "reason", "todayNode", "firstAction", "evidence"].every((key) => typeof item[key] === "string" && String(item[key]).trim());
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { conversations?: { title?: string; markdown?: string }[]; portraitMarkdown?: string; latestPersonaMarkdown?: string; latestMainlineMarkdown?: string; answers?: { question?: string; answer?: string }[]; skillContent?: string };
    if (!body.conversations?.length) return NextResponse.json({ error: "请至少选择一份对话文件。" }, { status: 400 });
    if (body.conversations.length > 3) return NextResponse.json({ error: "一次最多选择三份对话文件。" }, { status: 400 });
    if (!body.portraitMarkdown?.trim()) return NextResponse.json({ error: "缺少人物画像，请返回第一步重新生成。" }, { status: 400 });
    if (!body.answers?.length) return NextResponse.json({ error: "请先完成决策问题。" }, { status: 400 });
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "DeepSeek 模型尚未配置：缺少 DEEPSEEK_API_KEY。" }, { status: 503 });
    const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
    const prompt = body.skillContent?.trim() && body.skillContent.length <= 30000 ? body.skillContent.trim() : DEFAULT_SKILLS.mainline.content;
    const personaBasis = body.portraitMarkdown?.trim() || body.latestPersonaMarkdown || "";
    const mainlineBasis = body.latestMainlineMarkdown?.trim() || "内容存档中暂无历史主线记录，本轮不强求引用。";
    const userInput = `## 本轮对话任务证据\n${body.conversations.map((item, index) => `### 文件 ${index + 1}：${item.title || "未命名"}\n${String(item.markdown || "").slice(0, 36000)}`).join("\n\n")}\n\n## 本地内容存档中的最新人物画像\n${personaBasis.slice(0, 30000)}\n\n## 本地内容存档中的最新主线状态\n${mainlineBasis.slice(0, 30000)}\n\n## 本轮决策答案\n${body.answers.map((item, index) => `${index + 1}. ${item.question}：${item.answer}`).join("\n")}`;
    const response = await fetch("https://api.deepseek.com/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ model, temperature: 0.2, response_format: { type: "json_object" }, messages: [{ role: "system", content: prompt }, { role: "user", content: userInput }] }) });
    const data = await response.json() as { choices?: { message?: { content?: string } }[]; error?: { message?: string } };
    if (!response.ok) throw new Error(data.error?.message || `DeepSeek 模型调用失败（HTTP ${response.status}）。`);
    const raw = data.choices?.[0]?.message?.content?.trim();
    if (!raw) throw new Error("DeepSeek 模型没有返回可用内容。");
    const parsed = JSON.parse(raw) as { recommendations?: unknown[] };
    const recommendations = parsed.recommendations?.filter(validRecommendation) || [];
    if (recommendations.length !== 3) throw new Error("DeepSeek 模型返回的推荐格式不完整，请重试。");
    return NextResponse.json({ recommendations, basis: { usedLatestPersona: Boolean(body.latestPersonaMarkdown?.trim()), usedLatestMainline: Boolean(body.latestMainlineMarkdown?.trim()) } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "主线推荐生成失败，请稍后重试。" }, { status: 500 });
  }
}
