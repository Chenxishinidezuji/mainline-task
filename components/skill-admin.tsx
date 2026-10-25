"use client";

import { useEffect, useState } from "react";
import { Check, LoaderCircle, RotateCcw, Save } from "lucide-react";
import { readBrowserSkills, resetBrowserSkill, saveBrowserSkill } from "@/lib/browser-skill-store";

type Skill = { key: "persona" | "mainline"; name: string; description: string; content: string; updatedAt: string | null; isCustom: boolean };

export function SkillAdmin() {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [activeKey, setActiveKey] = useState<Skill["key"]>("persona");
  const [busy, setBusy] = useState<"load" | "save" | "reset" | "">("load");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const nextSkills = readBrowserSkills();
    setSkills(nextSkills);
    setDrafts(Object.fromEntries(nextSkills.map((skill) => [skill.key, skill.content])));
    setBusy("");
  }, []);
  const active = skills.find((skill) => skill.key === activeKey);
  const changed = !!active && drafts[activeKey] !== active.content;

  function save() {
    setBusy("save"); setNotice("");
    try {
      const content = drafts[activeKey]?.trim() || "";
      if (content.length < 20) throw new Error("Skill 内容至少需要 20 个字符。");
      if (content.length > 30000) throw new Error("Skill 内容不能超过 30000 个字符。");
      saveBrowserSkill(activeKey, content);
      const nextSkills = readBrowserSkills();
      setSkills(nextSkills); setDrafts(Object.fromEntries(nextSkills.map((skill) => [skill.key, skill.content])));
      setNotice("已保存到当前浏览器。下一次模型调用将直接使用此版本。");
    } catch (error) { setNotice(error instanceof Error ? error.message : "保存 Skill 失败"); }
    finally { setBusy(""); }
  }
  function reset() {
    setBusy("reset"); setNotice("");
    try {
      resetBrowserSkill(activeKey);
      const nextSkills = readBrowserSkills();
      setSkills(nextSkills); setDrafts(Object.fromEntries(nextSkills.map((skill) => [skill.key, skill.content])));
      setNotice("已恢复默认 Skill。下一次模型调用立即生效。");
    } catch (error) { setNotice(error instanceof Error ? error.message : "恢复默认 Skill 失败"); }
    finally { setBusy(""); }
  }

  return <section className="skill-admin">
    <div className="section-heading"><h2>模型 Skill 管理</h2><p>统一维护传给 DeepSeek 的系统提示词。内容仅保存在当前浏览器，保存后下一次调用立即生效。</p></div>
    <div className="skill-layout">
      <aside className="skill-list">{skills.map((skill) => <button key={skill.key} className={activeKey === skill.key ? "active" : ""} onClick={() => { setActiveKey(skill.key); setNotice(""); }}><b>{skill.name}</b><span>{skill.isCustom ? "自定义版本" : "系统默认"}</span></button>)}</aside>
      <section className="card skill-editor">
        {busy === "load" ? <div className="loading"><LoaderCircle className="spin" />正在读取 Skill…</div> : active ? <>
          <header><div><span className="skill-tag">{active.isCustom ? "CUSTOM SKILL" : "DEFAULT SKILL"}</span><h3>{active.name}</h3><p>{active.description}</p></div><div className="skill-state">{active.updatedAt ? `更新于 ${new Date(active.updatedAt).toLocaleString("zh-CN", { hour12: false })}` : "尚未自定义"}</div></header>
          <textarea value={drafts[activeKey] || ""} onChange={(event) => setDrafts((current) => ({ ...current, [activeKey]: event.target.value }))} spellCheck={false} />
          <footer><span>{(drafts[activeKey] || "").length} / 30000 字符{changed ? " · 有未保存修改" : ""}</span><div><button className="secondary" disabled={!changed} onClick={() => setDrafts((current) => ({ ...current, [activeKey]: active.content }))}>放弃修改</button><button className="secondary" disabled={busy !== "" || !active.isCustom} onClick={reset}>{busy === "reset" ? <LoaderCircle className="spin" /> : <RotateCcw />}恢复默认</button><button className="primary" disabled={busy !== "" || !changed} onClick={save}>{busy === "save" ? <LoaderCircle className="spin" /> : changed ? <Save /> : <Check />}{busy === "save" ? "正在保存" : "保存并立即生效"}</button></div></footer>
          {notice && <p className="notice">{notice}</p>}
        </> : <p className="notice">没有读取到可管理的 Skill。</p>}
      </section>
    </div>
  </section>;
}
