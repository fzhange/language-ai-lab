import type { RootContent, PhrasingContent, Strong, Emphasis, Delete, Link } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import { unified } from 'unified'
import { collectionPlainText, parseCollectionDoc, parseSafeCollectionUrl, type CollectionDoc, type CollectionMark, type CollectionNode } from './collection-document'

/** 富文本 <-> Markdown 的双向转换；标题/加粗/斜体/删除线/链接/列表/引用/代码/分隔线。
 * 颜色标记、分节、小结区块没有标准 Markdown 语法，导出时分别降级为普通文本/标题/引用。 */

const markdownWriter = unified().use(remarkGfm).use(remarkStringify, { emphasis: '_', bullet: '-', fences: true })

function inlineToMarkdown(nodes: CollectionNode[]): string {
  const children: PhrasingContent[] = []
  const order = ['link', 'bold', 'italic', 'strike']
  for (const node of nodes) {
    let current = children
    // Group adjacent text sharing a mark, so a space cannot close a bold delimiter.
    for (const mark of [...(node.marks ?? [])].filter((mark) => order.includes(mark.type)).sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))) {
      const type = mark.type === 'bold' ? 'strong' : mark.type === 'italic' ? 'emphasis' : mark.type === 'strike' ? 'delete' : 'link'
      const url = mark.type === 'link' ? parseSafeCollectionUrl(mark.attrs.href) : null
      if (type === 'link' && !url) continue
      const previous = current.at(-1)
      let container: Strong | Emphasis | Delete | Link
      if (previous && previous.type === type && (previous.type !== 'link' || previous.url === url)) container = previous as typeof container
      else {
        container = type === 'link' ? { type, url: url!, children: [] } : { type, children: [] }
        current.push(container)
      }
      current = container.children
    }
    current.push({ type: node.marks?.some((mark) => mark.type === 'code') ? 'inlineCode' : 'text', value: node.text ?? '' })
  }
  // textStyle/highlight/underline have no standard Markdown representation.
  return markdownWriter.stringify({ type: 'root', children: [{ type: 'paragraph', children }] }).trimEnd()
}

function listItemToMarkdown(item: CollectionNode, marker: string): string[] {
  const [first, ...rest] = item.content ?? []
  const indent = ' '.repeat(marker.length + 1)
  const [firstLine = '', ...continuation] = (first ? inlineToMarkdown(first.content ?? []) : '').split('\n')
  return [`${marker} ${firstLine}`, ...continuation.map((line) => `${indent}${line}`),
    ...rest.flatMap((child) => blockToMarkdown(child).flatMap((line) => line.split('\n').map((part) => `${indent}${part}`)))]
}

function blockToMarkdown(node: CollectionNode): string[] {
  switch (node.type) {
    case 'paragraph': return [inlineToMarkdown(node.content ?? [])]
    case 'codeBlock': return [markdownWriter.stringify({ type: 'root', children: [{ type: 'code', lang: node.attrs?.language, value: (node.content ?? []).map((child) => child.text ?? '').join('') }] }).trimEnd()]
    case 'heading': return [`${'#'.repeat(node.attrs?.level ?? 1)} ${inlineToMarkdown(node.content ?? [])}`]
    case 'blockquote': return (node.content ?? []).flatMap((child) => blockToMarkdown(child).map((line) => `> ${line}`))
    case 'bulletList': return (node.content ?? []).flatMap((item) => listItemToMarkdown(item, '-'))
    case 'orderedList': {
      let n = node.attrs?.start ?? 1
      return (node.content ?? []).flatMap((item) => { const lines = listItemToMarkdown(item, `${n}.`); n += 1; return lines })
    }
    case 'horizontalRule': return ['---']
    case 'sectionDivider': return [`## ${node.attrs?.title ?? ''}`]
    case 'summaryBlock': return ['> **小结**', ...(node.content ?? []).flatMap((child) => blockToMarkdown(child).map((line) => `> ${line}`))]
    default: return []
  }
}

export function collectionDocToMarkdown(doc: CollectionDoc): string {
  return doc.content.map((node) => blockToMarkdown(node).join('\n')).join('\n\n')
}

const markdownParser = unified().use(remarkParse).use(remarkGfm)

export function markdownToCollectionDoc(markdown: string): CollectionDoc {
  const source = markdown.replace(/\r\n|\r/g, '\n')
  const tree = markdownParser.parse(source)
  const definitions = new Map(tree.children.filter((node) => node.type === 'definition').map((node) => [node.identifier, node.url]))
  const literal = (node: RootContent | PhrasingContent): string => source.slice(node.position?.start.offset, node.position?.end.offset)
  const textNode = (text: string, marks: CollectionMark[] = []): CollectionNode[] => text
    ? [{ type: 'text', text, ...(marks.length ? { marks } : {}) }] : []

  function inline(nodes: PhrasingContent[], marks: CollectionMark[] = [], depth = 0): CollectionNode[] {
    return nodes.flatMap((node): CollectionNode[] => {
      if (depth > 30) return textNode(literal(node), marks)
      switch (node.type) {
        case 'text': return textNode(node.value, marks)
        case 'break': return textNode('\n', marks)
        case 'inlineCode': return textNode(node.value, [...marks, { type: 'code' }])
        case 'strong': case 'emphasis': case 'delete': {
          const type = node.type === 'strong' ? 'bold' : node.type === 'emphasis' ? 'italic' : 'strike'
          return inline(node.children, marks.some((mark) => mark.type === type) ? marks : [...marks, { type }], depth + 1)
        }
        case 'link': case 'linkReference': {
          const href = parseSafeCollectionUrl(node.type === 'link' ? node.url : definitions.get(node.identifier))
          return href ? inline(node.children, [...marks.filter((mark) => mark.type !== 'link'), { type: 'link', attrs: { href } }], depth + 1) : textNode(literal(node), marks)
        }
        // HTML and images remain literal text: they are outside the collection schema.
        default: return textNode(literal(node), marks)
      }
    })
  }

  function block(node: RootContent, depth = 0): CollectionNode[] {
    if (depth > 30) return [{ type: 'paragraph', content: textNode(literal(node)) }]
    switch (node.type) {
      case 'paragraph': return [{ type: 'paragraph', content: inline(node.children) }]
      case 'heading': return [{ type: 'heading', attrs: { level: Math.min(node.depth, 3) }, content: inline(node.children) }]
      case 'code': return [{ type: 'codeBlock', attrs: { language: node.lang ?? null }, ...(node.value ? { content: textNode(node.value) } : {}) }]
      case 'thematicBreak': return [{ type: 'horizontalRule' }]
      case 'blockquote': return [{ type: 'blockquote', content: node.children.flatMap((child) => block(child, depth + 1)) }]
      case 'list': return [{ type: node.ordered ? 'orderedList' : 'bulletList',
        ...(node.ordered && node.start !== 1 ? { attrs: { start: node.start ?? 1 } } : {}),
        content: node.children.map((item) => {
          const children = item.children.flatMap((child) => block(child, depth + 1))
          if (children[0]?.type !== 'paragraph') children.unshift({ type: 'paragraph' })
          if (item.checked !== null && item.checked !== undefined) children[0].content = [...textNode(item.checked ? '[x] ' : '[ ] '), ...(children[0].content ?? [])]
          return { type: 'listItem', content: children }
        }) }]
      case 'definition': return []
      default: return [{ type: 'paragraph', content: textNode(literal(node)) }]
    }
  }

  const content: CollectionNode[] = []
  for (const [index, node] of tree.children.entries()) {
    const previous = tree.children[index - 1]
    // Blank lines separate Markdown blocks; keep at most one deliberate spacer between paragraphs.
    if (previous?.type === 'paragraph' && node.type === 'paragraph' &&
      (node.position?.start.line ?? 0) > (previous.position?.end.line ?? 0) + 1) content.push({ type: 'paragraph' })
    content.push(...block(node))
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}

/** Normalize Markdown saved by the old plain-text paste path for both reading and editing. */
export function normalizeCollectionMarkdown(doc: CollectionDoc): CollectionDoc {
  if (!doc.content.every((node) => node.type === 'paragraph' && !node.attrs?.textAlign &&
    (node.content ?? []).every((child) => !child.marks?.length))) return doc
  const converted = parseCollectionDoc(markdownToCollectionDoc(collectionPlainText(doc)))
  const hasMarkdown = (node: CollectionNode): boolean => (node.type !== 'paragraph' && node.type !== 'text') ||
    Boolean(node.marks?.length) || Boolean(node.content?.some(hasMarkdown))
  return converted?.content.some(hasMarkdown) ? converted : doc
}
