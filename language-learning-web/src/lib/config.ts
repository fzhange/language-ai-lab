/** 全局配置：全部经 Vite 环境变量注入，见 .env.example */

export const LANGGRAPH_URL: string =
  import.meta.env.VITE_LANGGRAPH_URL ?? 'http://localhost:2024'

export const MCP_APP_URL: string =
  import.meta.env.VITE_MCP_APP_URL ?? 'http://127.0.0.1:3001/mcp'
export const MCP_SANDBOX_URL: string =
  import.meta.env.VITE_MCP_SANDBOX_URL ?? 'http://127.0.0.1:3001/sandbox'

export const SUPABASE_URL: string | undefined = import.meta.env.VITE_SUPABASE_URL
export const SUPABASE_ANON_KEY: string | undefined = import.meta.env.VITE_SUPABASE_ANON_KEY

export const SUPABASE_READY = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)
