# Interactive English teaching apps

An MCP Apps service for Language Lab's English mentor. The first teaching tool,
`show_comparison`, lets learners explore 2–4 contextual English examples, try a
comprehension exercise with feedback, and ask the mentor a follow-up.

The mentor supplies structured lesson content. The UI is a reusable component
using the official MCP Apps `App` SDK; it is bundled into one HTML resource.
The React client uses `AppBridge` to host it inside a separate-origin sandbox.

## Run locally

Requires Node.js 20 or newer.

```sh
npm install
npm run build
npm start
```

This starts `http://127.0.0.1:3001/mcp`. Start the other two services in their
own terminals:

```sh
# services/generic-agent-service
uv sync
uv run langgraph dev --no-browser

# language-learning-web
npm install
npm run dev
```

Visit `http://localhost:5173/mentor`. The mentor calls the teaching tool when an
interactive explanation is useful. Plain answers and follow-ups can use text.
Conversation history stays in the current page's memory, up to ten completed
turns; runs are stateless and deleted after completion. Navigating away,
reloading, switching accounts, or starting a new conversation clears it.

## Configuration

| Service | Variable | Default |
| --- | --- | --- |
| MCP app service | `HOST` | `127.0.0.1` |
| MCP app service | `PORT` | `3001` |
| MCP app service | `WEB_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` |
| Agent service | `MCP_APP_URL` | `http://127.0.0.1:3001/mcp` |
| Agent service | `MCP_APP_TOKEN` | Optional server-side gateway token; never exposed to the view |
| Agent service | `NOL_ROOT` | Workspace `nature-of-language-knowledge-base` |
| Web client | `VITE_MCP_APP_URL` | `http://127.0.0.1:3001/mcp` |
| Web client | `VITE_MCP_SANDBOX_URL` | `http://127.0.0.1:3001/sandbox` |

The server reads environment variables directly. To use the example `.env`, run
`node --env-file=.env --import tsx main.ts`. Rebuild after changing UI TypeScript
or CSS. `npm run dev` builds once and watches server changes.

## Protocol and isolation

1. `english-mentor` discovers `show_comparison` via `langchain-mcp-adapters`.
2. MCP returns lesson `structuredContent`; the adapter retains it in the
   LangChain `ToolMessage.artifact.structured_content` field.
3. LangGraph streams that message through its native `values` events. The web
   client keeps the tool call and result together for follow-up history.
4. The web host discovers the tool's UI metadata and reads the HTML with MCP
   `resources/read`. It connects an `AppBridge` before loading the sandbox.
5. The fixed proxy relays source- and origin-checked messages to an inner iframe.
   The host delivers `tool-input` and `tool-result` after app initialization.
6. Selections update model context. The follow-up button sends a learner text
   message through the host and starts another normal mentor run.

The header CSP denies network access, form submissions, and external resources
inside the teaching view. Explanations support Markdown paragraphs, emphasis,
lists, and code through a DOM element allowlist; HTML is displayed as inert text,
links expose only their labels, and images expose only alt text. Long existing
plain-text explanations are spaced into paragraphs at sentence boundaries.
Titles and example sentences use `textContent`. The host accepts only bounded learner text and learning context;
it does not expose tokens, host tools, private user data, or unrestricted links.

Local endpoints bind to loopback. For production, place the Agent API and MCP
endpoint behind an authenticated gateway. Keep the sandbox on a distinct HTTPS
origin, set the exact web origin in `WEB_ORIGINS`, and configure both web URLs.
Browser session JWTs travel only in HTTP authorization headers. A service token,
if used for the Agent's MCP connection, belongs only in backend environment
variables. It must not be placed in run configuration, state, or frontend env.

## Verify

```sh
npm run build
npm test
```

Tests exercise MCP discovery, UI resource reads, real tool calls, structured
results, and invalid exercise answer indices. Web tests cover streaming,
history, cancellation, account changes, view lifecycle, and message constraints.

References: [MCP Apps documentation](https://apps.extensions.modelcontextprotocol.io/api/),
[host bridge API](https://apps.extensions.modelcontextprotocol.io/api/modules/app-bridge.html),
[official basic host](https://github.com/modelcontextprotocol/ext-apps/tree/main/examples/basic-host).
