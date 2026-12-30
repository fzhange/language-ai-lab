import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { parseHTML } from 'linkedom';
import ts from 'typescript';

const chrome = process.env.CHROME_BIN || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium'
].find(existsSync);

test('chat prompts carry the source sentence into new and existing conversations', async () => {
  const source = ts.createSourceFile('background.ts', readFileSync(new URL('../entrypoints/background.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'buildChatPrompt');
  assert.ok(declaration);
  const { outputText } = ts.transpileModule(declaration.getText(source) + '\nexport { buildChatPrompt };', { compilerOptions: { module: ts.ModuleKind.ESNext } });
  const { buildChatPrompt } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
  const sentence = 'Agents use tools to gather information and perform discrete functions.';
  const question = '帮我讲解一下这段内容';
  for (const first of [true, false]) {
    const prompt = buildChatPrompt(question, { exact: 'discrete', title: 'Protocols', sentence }, first);
    assert.ok(prompt.includes('「discrete」'), 'the highlighted word remains the focus');
    assert.ok(prompt.includes('原句：' + sentence), 'the original sentence reaches the agent verbatim');
    assert.ok(prompt.endsWith('\n\n' + question), 'history can still display only the user question');
  }
  assert.equal(buildChatPrompt(question, { exact: 'discrete' }, false), question, 'legacy follow-ups remain compatible');
  assert.equal(buildChatPrompt(question, {}, true), question, 'missing context does not invent source text');
});

test('source sentences follow the selected range without neighbouring text or truncation', { skip: !chrome }, async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../lib/anchor.ts', import.meta.url))],
    bundle: true, write: false, format: 'iife', globalName: 'anchor', logLevel: 'silent'
  });
  const cases = [
    { name: 'screenshot list item', tag: 'li', html: '<strong>Purpose:</strong> Agents use tools to gather information and perform <em>discrete</em> functions.', expected: 'Purpose: Agents use tools to gather information and perform discrete functions.' },
    { name: 'one sentence across inline elements', html: 'An earlier point. Agents <strong>use tools</strong> to perform <em>discrete</em> functions. A later point.', expected: 'Agents use tools to perform discrete functions.' },
    { name: 'repeated word selects the correct sentence', html: 'The first agent performs discrete functions. The second performs <em>discrete</em> tasks.', expected: 'The second performs discrete tasks.' },
    { name: 'long sentence is not limited to anchor context', html: 'Agents use tools to gather information from a wide variety of sources, including databases, weather services, and external APIs, and perform <em>discrete</em> functions for complex workflows.', expected: 'Agents use tools to gather information from a wide variety of sources, including databases, weather services, and external APIs, and perform discrete functions for complex workflows.' },
    { name: 'Chinese punctuation', html: '先看上一句。Agent 执行<em>独立</em>任务。再看下一句。', expected: 'Agent 执行独立任务。' },
    { name: 'unpunctuated text block', html: 'Agents perform <em>discrete</em> functions', expected: 'Agents perform discrete functions' },
    { name: 'selection covers two sentences', html: 'Agents handle discrete <em>tasks. Each</em> runs separately. Another point.', expected: 'Agents handle discrete tasks. Each runs separately.' },
    { name: 'hidden text and plugin UI are excluded', html: 'Agents <span style="display:none">hidden noise</span><span class="whw-ui">plugin noise</span>perform <em>discrete</em> functions.', expected: 'Agents perform discrete functions.' },
    { name: 'no containing text block falls back to selection', tag: 'span', html: 'Agents perform <em>discrete</em> functions.', expected: 'discrete' }
  ];
  const fixtures = cases.map(({ tag = 'p', html }, i) => `<${tag} id="case-${i}">${html}</${tag}>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><h1>Unrelated heading</h1>${fixtures}<output id="results"></output>
    <script>${bundle.outputFiles[0].text}</script><script>
      const results = ${JSON.stringify(cases)}.map((item, i) => {
        const target = document.querySelector('#case-' + i + ' em');
        const range = document.createRange();
        range.selectNodeContents(target);
        return { name: item.name, actual: anchor.sentenceFromRange(range), expected: item.expected };
      });
      document.querySelector('#results').textContent = JSON.stringify(results);
    </script>`;
  const output = execFileSync(chrome, [
    '--headless', '--disable-gpu', '--no-first-run', '--disable-extensions', '--dump-dom',
    `data:text/html;base64,${Buffer.from(html).toString('base64')}`
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const { document } = parseHTML(output);
  const results = JSON.parse(document.querySelector('#results').textContent);
  assert.equal(results.length, cases.length);
  for (const { name, actual, expected } of results) assert.equal(actual, expected, name);
});
