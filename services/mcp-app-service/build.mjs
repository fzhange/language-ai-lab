import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

await mkdir(new URL('./dist/', import.meta.url), { recursive: true })
for (const name of ['comparison', 'sandbox']) {
  const result = await build({ entryPoints: [`src/${name}.ts`], bundle: true, write: false, format: 'iife', minify: true, target: 'es2022' })
  const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
  const css = name === 'comparison' ? await readFile('src/comparison.css', 'utf8') : 'html,body{margin:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}'
  await writeFile(`dist/${name}.html`, `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>English mentor</title><style>${css}</style></head><body><main id="lesson" aria-live="polite">正在准备学习卡片…</main><script>${js}</script></body></html>`)
}
