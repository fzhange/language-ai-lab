# language-learning-web

英语学习系统的 Web 前端：阅读知识库笔记、管理浏览器插件沉淀的高亮与收藏。

## 快速开始

```bash
npm install
cp .env.example .env   # 填入 Supabase anon key（与 Words Highlight 插件同一项目）
npm run dev
```

前置依赖：`services/generic-agent-service` 已在本机启动（`uv run langgraph dev`，默认 `http://localhost:2024`）。

## 技术栈

Vite + React 19 + TypeScript + Tailwind CSS v4+ Supabase。

更多架构与开发约定见 [AGENTS.md](./AGENTS.md) 与工作区总览 `../AGENTS.md`。

首页默认打开知识库笔记；高亮与收藏沿用浏览器插件的 Supabase 账号。
# Imagery

The `/mentor` page uses the native LangGraph `english-mentor` graph for text
conversation grounded in the local language notes.

## 静态部署（GitHub Pages）

Supabase 提供数据库、认证、Storage 和 Edge Functions，不提供前端网站托管。
官方明确说明 [Edge Functions 不支持 HTML 网页](https://supabase.com/docs/guides/functions/http-methods)。

仓库根目录的 [部署流水线](../.github/workflows/deploy-web.yml) 在 main 每次推送后
构建本项目并发布到 GitHub Pages，也可在 Actions 中手动触发。
目标地址为 https://fzhange.github.io/language-ai-lab/ 。

首次启用时，将仓库 Settings → Pages → Source 设为 **GitHub Actions**。
在 Settings → Secrets and variables → Actions 配置构建环境：

- Secret `VITE_SUPABASE_ANON_KEY`：该 Supabase 项目的 anon / publishable key。该值会进入公开的前端产物，不能使用 service role 或 secret key。
- Variable `VITE_SUPABASE_URL`：默认使用 `https://olmpkszathzjcvnkatzx.supabase.co`。
- Variable `VITE_LANGGRAPH_URL`：Agent 服务的生产网关地址；未设置时沿用本地开发地址。

流水线为四个现有页面生成入口文件，支持直接打开和刷新页面。新增页面路由时，
同步更新流水线中的 route 列表。部署不运行数据库迁移，也不发布 Agent 服务。
