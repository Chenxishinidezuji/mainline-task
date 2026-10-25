"use client";

import { useEffect, useMemo, useState } from "react";
import { Archive, ArrowLeft, ArrowRight, ChevronDown, Download, Eye, LoaderCircle, Settings2, Sparkles, Target } from "lucide-react";
import { SkillAdmin } from "@/components/skill-admin";
import { readBrowserSkillContent } from "@/lib/browser-skill-store";

type ExtensionMessage = { timestamp?: string; role?: "user" | "assistant"; text?: string };
type ExtensionResult = { url?: string; title?: string; markdown?: string; messages?: ExtensionMessage[] };
type ConversationFile = { id: string; title: string; url: string; markdown: string; messageCount: number; createdAt: string };
type Recommendation = { title: string; reason: string; todayNode: string; firstAction: string; evidence: string };
type ArchiveType = "对话导出" | "个人画像" | "主线推荐";
type ArchiveItem = { id: string; name: string; type: ArchiveType; createdAt: string; content: string };
type ArchiveHeads = { personaId: string | null; mainlineId: string | null };
type ExportTask = { index: number; url: string; progress: number; status: string; detail: string; error?: string; result?: ExtensionResult };
type ExportJob = { id: string; status: string; createdAt?: string; items: ExportTask[] };
type AnalysisTask = { visible: boolean; progress: number; status: string };
type ExtensionProvider = { id: string; version: string; local: boolean; supportsJobs: boolean };

const LOCAL_EXTENSION_ID = "khffoinodfnbohoocobalnajlbkebggo";
const OFFICIAL_EXTENSION_ID = process.env.NEXT_PUBLIC_DOUBAO_EXTENSION_ID || "";
const ARCHIVE_KEY = "doubao-workbench-local-archives-v1";
const ARCHIVE_HEADS_KEY = "doubao-workbench-latest-archives-v1";
const EMPTY_HEADS: ArchiveHeads = { personaId: null, mainlineId: null };
const QUESTIONS = [
  { title: "这周你判断“最重要”的首要标准是什么？", options: ["最快产出一个可展示结果", "对长期能力积累价值最大", "有明确截止时间或外部承诺", "能解除其他任务的阻塞"] },
  { title: "你这周实际上能投入多少整块时间？", options: ["少于 2 小时", "2—4 小时", "4—8 小时", "8 小时以上"] },
  { title: "哪类任务最容易让你迟迟不开工？", options: ["目标太大，不知道第一步", "缺少真实数据或外部反馈", "需要持续输出，短期看不到结果", "同时有多个方向，无法取舍"] },
  { title: "做完什么结果，最能证明本周真的推进了？", options: ["可现场演示的产品闭环", "一篇可公开发布的文章", "一份完成投递的简历", "一次真实用户反馈"] },
];

function extensionIds() { return [...new Set([OFFICIAL_EXTENSION_ID, LOCAL_EXTENSION_ID].filter(Boolean))]; }
function sendExtensionMessage(extensionId: string, message: object): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const runtime = (window as typeof window & { chrome?: { runtime?: { lastError?: { message?: string }; sendMessage: (...args: unknown[]) => void } } }).chrome?.runtime;
    if (!runtime?.sendMessage) return reject(new Error("当前浏览器不支持 Chrome 扩展通信"));
    runtime.sendMessage(extensionId, message, (response: Record<string, unknown> | undefined) => {
      const error = runtime.lastError;
      if (error) {
        const detail = error.message || "";
        const interrupted = /message port closed|receiving end does not exist/i.test(detail);
        reject(new Error(interrupted ? "插件通信已中断。请在 chrome://extensions/ 中重新加载 v0.4.1 插件，然后刷新当前页面。" : detail || "扩展不可用"));
      }
      else if (!response?.ok) reject(new Error(String(response?.error || "扩展调用失败")));
      else resolve(response);
    });
  });
}
async function findExtension(): Promise<ExtensionProvider | null> {
  for (const id of extensionIds()) {
    try {
      const reply = await sendExtensionMessage(id, { type: "PING" });
      const capabilities = Array.isArray(reply.capabilities) ? reply.capabilities.map(String) : [];
      return { id, version: String(reply.version || "未知"), local: id === LOCAL_EXTENSION_ID, supportsJobs: capabilities.includes("export-jobs-v1") };
    }
    catch { /* try next */ }
  }
  return null;
}
function extensionStatusText(provider: ExtensionProvider | null) {
  if (!provider) return "未检测到插件";
  const label = provider.local ? "本地开发版" : "正式版";
  return provider.supportsJobs ? `${label}插件 v${provider.version} 已连接` : `${label}插件 v${provider.version} 需更新至 v0.4.1`;
}
function rowsToMarkdown(messages: ExtensionMessage[]) {
  const escape = (value: string) => value.replaceAll("\\", "\\\\").replaceAll("|", "\\|").replace(/\r?\n/g, "<br>");
  return ["| 时间戳 | 用户角色 | 输入或输出内容 |", "| --- | --- | --- |", ...messages.filter((item) => item.text).map((item) => `| ${escape(item.timestamp || "未显示")} | ${item.role === "user" ? "用户" : "豆包"} | ${escape(item.text || "")} |`)].join("\n");
}
function safeTitle(value: string, fallback = "豆包对话") { return value.replace(/\s*[-–—|]\s*豆包.*$/i, "").replace(/[\\/:*?"<>|]/g, "").trim().slice(0, 40) || fallback; }
function timestamp(date = new Date()) { const two = (n: number) => String(n).padStart(2, "0"); return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}_${two(date.getHours())}${two(date.getMinutes())}`; }
function displayTime(value: string) { return new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value)); }
function downloadMarkdown(title: string, content: string) { const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = `${timestamp()}_${safeTitle(title)}.md`; link.click(); URL.revokeObjectURL(url); }
function recommendationMarkdown(items: Recommendation[]) { return items.map((item, index) => `# ${index + 1}. ${item.title}\n\n## 推荐原因\n\n${item.reason}\n\n## 今天必须先推进的节点\n\n${item.todayNode}\n\n## 25 分钟内的第一个动作\n\n${item.firstAction}\n\n## 完成证据\n\n${item.evidence}`).join("\n\n---\n\n"); }
function wait(ms: number) { return new Promise((resolve) => setTimeout(resolve, ms)); }
async function readApiJson(response: Response) {
  const text = await response.text();
  try { return JSON.parse(text) as Record<string, any>; }
  catch {
    const isHtml = /^\s*</.test(text);
    throw new Error(isHtml ? `服务响应超时或暂时不可用（HTTP ${response.status}），请稍后重试。` : "服务返回了无法识别的数据，请稍后重试。");
  }
}
function readLocalArchives(): ArchiveItem[] { try { return JSON.parse(localStorage.getItem(ARCHIVE_KEY) || "[]"); } catch { return []; } }
function readArchiveHeads(): ArchiveHeads { try { return { ...EMPTY_HEADS, ...JSON.parse(localStorage.getItem(ARCHIVE_HEADS_KEY) || "{}") }; } catch { return EMPTY_HEADS; } }
function limitArchives(items: ArchiveItem[]) {
  const sorted = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const keepFive = (type: ArchiveType) => new Set(sorted.filter((item) => item.type === type).slice(0, 5).map((item) => item.id));
  const persona = keepFive("个人画像"), mainline = keepFive("主线推荐");
  return sorted.filter((item) => item.type === "对话导出" || persona.has(item.id) || mainline.has(item.id));
}
function persistArchives(items: ArchiveItem[]) {
  let next = limitArchives(items);
  while (true) {
    try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify(next)); return next; }
    catch {
      const oldestConversation = next.map((item, index) => ({ item, index })).filter(({ item }) => item.type === "对话导出").at(-1);
      if (!oldestConversation) return next;
      next = next.filter((_, index) => index !== oldestConversation.index);
    }
  }
}
function fileFromTask(job: ExportJob, task: ExportTask): ConversationFile | null {
  if (task.status !== "success" || !task.result) return null;
  const result = task.result, messages = result.messages || [], markdown = result.markdown || rowsToMarkdown(messages);
  if (!markdown) return null;
  return { id: `${job.id}-${task.index}`, title: safeTitle(result.title || `豆包对话 ${task.index + 1}`), url: result.url || task.url, markdown, messageCount: messages.filter((item) => item.text).length, createdAt: job.createdAt || new Date().toISOString() };
}

export default function Home() {
  const [view, setView] = useState<"flow" | "archive" | "skills">("flow");
  const [step, setStep] = useState(1);
  const [urls, setUrls] = useState("");
  const [files, setFiles] = useState<ConversationFile[]>([]);
  const [portrait, setPortrait] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>(QUESTIONS.map((question) => question.options[0]));
  const [questionIndex, setQuestionIndex] = useState(0);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [archives, setArchives] = useState<ArchiveItem[]>(() => typeof window === "undefined" ? [] : readLocalArchives());
  const [archiveHeads, setArchiveHeads] = useState<ArchiveHeads>(() => typeof window === "undefined" ? EMPTY_HEADS : readArchiveHeads());
  const [exportJob, setExportJob] = useState<ExportJob | null>(null);
  const [analysisTask, setAnalysisTask] = useState<AnalysisTask>({ visible: false, progress: 0, status: "等待对话导出" });
  const [filter, setFilter] = useState("全部");
  const [preview, setPreview] = useState<{ title: string; content: string } | null>(null);
  const [busy, setBusy] = useState<"crawl" | "analyze" | "recommend" | "">("");
  const [notice, setNotice] = useState("");
  const [extensionStatus, setExtensionStatus] = useState("正在检测本地插件…");
  const [savedRecommendation, setSavedRecommendation] = useState<ArchiveItem | null>(null);
  const linkCount = useMemo(() => urls.split(/\s+/).filter(Boolean).length, [urls]);
  const chosenFiles = useMemo(() => files.filter((file) => selectedIds.includes(file.id)), [files, selectedIds]);
  const visibleArchives = filter === "全部" ? archives : archives.filter((item) => item.type === filter);
  const latestPersona = archives.find((item) => item.id === archiveHeads.personaId && item.type === "个人画像");
  const latestMainline = archives.find((item) => item.id === archiveHeads.mainlineId && item.type === "主线推荐");

  useEffect(() => { findExtension().then((provider) => setExtensionStatus(extensionStatusText(provider))); }, []);

  function addArchives(items: ArchiveItem[]) {
    setArchives((current) => persistArchives([...items, ...current.filter((old) => !items.some((item) => item.id === old.id))]));
    const persona = items.find((item) => item.type === "个人画像"), mainline = items.find((item) => item.type === "主线推荐");
    if (persona || mainline) setArchiveHeads((current) => {
      const next = { personaId: persona?.id || current.personaId, mainlineId: mainline?.id || current.mainlineId };
      localStorage.setItem(ARCHIVE_HEADS_KEY, JSON.stringify(next));
      return next;
    });
  }
  function syncCompletedFiles(job: ExportJob) {
    const completed = job.items.map((task) => fileFromTask(job, task)).filter((file): file is ConversationFile => Boolean(file));
    setFiles(completed);
    if (completed.length) addArchives(completed.map((file) => ({ id: file.id, name: `${timestamp(new Date(file.createdAt))}_${file.title}.md`, type: "对话导出", createdAt: file.createdAt, content: file.markdown })));
    return completed;
  }
  async function analyzeConversationFiles(inputFiles: ConversationFile[]) {
    setAnalysisTask({ visible: true, progress: 15, status: "正在整理分析材料" });
    await wait(150);
    setAnalysisTask({ visible: true, progress: 50, status: "正在调用 DeepSeek 分析" });
    try {
      const analysisResponse = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationMarkdown: inputFiles.map((file) => `# ${file.title}\n\n${file.markdown}`).join("\n\n---\n\n"), skillContent: readBrowserSkillContent("persona") }) });
      const analysisData = await readApiJson(analysisResponse);
      if (!analysisResponse.ok) throw new Error(String(analysisData.error || "未知错误"));
      setAnalysisTask({ visible: true, progress: 90, status: "正在生成 Markdown 并保存到本地存档" });
      const now = new Date(), personaItem: ArchiveItem = { id: `persona-${now.getTime()}`, name: `${timestamp(now)}_个人画像分析.md`, type: "个人画像", createdAt: now.toISOString(), content: String(analysisData.markdown || "") };
      setPortrait(personaItem.content); addArchives([personaItem]);
      setAnalysisTask({ visible: true, progress: 100, status: "人物画像生成成功" });
      return personaItem;
    } catch (error) {
      const message = error instanceof Error ? error.message : "未知错误";
      setAnalysisTask({ visible: true, progress: 50, status: `生成失败：${message}` });
      throw error;
    }
  }
  async function retryAnalysis() {
    if (!files.length) return;
    setBusy("analyze"); setNotice("");
    try { await analyzeConversationFiles(files); setNotice("人物画像已重新生成，对话文件没有重复爬取。"); }
    catch (error) { setNotice(`人物画像生成失败：${error instanceof Error ? error.message : "未知错误"}`); }
    finally { setBusy(""); }
  }
  async function generatePortrait() {
    if (!files.length) return;
    setBusy("analyze"); setNotice(""); setPortrait("");
    try { await analyzeConversationFiles(files); setNotice("已根据本轮对话生成新的个人画像。"); }
    catch (error) { setNotice(`人物画像生成失败：${error instanceof Error ? error.message : "未知错误"}`); }
    finally { setBusy(""); }
  }
  function continueWithLatestPersona() {
    if (!latestPersona) return;
    setPortrait(latestPersona.content); setAnalysisTask({ visible: true, progress: 100, status: "已使用内容存档中的最新个人画像" }); setQuestionIndex(0); setStep(2); setNotice("");
  }
  function startNewRound() {
    setUrls(""); setFiles([]); setPortrait(""); setSelectedIds([]); setAnswers(QUESTIONS.map((question) => question.options[0])); setQuestionIndex(0); setRecommendations([]); setExportJob(null); setAnalysisTask({ visible: false, progress: 0, status: "等待对话导出" }); setSavedRecommendation(null); setNotice(""); setBusy(""); setView("flow"); setStep(1); window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function crawlConversations() {
    setBusy("crawl"); setNotice(""); setFiles([]); setPortrait(""); setRecommendations([]); setSavedRecommendation(null); setStep(1); setExportJob(null); setAnalysisTask({ visible: false, progress: 0, status: "等待对话导出" });
    try {
      const provider = await findExtension();
      if (!provider) throw new Error("未检测到豆包导出插件。请在 chrome://extensions/ 重新加载本地 doubao-md-exporter 文件夹后刷新页面。");
      if (!provider.supportsJobs) throw new Error(`检测到插件 v${provider.version}，但版本过旧。请在 chrome://extensions/ 中重新加载 doubao-md-exporter，确认版本为 v0.4.1 后刷新页面。`);
      const urlList = [...new Set(urls.split(/\s+/).map((item) => item.trim()).filter(Boolean))];
      if (urlList.length > 10) throw new Error("一次最多处理 10 个链接。");
      const started = await sendExtensionMessage(provider.id, { type: "START_EXPORT_JOB", urls: urlList });
      let job = started.job as ExportJob;
      if (!job?.id) throw new Error("插件未返回任务编号，请重新加载 v0.4.0 以上插件。");
      setExportJob(job); syncCompletedFiles(job);
      while (!["complete", "failed"].includes(job.status)) {
        await wait(400);
        const status = await sendExtensionMessage(provider.id, { type: "GET_EXPORT_JOB", jobId: job.id });
        job = status.job as ExportJob;
        setExportJob(job); syncCompletedFiles(job);
      }
      const nextFiles = syncCompletedFiles(job);
      if (!nextFiles.length) throw new Error("所有链接都未读取到对话消息。请根据卡片中的失败原因检查链接和登录状态。");
      setSelectedIds(nextFiles.slice(0, 3).map((file) => file.id));
      const failures = job.items.filter((item) => item.status === "failed");
      setNotice(`已生成 ${nextFiles.length} 份对话文件${failures.length ? `，另有 ${failures.length} 个链接读取失败` : ""}。请决定是否生成新的个人画像。`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "读取失败"); }
    finally { setBusy(""); }
  }
  function toggleFile(id: string) { setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length < 3 ? [...current, id] : current); }
  async function generateRecommendations() {
    setBusy("recommend"); setNotice("");
    try {
      const response = await fetch("/api/recommend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversations: chosenFiles.map((file) => ({ title: file.title, markdown: file.markdown })), portraitMarkdown: portrait, latestPersonaMarkdown: latestPersona?.content || "", latestMainlineMarkdown: latestMainline?.content || "", answers: QUESTIONS.map((question, index) => ({ question: question.title, answer: answers[index] })), skillContent: readBrowserSkillContent("mainline") }) });
      const data = await readApiJson(response);
      if (!response.ok) throw new Error(data.error || "主线推荐生成失败");
      const now = new Date(), item: ArchiveItem = { id: `mainline-${now.getTime()}`, name: `${timestamp(now)}_${safeTitle(data.recommendations[0]?.title || "主线推荐")}.md`, type: "主线推荐", createdAt: now.toISOString(), content: recommendationMarkdown(data.recommendations) };
      setRecommendations(data.recommendations); setSavedRecommendation(item); addArchives([item]); setStep(3);
    } catch (error) { setNotice(error instanceof Error ? error.message : "主线推荐生成失败"); }
    finally { setBusy(""); }
  }

  return <div className="app-shell">
    <aside className="sidebar"><div className="logo">豆</div><button className={view === "flow" ? "active" : ""} onClick={() => setView("flow")} title="主线任务确定"><Target /></button><button className={view === "archive" ? "active" : ""} onClick={() => setView("archive")} title="内容存档"><Archive /></button><button className={view === "skills" ? "active" : ""} onClick={() => setView("skills")} title="Skill 管理"><Settings2 /></button><small>{extensionStatus}</small></aside>
    <main className="main-area">
      <header className="topbar"><h1>{view === "flow" ? "主线任务确定工作台" : view === "archive" ? "内容存档" : "Skill 管理后台"}</h1><span className={extensionStatus.includes("已连接") ? "connected" : "disconnected"}>● {extensionStatus}</span></header>
      {view === "flow" ? <>
        <div className="steps">{["对话资料与画像", "判断与排序", "推荐结果"].map((label, index) => <div key={label} className={`step ${step === index + 1 ? "active" : ""} ${step > index + 1 ? "done" : ""}`}><b>0{index + 1}</b>{label}</div>)}</div>
        {step === 1 && <section><div className="section-heading"><h2>准备本次决策资料</h2><p>先导出对话文件，再决定是否根据本轮材料更新个人画像。</p></div><section className="card input-card"><h3>添加豆包对话链接</h3><textarea value={urls} onChange={(event) => setUrls(event.target.value)} placeholder="每行一个 doubao.com/thread/ 链接" /><div className="input-actions"><span>{linkCount} 个链接，最多 10 个</span><button className="primary" onClick={crawlConversations} disabled={busy === "crawl" || !urls.trim()}>{busy === "crawl" ? <LoaderCircle className="spin" /> : <ArrowRight />} {busy === "crawl" ? "正在读取对话" : "读取并生成文件"}</button></div></section>
          {exportJob && <section className="task-list"><h3>对话导出进度</h3>{exportJob.items.map((task) => { const file = fileFromTask(exportJob, task); return <article className={`task-card ${task.status}`} key={`${exportJob.id}-${task.index}`}><div className="task-top"><div><span>对话 {task.index + 1}</span><b>{safeTitle(task.result?.title || task.url, `对话 ${task.index + 1}`)}</b></div><strong>{Math.round(task.progress)}%</strong></div><div className="progress-track" aria-label={`${task.detail} ${task.progress}%`}><i style={{ width: `${task.progress}%` }} /></div><div className="task-bottom"><small>{task.error ? `导出失败：${task.error}` : task.detail}</small>{file && <div><button onClick={() => setPreview({ title: `${file.title}.md`, content: file.markdown })}><Eye />查看</button><button onClick={() => downloadMarkdown(file.title, file.markdown)}><Download />下载</button></div>}</div></article>; })}</section>}
          {analysisTask.visible && <section className={`task-card analysis ${analysisTask.progress === 100 ? "success" : ""}`}><div className="task-top"><div><span>个人画像</span><b>人物画像分析</b></div><strong>{analysisTask.progress}%</strong></div><div className="progress-track"><i style={{ width: `${analysisTask.progress}%` }} /></div><div className="task-bottom"><small>{analysisTask.status}</small>{portrait ? <div><button onClick={() => setPreview({ title: "个人画像分析.md", content: portrait })}><Eye />查看</button><button onClick={() => downloadMarkdown("个人画像分析", portrait)}><Download />下载</button></div> : analysisTask.status.startsWith("生成失败") ? <div><button onClick={retryAnalysis} disabled={busy === "analyze"}>{busy === "analyze" ? <LoaderCircle className="spin" /> : <Sparkles />}{busy === "analyze" ? "正在重试" : "仅重试画像"}</button></div> : null}</div></section>}
          {notice && <p className="notice">{notice}</p>}{files.length > 0 && busy !== "crawl" && <div className="flow-actions"><button className="secondary" onClick={generatePortrait} disabled={busy === "analyze"}>{busy === "analyze" ? <LoaderCircle className="spin" /> : <Sparkles />}{busy === "analyze" ? "正在生成画像" : portrait ? "重新生成个人画像" : "生成新的个人画像"}</button><div>{latestPersona && !portrait && <button className="secondary" onClick={continueWithLatestPersona}>使用最新画像进入判断</button>}{portrait && <button className="primary" onClick={() => { setQuestionIndex(0); setStep(2); }}>进入判断与排序 <ArrowRight /></button>}</div></div>}</section>}
        {step === 2 && <section className="decision-wrap">{files.length > 3 && <section className="card select-card"><div className="select-title"><div><span>分析资料选择</span><h2>选择用于主线排序的对话</h2><p>检测到 {files.length} 份对话文件，最多勾选 3 份。</p></div><b>已选择 {selectedIds.length} / 3</b></div><div className="check-list">{files.map((file) => <label className={selectedIds.includes(file.id) ? "checked" : ""} key={file.id}><input type="checkbox" checked={selectedIds.includes(file.id)} onChange={() => toggleFile(file.id)} />{file.title}.md</label>)}</div></section>}<section className="card question-card"><span>决策问题 {questionIndex + 1} / {QUESTIONS.length}</span><h2>{QUESTIONS[questionIndex].title}</h2>{QUESTIONS[questionIndex].options.map((option) => <label className={answers[questionIndex] === option ? "chosen" : ""} key={option}><input type="radio" name={`question-${questionIndex}`} checked={answers[questionIndex] === option} onChange={() => setAnswers((current) => current.map((answer, index) => index === questionIndex ? option : answer))} />{option}</label>)}<div className="question-nav"><button className="secondary" disabled={questionIndex === 0} onClick={() => setQuestionIndex((index) => index - 1)}><ArrowLeft />上一题</button><small>第 {questionIndex + 1} / {QUESTIONS.length} 题</small>{questionIndex < QUESTIONS.length - 1 ? <button className="primary" onClick={() => setQuestionIndex((index) => index + 1)}>下一题<ArrowRight /></button> : <button className="primary" disabled={busy === "recommend" || !selectedIds.length} onClick={generateRecommendations}>{busy === "recommend" ? <LoaderCircle className="spin" /> : <Sparkles />}{busy === "recommend" ? "正在结合历史存档分析" : "完成分析并生成推荐"}</button>}</div></section>{notice && <p className="notice">{notice}</p>}</section>}
        {step === 3 && <section><div className="section-heading"><h2>主线任务推荐</h2><p>基于 {chosenFiles.length} 份对话、最新个人画像、历史主线进度和 {answers.length} 项决策生成。</p></div>{recommendations.map((item, index) => <details className="drawer" open={index === 0} key={`${item.title}-${index}`}><summary><div><span>0{index + 1} {index === 0 ? "本周核心主线" : index === 1 ? "第二候选" : "第三候选"}</span><b>{item.title}</b></div><span>展开 / 收起 <ChevronDown /></span></summary><article><h4>推荐原因</h4><p>{item.reason}</p><h4>今天必须先推进的节点</h4><p>{item.todayNode}</p><h4>25 分钟内的第一个动作</h4><p>{item.firstAction}</p><h4>完成证据</h4><p>{item.evidence}</p></article></details>)}{savedRecommendation && <div className="save-result"><div><span>已自动保存到本地内容存档</span><b>{savedRecommendation.name}</b><small>生成时间：{displayTime(savedRecommendation.createdAt)} · 包含 3 项完整推荐</small></div><button className="secondary" onClick={() => setView("archive")}>查看存档</button></div>}<div className="flow-actions"><button className="secondary" onClick={() => setStep(2)}><ArrowLeft />重新判断</button><div><button className="secondary" onClick={() => downloadMarkdown(recommendations[0]?.title || "主线推荐", recommendationMarkdown(recommendations))}><Download />下载完整推荐</button><button className="primary" onClick={startNewRound}>开始新一轮对话分析 <ArrowRight /></button></div></div></section>}
      </> : view === "archive" ? <section className="archive-view"><div className="section-heading"><h2>全部生成记录</h2><p>仅保存在当前浏览器，不上传 Database。个人画像和主线推荐各保留最新 5 份；清理缓存、使用无痕模式或更换设备后可能丢失，重要文件请及时下载。</p></div><div className="archive-basis"><span>下次规划会自动使用</span><b>最新个人画像：{latestPersona?.name || "暂无"}</b><b>最新主线状态：{latestMainline?.name || "暂无"}</b></div><div className="filters">{["全部", "对话导出", "个人画像", "主线推荐"].map((item) => <button className={filter === item ? "active" : ""} onClick={() => setFilter(item)} key={item}>{item}</button>)}</div><section className="card archive-list">{visibleArchives.length ? visibleArchives.map((item) => { const latest = item.id === archiveHeads.personaId || item.id === archiveHeads.mainlineId; return <div className="archive-row" key={item.id}><div><b>{item.name}{latest && <em>最新</em>}</b><small>生成于 {displayTime(item.createdAt)}</small></div><span>{item.type}</span><div><button onClick={() => setPreview({ title: item.name, content: item.content })}><Eye />查看</button><button onClick={() => downloadMarkdown(item.name.replace(/\.md$/, ""), item.content)}><Download />下载</button></div></div>; }) : <p className="empty">还没有生成记录。</p>}</section></section> : <SkillAdmin />}
    </main>
    {preview && <div className="modal" onClick={() => setPreview(null)}><div className="modal-box" onClick={(event) => event.stopPropagation()}><header><div><span>MARKDOWN PREVIEW</span><h2>{preview.title}</h2></div><button onClick={() => setPreview(null)}>×</button></header><pre>{preview.content}</pre></div></div>}
  </div>;
}
