(() => {
  "use strict";

  const BUTTON_ID = "local-doubao-md-export-button";
  const SUPPORTED_PATH = /^\/(?:chat\/[^/]+|thread\/[^/]+)\/?$/;
  const messages = [];
  const seen = new Set();

  function normalizeText(value) {
    return String(value || "")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function isVisible(element) {
    if (!(element instanceof HTMLElement)) return false;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";
  }

  function findRows() {
    const selectors = [
      ".v_list_row",
      "[class*='v_list_row']",
      ".list_items > div",
      "[class*='list_items'] > div"
    ];

    for (const selector of selectors) {
      const rows = Array.from(document.querySelectorAll(selector)).filter((row) => {
        const text = normalizeText(row.innerText || row.textContent);
        return text && isVisible(row) && !row.querySelector("textarea,input,[contenteditable='true']");
      });
      if (rows.length) return rows;
    }

    const assistantNodes = Array.from(document.querySelectorAll(
      ".flow-markdown-body,[class*='flow-markdown-body'],.md-box-root,[class*='md-box-root']"
    ));
    const userNodes = Array.from(document.querySelectorAll(
      "[class*='bg-g-send-msg-bubble'],[class*='text-g-send-msg-bubble'],[class*='send-msg-bubble']"
    ));
    const rows = [...assistantNodes, ...userNodes]
      .filter(isVisible)
      .map((node) => closestMessageContainer(node));
    return Array.from(new Set(rows)).sort((a, b) => {
      const position = a.compareDocumentPosition(b);
      return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
  }

  function closestMessageContainer(node) {
    let current = node;
    for (let depth = 0; current?.parentElement && depth < 6; depth += 1) {
      const parent = current.parentElement;
      if (parent.matches(".v_list_row,[class*='v_list_row']")) return parent;
      current = parent;
    }
    return node;
  }

  function isUserRow(row) {
    if (row.matches("[class*='send-msg-bubble']") || row.querySelector("[class*='send-msg-bubble']")) {
      return true;
    }
    return Array.from(row.querySelectorAll("div")).some((node) => {
      const className = ` ${String(node.className || "")} `;
      return className.includes(" justify-end ") && normalizeText(node.innerText || node.textContent);
    });
  }

  function findContentNode(row, role) {
    if (role === "assistant") {
      return row.matches(".flow-markdown-body,[class*='flow-markdown-body'],.md-box-root,[class*='md-box-root']")
        ? row
        : row.querySelector(".flow-markdown-body,[class*='flow-markdown-body'],.md-box-root,[class*='md-box-root']") || row;
    }
    const candidates = Array.from(row.querySelectorAll(
      "[class*='bg-g-send-msg-bubble'],[class*='text-g-send-msg-bubble'],[class*='send-msg-bubble']"
    ));
    if (row.matches("[class*='send-msg-bubble']")) candidates.push(row);
    return candidates
      .filter((node) => normalizeText(node.innerText || node.textContent))
      .sort((a, b) => normalizeText(a.innerText).length - normalizeText(b.innerText).length)[0] || row;
  }

  function extractTimestamp(row) {
    const timeNode = row.querySelector("time,[datetime],[class*='timestamp'],[class*='message-time'],[class*='msg-time']");
    const explicitValue = normalizeText(
      timeNode?.getAttribute?.("datetime") || timeNode?.innerText || timeNode?.textContent
    );
    if (explicitValue) return explicitValue;

    const timestampPattern = /^(?:(?:今天|昨天)\s+)?\d{1,2}:\d{2}(?::\d{2})?$|^\d{4}[年\-/]\d{1,2}[月\-/]\d{1,2}日?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/;
    const timestampLine = String(row.innerText || row.textContent || "")
      .split("\n")
      .map((line) => line.trim())
      .find((line) => timestampPattern.test(line));
    return timestampLine || "未显示";
  }

  function collectVisible() {
    for (const row of findRows()) {
      const role = isUserRow(row) ? "user" : "assistant";
      const contentNode = findContentNode(row, role);
      const text = normalizeText(contentNode.innerText || contentNode.textContent);
      if (!text || ["新对话", "聊聊新话题", "发送", "搜索…"].includes(text)) continue;
      const key = `${role}\n${text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      messages.push({ timestamp: extractTimestamp(row), role, text });
    }
  }

  function isScrollable(element) {
    if (!(element instanceof HTMLElement)) return false;
    const style = getComputedStyle(element);
    return /(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 80;
  }

  function findScroller() {
    const preferred = Array.from(document.querySelectorAll(
      ".v_list_scroller,[class*='v_list_scroller'],[class*='scroller']"
    )).filter(isScrollable);
    if (preferred.length) return preferred.sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    return Array.from(document.querySelectorAll("body *"))
      .filter(isScrollable)
      .sort((a, b) => b.scrollHeight - a.scrollHeight)[0] || document.scrollingElement;
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function settle(scroller) {
    let stable = 0;
    let previousTop = -1;
    let previousHeight = -1;
    for (let index = 0; index < 12; index += 1) {
      await wait(120);
      if (Math.abs(scroller.scrollTop - previousTop) < 2 && Math.abs(scroller.scrollHeight - previousHeight) < 2) {
        stable += 1;
      } else {
        stable = 0;
      }
      previousTop = scroller.scrollTop;
      previousHeight = scroller.scrollHeight;
      if (stable >= 2) break;
    }
  }

  async function collectWholeConversation(report) {
    messages.length = 0;
    seen.clear();
    const scroller = findScroller();
    if (!scroller) {
      collectVisible();
      return;
    }

    const originalTop = scroller.scrollTop;
    let unchanged = 0;
    let previousHeight = scroller.scrollHeight;

    report({ status: "loading-history", progress: 35, detail: "正在加载较早内容" });
    for (let step = 0; step < 120; step += 1) {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
      await settle(scroller);
      if (scroller.scrollTop <= 2 && Math.abs(scroller.scrollHeight - previousHeight) < 2) unchanged += 1;
      else unchanged = 0;
      previousHeight = scroller.scrollHeight;
      report({ status: "loading-history", progress: Math.min(48, 35 + Math.floor(step / 10)), detail: "正在加载较早内容" });
      if (unchanged >= 3) break;
    }

    report({ status: "collecting", progress: 50, detail: "正在按顺序收集" });
    scroller.scrollTop = 0;
    await settle(scroller);
    for (let screen = 0; screen < 300; screen += 1) {
      const beforeTop = scroller.scrollTop;
      collectVisible();
      const denominator = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      const ratio = Math.min(1, Math.max(0, scroller.scrollTop / denominator));
      report({ status: "collecting", progress: 50 + Math.round(ratio * 30), detail: `已识别 ${messages.length} 条消息` });
      scroller.scrollTop += Math.max(360, scroller.clientHeight * 0.72);
      scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
      await settle(scroller);
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      if (atBottom || Math.abs(scroller.scrollTop - beforeTop) < 2) {
        collectVisible();
        break;
      }
    }

    scroller.scrollTop = originalTop;
    scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
  }

  function toMarkdown() {
    const ordered = messages.slice();
    const lines = [
      "| 时间戳 | 用户角色 | 输入或输出内容 |",
      "| --- | --- | --- |"
    ];

    ordered.forEach((message) => {
      lines.push([
        escapeMarkdownTableCell(message.timestamp || "未显示"),
        message.role === "user" ? "用户" : "豆包",
        escapeMarkdownTableCell(message.text)
      ].join(" | ").replace(/^/, "| ").replace(/$/, " |"));
    });
    return lines.join("\n");
  }

  function escapeMarkdownTableCell(value) {
    return String(value || "")
      .replace(/\\/g, "\\\\")
      .replace(/\|/g, "\\|")
      .replace(/\r?\n/g, "<br>")
      .trim();
  }

  function safeFilename() {
    const title = normalizeText(document.title || "豆包对话")
      .replace(/[\\/:*?"<>|]/g, "-")
      .slice(0, 60) || "豆包对话";
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    return `${title}-${stamp}.md`;
  }

  function downloadMarkdown(content) {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = safeFilename();
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function exportConversationForBridge(request) {
    const report = (payload) => {
      if (!request?.jobId) return;
      chrome.runtime.sendMessage({ type: "DOUBAO_EXPORT_PROGRESS", jobId: request.jobId, index: request.index, ...payload });
    };
    await collectWholeConversation(report);
    if (!messages.length) throw new Error("没有识别到对话内容，请确认页面已加载完成");
    report({ status: "building", progress: 90, detail: "正在生成 Markdown" });
    return {
      title: normalizeText(document.title || "豆包对话"),
      url: location.href,
      messages: messages.map((message) => ({ ...message })),
      markdown: toMarkdown()
    };
  }

  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request?.type !== "DOUBAO_EXPORT_CONVERSATION") return false;
    exportConversationForBridge(request)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error) => sendResponse({ ok: false, error: error instanceof Error ? error.message : "导出失败" }));
    return true;
  });

  function installButton() {
    const supported = SUPPORTED_PATH.test(location.pathname);
    document.getElementById(BUTTON_ID)?.remove();
    if (!supported) return;

    const button = document.createElement("button");
    button.id = BUTTON_ID;
    button.textContent = "导出当前对话 MD";
    button.type = "button";
    button.style.cssText = [
      "position:fixed", "right:20px", "top:72px", "z-index:2147483647",
      "padding:10px 16px", "border:0", "border-radius:999px",
      "background:#2563eb", "color:white", "font-size:14px", "font-weight:600",
      "box-shadow:0 8px 24px rgba(37,99,235,.28)", "cursor:pointer"
    ].join(";");

    button.addEventListener("click", async () => {
      if (button.disabled) return;
      button.disabled = true;
      const report = (payload) => { button.textContent = typeof payload === "string" ? payload : payload.detail; };
      try {
        await collectWholeConversation(report);
        if (!messages.length) throw new Error("没有识别到对话内容");
        downloadMarkdown(toMarkdown());
        report(`已导出 ${messages.length} 条`);
      } catch (error) {
        console.error("[豆包 MD 导出]", error);
        report(`导出失败：${error.message}`);
      } finally {
        await wait(1800);
        button.disabled = false;
        button.textContent = "导出当前对话 MD";
      }
    });

    document.body.appendChild(button);
  }

  let lastUrl = location.href;
  installButton();
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      installButton();
    }
  }, 800);
})();

