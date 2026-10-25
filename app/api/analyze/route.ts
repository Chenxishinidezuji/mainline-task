import { NextResponse } from "next/server";
import { DEFAULT_SKILLS } from "@/lib/prompt-skills";

export const maxDuration = 60;
import { compactConversationEvidence } from "@/lib/conversation-evidence";

const MODEL_TIMEOUT_MS = 42000;

export async function POST(request: Request) {
  try {
    const { conversationMarkdown, skillContent } = await request.json() as { conversationMarkdown?: string; skillContent?: string };
    if (!conversationMarkdown?.trim()) return NextResponse.json({ error: "请先读取对话，再生成人物分析。" }, { status: 400 });
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "DeepSeek 模型尚未配置：缺少 DEEPSEEK_API_KEY。对话导出功能仍可正常使用。" }, { status: 503 });
    const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
    const prompt = skillContent?.trim() && skillContent.length <= 30000 ? skillContent.trim() : DEFAULT_SKILLS.persona.content;
    const evidence = compactConversationEvidence(conversationMarkdown);
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
      body: JSON.stringify({ model, temperature: 0.2, max_tokens: 1800, messages: [{ role: "system", content: prompt }, { role: "user", content: `以下是从对话中提取的行为证据。用户输入优先，较长的模型回复已压缩。请直接输出要求的 Markdown，不要复述材料：\n\n${evidence}` }] }),
    });
    const responseText = await response.text();
    let data: { choices?: { message?: { content?: string } }[]; error?: { message?: string } } = {};
    try { data = JSON.parse(responseText); }
    catch { throw new Error(`DeepSeek 返回了无法解析的响应（HTTP ${response.status}），请稍后重试。`); }
    if (!response.ok) throw new Error(data.error?.message || `DeepSeek 模型调用失败（HTTP ${response.status}）。`);
    const markdown = data.choices?.[0]?.message?.content?.trim();
    if (!markdown) throw new Error("DeepSeek 模型没有返回可用内容。");
    return NextResponse.json({ markdown });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return NextResponse.json({ error: timedOut ? "人物画像生成超过 42 秒，已停止本次请求。请直接重试；对话文件已保留，无需重新爬取。" : error instanceof Error ? error.message : "分析失败，请稍后重试。" }, { status: timedOut ? 504 : 500 });
  }
}
