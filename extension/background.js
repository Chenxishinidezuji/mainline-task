"use strict";

const ALLOWED_WEB_ORIGINS = new Set(["https://doubao-persona-lab.mandeluda.chatgpt.site", "http://localhost", "http://127.0.0.1"]);
const jobs = new Map();
const activeTabs = new Map();

function isAllowedSender(sender) { try { return ALLOWED_WEB_ORIGINS.has(new URL(sender.url || "").origin); } catch { return false; } }
function validateUrl(input) {
  const url = new URL(input);
  if (!/(^|\.)doubao\.com$/i.test(url.hostname) || !/^\/(?:chat|thread)\/[\w-]+\/?$/.test(url.pathname)) throw new Error("只支持豆包 chat/thread 对话链接");
  return url.toString();
}
function publicJob(job) { return { id: job.id, status: job.status, createdAt: job.createdAt, updatedAt: job.updatedAt, items: job.items }; }
async function persistJob(job) { job.updatedAt = new Date().toISOString(); jobs.set(job.id, job); await chrome.storage.session.set({ [`job:${job.id}`]: publicJob(job) }); }
async function readJob(id) { if (jobs.has(id)) return jobs.get(id); const stored = await chrome.storage.session.get(`job:${id}`); const job = stored[`job:${id}`]; if (job) jobs.set(id, job); return job || null; }
async function updateItem(job, index, patch) { job.items[index] = { ...job.items[index], ...patch }; await persistJob(job); }

function waitForTab(tabId, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error("页面加载超时")), timeoutMs);
    function finish(error) { clearTimeout(timeout); chrome.tabs.onUpdated.removeListener(listener); error ? reject(error) : resolve(); }
    function listener(updatedId, changeInfo) { if (updatedId === tabId && changeInfo.status === "complete") finish(); }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId, (tab) => { if (chrome.runtime.lastError) finish(new Error(chrome.runtime.lastError.message)); else if (tab.status === "complete") finish(); });
  });
}

function askContentScript(tabId, context = {}, timeoutMs = 150000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => finish(new Error("读取对话超时，请确认页面已登录且对话可正常打开")), timeoutMs);
    function finish(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      error ? reject(error) : resolve(value);
    }
    chrome.tabs.sendMessage(tabId, { type: "DOUBAO_EXPORT_CONVERSATION", ...context }, (response) => {
      if (chrome.runtime.lastError) return finish(new Error(chrome.runtime.lastError.message));
      if (!response?.ok) return finish(new Error(response?.error || "页面提取失败"));
      finish(null, response.data);
    });
  });
}

async function exportOne(input, context = {}) {
  const url = validateUrl(input);
  await context.onProgress?.({ progress: 10, status: "opening", detail: "正在打开豆包页面" });
  const parsed = new URL(url);
  const existing = await chrome.tabs.query({ url: `${parsed.origin}${parsed.pathname}*` });
  let tab = existing[0]; let created = false;
  if (!tab?.id) { tab = await chrome.tabs.create({ url, active: false }); created = true; }
  try {
    activeTabs.set(tab.id, { jobId: context.jobId, index: context.index });
    await waitForTab(tab.id);
    await context.onProgress?.({ progress: 25, status: "loaded", detail: "页面已加载" });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return await askContentScript(tab.id, { jobId: context.jobId, index: context.index });
  } finally {
    if (tab?.id) activeTabs.delete(tab.id);
    if (created && tab?.id) await chrome.tabs.remove(tab.id).catch(() => {});
  }
}

async function runJob(job) {
  job.status = "running"; await persistJob(job);
  for (let index = 0; index < job.items.length; index += 1) {
    try {
      const result = await exportOne(job.items[index].url, { jobId: job.id, index, onProgress: (progress) => updateItem(job, index, progress) });
      await updateItem(job, index, { progress: 100, status: "success", detail: "导出成功", result });
    } catch (error) {
      await updateItem(job, index, { status: "failed", detail: "导出失败", error: error instanceof Error ? error.message : "读取失败" });
    }
  }
  job.status = "complete"; await persistJob(job);
}

async function startJob(urls) {
  const id = crypto.randomUUID(); const now = new Date().toISOString();
  const job = { id, status: "queued", createdAt: now, updatedAt: now, items: urls.map((url, index) => ({ index, url, progress: 0, status: "queued", detail: "排队中" })) };
  await persistJob(job);
  runJob(job).catch(async (error) => { job.status = "failed"; job.error = error instanceof Error ? error.message : "任务执行失败"; await persistJob(job); });
  return job;
}

async function exportMany(urls) {
  const results = []; const failures = [];
  for (const input of urls) { try { results.push(await exportOne(input)); } catch (error) { failures.push({ url: input, reason: error instanceof Error ? error.message : "读取失败" }); } }
  return { results, failures };
}

chrome.runtime.onMessage.addListener((request, sender) => {
  if (request?.type !== "DOUBAO_EXPORT_PROGRESS" || !sender.tab?.id) return false;
  const context = activeTabs.get(sender.tab.id);
  if (!context || context.jobId !== request.jobId || context.index !== request.index) return false;
  readJob(context.jobId).then((job) => {
    if (!job) return;
    const progress = Math.max(job.items[context.index].progress || 0, Math.min(90, Number(request.progress) || 30));
    const knownStatuses = new Set(["loading-history", "collecting", "building"]);
    updateItem(job, context.index, { progress, status: knownStatuses.has(request.status) ? request.status : "collecting", detail: request.detail || "正在读取对话页面" });
  });
  return false;
});

chrome.runtime.onMessageExternal.addListener((request, sender, sendResponse) => {
  if (!isAllowedSender(sender)) return false;
  if (request?.type === "PING") { sendResponse({ ok: true, provider: "local-extension", version: chrome.runtime.getManifest().version, capabilities: ["export-jobs-v1"] }); return false; }
  if (request?.type === "START_EXPORT_JOB") {
    const urls = Array.isArray(request.urls) ? [...new Set(request.urls)].slice(0, 10) : [];
    if (!urls.length) { sendResponse({ ok: false, error: "请至少提供一个对话链接" }); return false; }
    startJob(urls).then((job) => sendResponse({ ok: true, job: publicJob(job) })).catch((error) => sendResponse({ ok: false, error: error.message })); return true;
  }
  if (request?.type === "GET_EXPORT_JOB") { readJob(String(request.jobId || "")).then((job) => sendResponse(job ? { ok: true, job: publicJob(job) } : { ok: false, error: "任务不存在或已过期" })); return true; }
  if (request?.type !== "EXPORT_URLS") return false;
  const urls = Array.isArray(request.urls) ? request.urls.slice(0, 10) : [];
  exportMany(urls).then((data) => sendResponse({ ok: true, ...data })).catch((error) => sendResponse({ ok: false, error: error.message || "批量读取失败" })); return true;
});

