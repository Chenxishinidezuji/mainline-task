import { NextResponse } from "next/server";

type Row = { timestamp: string; role: "用户" | "豆包"; content: string; source: string };
type UnknownRecord = Record<string, unknown>;

function decodeAttribute(value: string) {
  return value.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
}

function deepFindMessageList(value: unknown, depth = 0): UnknownRecord[] | null {
  if (depth > 12 || value == null) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      try { return deepFindMessageList(JSON.parse(trimmed), depth + 1); } catch { return null; }
    }
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) { const found = deepFindMessageList(item, depth + 1); if (found) return found; }
    return null;
  }
  if (typeof value === "object") {
    const object = value as UnknownRecord;
    if (Array.isArray(object.message_list)) return object.message_list as UnknownRecord[];
    for (const child of Object.values(object)) { const found = deepFindMessageList(child, depth + 1); if (found) return found; }
  }
  return null;
}

function findMessages(html: string): UnknownRecord[] {
  const tags = html.match(/<script\b[^>]*data-fn-name=["'](?:mergeLoaderData|r)["'][^>]*>/g) || [];
  for (const tag of tags) {
    const attribute = tag.match(/data-fn-args=(?:"([^"]*)"|'([^']*)')/);
    if (!attribute) continue;
    try {
      const args = JSON.parse(decodeAttribute(attribute[1] ?? attribute[2])) as unknown[];
      const nestedMessages = deepFindMessageList(args);
      if (nestedMessages) return nestedMessages;
      const directPayload = args[2] as { data?: { message_snapshot?: { message_list?: UnknownRecord[] }; share_info?: { message_snapshot?: { message_list?: UnknownRecord[] } } } } | undefined;
      const directMessages = directPayload?.data?.message_snapshot?.message_list ?? directPayload?.data?.share_info?.message_snapshot?.message_list;
      if (Array.isArray(directMessages)) return directMessages;
      const loaders = Array.isArray(args[1]) ? args[1] as UnknownRecord[] : [];
      const shareInfo = loaders.find((item) => item.key === "shareInfo");
      const routerArgs = shareInfo?.routerDataFnArgs;
      if (!Array.isArray(routerArgs) || typeof routerArgs[0] !== "string") continue;
      const payload = JSON.parse(routerArgs[0]) as { data?: { share_info?: { message_snapshot?: { message_list?: UnknownRecord[] } } } };
      const messages = payload.data?.share_info?.message_snapshot?.message_list;
      if (Array.isArray(messages)) return messages;
    } catch { /* another loader block may contain the usable payload */ }
  }
  throw new Error("页面中没有找到公开对话数据，链接可能失效或页面结构已变化。");
}

function collectText(value: unknown, output: string[] = []): string[] {
  if (!value) return output;
  if (Array.isArray(value)) { value.forEach((item) => collectText(item, output)); return output; }
  if (typeof value !== "object") return output;
  const object = value as UnknownRecord;
  if (typeof object.text === "string" && object.text.trim()) output.push(object.text.trim());
  for (const [key, child] of Object.entries(object)) {
    if (key !== "text" && (typeof child === "object" || Array.isArray(child))) collectText(child, output);
  }
  return output;
}

function messageText(message: UnknownRecord) {
  const blocks = collectText(message.content_block);
  if (blocks.length) return [...new Set(blocks)].join("\n\n");
  if (typeof message.content === "string") {
    try {
      const parsed = JSON.parse(message.content);
      const parts = collectText(parsed);
      if (parts.length) return [...new Set(parts)].join("\n\n");
    } catch { if (message.content.trim()) return message.content.trim(); }
  }
  return typeof message.brief === "string" ? message.brief.trim() : "";
}

function formatTime(value: unknown) {
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw <= 0) return "未显示";
  const date = new Date(raw < 1e12 ? raw * 1000 : raw);
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(date).replaceAll("/", "-");
}

function escapeCell(value: string) { return value.replaceAll("\\", "\\\\").replaceAll("|", "\\|").replace(/\r?\n/g, "<br>"); }
function toMarkdown(rows: Row[]) {
  return ["| 时间戳 | 用户角色 | 输入或输出内容 |", "| --- | --- | --- |", ...rows.map((row) => `| ${escapeCell(row.timestamp)} | ${row.role} | ${escapeCell(row.content)} |`)].join("\n");
}

async function fetchPublicMessages(url: URL) {
  const headerVariants: HeadersInit[] = [
    {
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.7",
      "Referer": "https://www.doubao.com/",
    },
    { "User-Agent": "curl/8.7.1", "Accept": "text/html,*/*" },
    {
      "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "zh-CN,zh;q=0.9",
    },
  ];
  const diagnostics: string[] = [];
  for (let index = 0; index < headerVariants.length; index++) {
    const attemptUrl = new URL(url);
    if (index > 0) attemptUrl.searchParams.set("export_retry", String(index));
    try {
      const response = await fetch(attemptUrl.toString(), { cache: "no-store", redirect: "follow", headers: headerVariants[index] });
      const html = await response.text();
      if (!response.ok) { diagnostics.push(`HTTP ${response.status}`); continue; }
      try { return findMessages(html); }
      catch { diagnostics.push(`尝试${index + 1}: ${html.length}字节/${html.includes("message_snapshot") ? "有" : "无"}消息标记`); }
    } catch (error) { diagnostics.push(error instanceof Error ? error.message : "网络错误"); }
  }
  throw new Error(`豆包未向云端返回公开对话数据（${diagnostics.join("；")}）`);
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { urls?: string | string[] };
    const raw = Array.isArray(body.urls) ? body.urls : String(body.urls || "").split(/\s+/);
    const urls = [...new Set(raw.map((item) => item.trim()).filter(Boolean))];
    if (!urls.length) return NextResponse.json({ error: "请至少输入一个豆包分享链接。" }, { status: 400 });
    if (urls.length > 10) return NextResponse.json({ error: "一次最多处理 10 个链接。" }, { status: 400 });
    const rows: Row[] = [];
    const failures: { url: string; reason: string }[] = [];
    for (const input of urls) {
      let url: URL;
      try { url = new URL(input); } catch { return NextResponse.json({ error: `链接格式不正确：${input}` }, { status: 400 }); }
      if (!/(^|\.)doubao\.com$/i.test(url.hostname) || !/^\/thread\/[\w-]+\/?$/.test(url.pathname)) {
        return NextResponse.json({ error: "目前只支持豆包公开分享链接（doubao.com/thread/...）。私人 /chat/ 链接请先在豆包内生成分享链接。" }, { status: 400 });
      }
      try {
        const messages = (await fetchPublicMessages(url)).sort((a, b) => Number(a.index_in_conv || 0) - Number(b.index_in_conv || 0));
        let extracted = 0;
        for (const message of messages) {
          const content = messageText(message);
          if (content) { rows.push({ timestamp: formatTime(message.create_time), role: Number(message.user_type) === 1 ? "用户" : "豆包", content, source: url.toString() }); extracted++; }
        }
        if (!extracted) throw new Error("页面中没有可导出的文本消息");
      } catch (error) {
        failures.push({ url: url.toString(), reason: error instanceof Error ? error.message : "读取失败" });
      }
    }
    if (!rows.length) return NextResponse.json({ error: `全部链接读取失败：${failures.map((item) => `${item.url}（${item.reason}）`).join("；")}`, failures }, { status: 422 });
    return NextResponse.json({ records: rows, markdown: toMarkdown(rows), sources: urls.length - failures.length, requestedSources: urls.length, failures });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "读取失败，请稍后重试。" }, { status: 500 });
  }
}
