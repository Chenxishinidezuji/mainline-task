const MAX_EVIDENCE_CHARS = 36000;

function shorten(value: string, limit: number) {
  const normalized = value.replace(/<br\s*\/?>/gi, "\n").replace(/\s+/g, " ").trim();
  return normalized.length > limit ? `${normalized.slice(0, limit)}…` : normalized;
}

/**
 * 将导出的 Markdown 表格压缩为画像分析所需的行为证据。
 * 用户输入优先保留；豆包回复只保留较短上下文，避免长答案拖慢模型调用。
 */
export function compactConversationEvidence(markdown: string) {
  const sections = markdown.split(/\n(?=# )/).filter(Boolean);
  const compacted = sections.map((section) => {
    const lines = section.split("\n");
    const title = lines.find((line) => line.startsWith("# ")) || "# 未命名对话";
    const rows = lines.filter((line) => /^\|.+\|$/.test(line) && !/^\|\s*(时间戳|---)/.test(line));
    const evidence = rows.map((row) => {
      const cells = row.split("|").slice(1, -1).map((cell) => cell.trim());
      if (cells.length < 3) return "";
      const [time, role, ...contentParts] = cells;
      const isUser = role === "用户";
      return `- [${time || "未显示"}] ${role || "未知角色"}：${shorten(contentParts.join("|"), isUser ? 1400 : 500)}`;
    }).filter(Boolean);
    return `${title}\n${evidence.join("\n")}`;
  }).join("\n\n");

  if (compacted.length <= MAX_EVIDENCE_CHARS) return compacted;
  const head = compacted.slice(0, Math.floor(MAX_EVIDENCE_CHARS * 0.55));
  const tail = compacted.slice(-Math.floor(MAX_EVIDENCE_CHARS * 0.45));
  return `${head}\n\n[中间较长的模型回复已压缩，保留开头与最近行为证据]\n\n${tail}`;
}
