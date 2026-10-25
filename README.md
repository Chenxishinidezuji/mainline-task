# 豆包对话资产与主线推荐工作台

把豆包公开分享对话导出为 Markdown，并基于用户主动选择的材料生成人物画像和主线任务建议。

## 功能

- 批量读取豆包 `/thread/` 分享链接，逐条展示真实处理进度
- 对话按时间戳、用户角色、输入或输出内容生成 Markdown
- 用户可主动触发人物画像分析，不会在导出后自动调用模型
- 最多选择三份对话进入主线判断，并支持逐题返回修改
- 主线结果包含推荐原因、当前主线、今日节点、25 分钟动作与完成证据
- 对话、人物画像、主线建议均可预览和下载
- 内容存档保存在当前浏览器；人物画像与主线推荐各保留最近五份
- Skill 管理后台可在当前浏览器修改人物画像和主线推荐提示词

## 本地运行

要求 Node.js `>=22.13.0`。

```bash
npm ci
cp .env.example .env.local
npm run dev
```

在 `.env.local` 中配置：

```bash
DEEPSEEK_API_KEY=你的密钥
DEEPSEEK_MODEL=deepseek-chat
NEXT_PUBLIC_DOUBAO_EXTENSION_ID=扩展ID
```

访问 `http://localhost:3000`。

## Chrome 扩展

网页通过仓库内的 `extension/` Chrome 扩展读取豆包页面。在 `chrome://extensions` 打开开发者模式，选择“加载已解压的扩展程序”并选中该目录。部署域名已加入 `manifest.json` 的 `externally_connectable.matches`；修改后需要重新加载扩展。

用户必须在同一 Chrome 浏览器中登录豆包。对话正文和生成文档保存在用户浏览器，不写入项目数据库。

## 部署到 Vercel

1. 将仓库导入 Vercel。
2. 配置 `DEEPSEEK_API_KEY`、`DEEPSEEK_MODEL` 和 `NEXT_PUBLIC_DOUBAO_EXTENSION_ID`。
3. 使用 `npm run build` 构建。
4. 发布后，把正式域名加入扩展的 `externally_connectable.matches`。

网站不依赖 ChatGPT 登录。公开部署会消耗项目配置的 DeepSeek API 额度，正式开放前建议在 DeepSeek 控制台设置额度和告警。

## 验证

```bash
npm run build
```

发布后至少验证：公开匿名访问、扩展连接、单链接导出、多链接串行进度、人物画像生成、主线推荐、文件下载及浏览器存档。
