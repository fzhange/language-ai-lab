import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { parseHTML } from 'linkedom';

const chrome = process.env.CHROME_BIN || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'
].find(existsSync);

async function exerciseActions() {
  const results = [];
  const saves = [];
  const requests = [];
  let stored = [];
  let listener;
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
  globalThis.chrome = {
    runtime: {
      id: 'test', lastError: undefined,
      onMessage: { addListener(fn) { listener = fn; } },
      sendMessage(message, callback) {
        if (message.type === 'save') { stored = structuredClone(message.highlights); saves.push(stored); }
        callback?.(message.type === 'load' ? { ok: true, highlights: structuredClone(stored) } : { ok: true, messages: [], foreign: [] });
      },
      connect() {
        let receive;
        return {
          onMessage: { addListener(fn) { receive = fn; } },
          onDisconnect: { addListener() {} }, disconnect() {},
          postMessage(message) {
            requests.push(message);
            setTimeout(() => receive({ type: 'done', reply: '**原句：** ' + message.context.sentence + '\n\nExplanation of ' + message.context.exact }), 0);
          }
        };
      }
    },
    storage: {
      local: { get(_key, callback) { callback?.({}); return Promise.resolve({}); }, set() { return Promise.resolve(); } },
      onChanged: { addListener() {} }
    }
  };
  const message = (msg) => new Promise((resolve) => listener(msg, {}, resolve));
  const records = async () => (await message({ type: 'getHighlights' })).highlights;
  const paintCount = () => [...CSS.highlights.values()].reduce((total, highlight) => total + highlight.size, 0);
  const press = (selector) => {
    const button = document.querySelector(selector);
    check(button, 'missing button ' + selector);
    if (button.disabled) return;
    button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    button.click();
  };
  const select = async (selector) => {
    const node = document.querySelector(selector);
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await settle();
  };
  extension.default.main();
  await settle();

  await select('#setup-1');
  press('.whw-swatch[data-color="blue"]');
  check((await records()).length === 0 && paintCount() === 0 && saves.length === 0, 'selecting a color must not highlight or save');
  press('[data-role="chat"]');
  await settle();
  check((await records()).length === 0 && paintCount() === 0 && saves.length === 0, 'Ask AI must not highlight or save a selection');
  check(window.getSelection().isCollapsed, 'Ask AI should clear the browser selection');
  check(requests[0].context.exact === 'setup' && requests[0].context.sentence === 'A typical authentication setup involves three main components.', 'Ask AI retains the word and full original sentence');
  const firstId = requests[0].highlightId;
  results.push('Ask AI and color selection do not highlight');

  press('.whw-chat-save');
  let items = await records();
  check(items.length === 1 && items[0].id === firstId && items[0].color === 'blue', 'saving an AI answer promotes the same selection with the chosen color');
  check(items[0].note.includes(requests[0].context.sentence) && paintCount() === 1 && document.querySelector('.whw-badge-note'), 'AI note retains its source and automatically highlights with a note badge');
  press('.whw-chat-save');
  check((await records()).length === 1, 'saving the answer twice must not duplicate a highlight');
  await select('#setup-1');
  press('[data-role="chat"]');
  await settle();
  check(requests.at(-1).highlightId === firstId && (await records()).length === 1 && paintCount() === 1, 'Ask AI reuses the existing highlight and conversation');
  check(document.querySelector('[data-role="highlight"]').disabled, 'an existing highlight is marked as already highlighted');
  results.push('Saving AI notes highlights once and reuses the conversation');

  await select('#setup-2');
  press('[data-role="highlight"]');
  items = await records();
  const secondId = items.find((item) => item.id !== firstId)?.id;
  check(items.length === 2 && secondId && paintCount() === 2, 'a different occurrence of the same word can be highlighted separately');
  press('[data-role="highlight"]');
  await select('#setup-2');
  press('[data-role="highlight"]');
  check((await records()).length === 2 && paintCount() === 2, 'repeated Highlight clicks must not create a second layer');
  press('.whw-swatch[data-color="orange"]');
  check((await records()).find((item) => item.id === secondId).color === 'orange', 'existing highlights can still change color');
  await select('#setup-2');
  await message({ type: 'highlightSelection', color: 'yellow' });
  check((await records()).length === 2 && paintCount() === 2, 'keyboard and context-menu highlighting also avoid duplicates');
  await select('#sentence-2');
  press('[data-role="highlight"]');
  check((await records()).length === 2 && paintCount() === 2, 'a selection overlapping an existing highlight must reuse it');
  results.push('Explicit highlighting prevents duplicates at the same location');

  await select('#draw');
  press('[data-role="note"]');
  check((await records()).length === 2 && paintCount() === 2, 'opening a note editor must not highlight');
  document.querySelector('[data-role="note-input"]').value = 'draw: 拉、画、得出';
  press('.whw-note-actions .whw-primary');
  items = await records();
  check(items.length === 3 && items.some((item) => item.note === 'draw: 拉、画、得出') && paintCount() === 3, 'saving a manual note automatically highlights');
  results.push('Manual notes automatically highlight');

  await select('#deepens');
  press('[data-role="note"]');
  press('.whw-note-actions button:not(.whw-primary)');
  check((await records()).length === 3 && paintCount() === 3, 'cancelling a new note must not highlight');
  press('[data-role="note"]');
  document.querySelector('[data-role="note-input"]').value = '   ';
  press('.whw-note-actions .whw-primary');
  check((await records()).length === 3 && paintCount() === 3, 'saving empty fields must not highlight');
  await select('#deepens');
  press('[data-role="note"]');
  document.querySelector('[data-role="insight-input"]').value = '理解从表面向内加深的意象';
  press('.whw-note-actions .whw-primary');
  check((await records()).length === 4 && paintCount() === 4 && document.querySelector('.whw-badge-insight'), 'saving only an insight automatically highlights');
  results.push('Insights highlight; cancelled or empty notes do not');

  await select('#temporary');
  press('[data-role="chat"]');
  await settle();
  check((await records()).length === 4, 'a second unsaved AI selection stays temporary');
  await message({ type: 'clearPage' });
  press('.whw-chat-save');
  check((await records()).length === 0 && paintCount() === 0, 'clearing the page also discards temporary selections so old replies cannot restore them');
  results.push('Clearing the page discards unsaved selections');
  return results;
}

test('selection actions separate AI, notes, and highlighting without duplicate highlights', { skip: !chrome }, async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../entrypoints/content.ts', import.meta.url))],
    bundle: true, write: false, format: 'iife', globalName: 'extension', loader: { '.css': 'empty' }, logLevel: 'silent',
    plugins: [{ name: 'content-script', setup(build) {
      build.onResolve({ filter: /^wxt\/sandbox$/ }, () => ({ path: 'sandbox', namespace: 'test' }));
      build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const defineContentScript = (config) => config;' }));
    } }]
  });
  const css = readFileSync(new URL('../lib/content.css', import.meta.url), 'utf8');
  const html = '<!doctype html><meta charset="utf-8"><style>' + css + '</style>'
    + '<p>A typical authentication <em id="setup-1">setup</em> involves three main components.</p>'
    + '<p id="sentence-2">A separate <em id="setup-2">setup</em> uses another provider.</p>'
    + '<p>We <em id="draw">draw</em> useful conclusions.</p><p>Working together <em id="deepens">deepens</em> the relationship.</p>'
    + '<p>A <em id="temporary">temporary</em> question.</p><output id="results" class="whw-ui" hidden></output>'
    + '<script>' + bundle.outputFiles[0].text + '</script><script>(' + exerciseActions.toString()
    + ')().then(results => document.querySelector("#results").textContent = JSON.stringify({ results })).catch(error => document.querySelector("#results").textContent = JSON.stringify({ error: error.message, stack: error.stack }));</script>';
  const directory = mkdtempSync(join(tmpdir(), 'selection-actions-'));
  const fixture = join(directory, 'index.html');
  writeFileSync(fixture, html);
  let output;
  try { output = execFileSync(chrome, [
    '--headless', '--disable-gpu', '--no-first-run', '--disable-extensions', '--window-size=1280,900', '--virtual-time-budget=3000', '--dump-dom',
    pathToFileURL(fixture).href
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 4 * 1024 * 1024 });
  } finally { rmSync(directory, { recursive: true, force: true }); }
  const { document } = parseHTML(output);
  const result = JSON.parse(document.querySelector('#results').textContent);
  assert.equal(result.error, undefined, result.stack);
  assert.equal(result.results.length, 6);
});
