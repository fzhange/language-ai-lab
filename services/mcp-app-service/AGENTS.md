# MCP teaching apps

Read `../../AGENTS.md` first. This service provides reusable, interactive English
teaching views. The mentor decides when to call them and supplies lesson data;
this service has no model credentials, user database, or conversation storage.

- TypeScript / MCP SDK v2 / `@modelcontextprotocol/ext-apps` / Express.
- `show_comparison` returns a validated lesson in `structuredContent` and declares
  `ui://english-mentor/comparison.html` in `_meta.ui.resourceUri`.
- `src/comparison.ts` uses the real `App` SDK for host initialization, results,
  learner context, and follow-up messages. Build UI into portable inline HTML
  using `build.mjs`. `src/prose.ts` renders Markdown paragraphs, emphasis, lists,
  and code via an allowlist of DOM elements. Never inject lesson strings as HTML;
  raw HTML is inert text, links display only labels, and images display only alt text.
- `/mcp` is stateless Streamable HTTP. Keep tool names and schema synchronized
  with `generic-agent-service/assistants/english_mentor` and the web host.
- `/sandbox` is a fixed proxy with an inner iframe. It must be on a separate
  origin from the web host. Keep the header CSP, exact origin checks, frame
  source checks, and fixed sandbox restrictions. Do not add network access or
  direct access to the host DOM or credentials.
- Local configuration: `PORT`, `HOST`, and exact `WEB_ORIGINS`. Production must
  use a gateway for authentication and keep the sandbox on a separate origin.
- Build and verify: `npm run build`, `npm test`; run with `npm start`.
- After editing view sources or styles, rebuild the HTML bundle. `npm run dev`
  builds once and watches the MCP server; it does not watch UI source changes.
- Teaching quality: `insight` must explain the meaning and reasoning for all
  compared expressions before usage clues. Keep translation ambiguity and
  context-dependent readings explicit. Markdown formatting must preserve this
  depth; do not impose a short word-count target or turn explanations into
  keyword checklists. Review generated lessons with real questions after
  changing tool descriptions or the mentor prompt; schema tests cannot assess
  pedagogical quality.
