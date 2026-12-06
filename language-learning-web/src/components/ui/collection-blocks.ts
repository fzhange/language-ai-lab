import { Node } from '@tiptap/core'

export const CollectionHorizontalRule = Node.create({
  name: 'horizontalRule',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML: () => [{ tag: 'hr[data-collection-divider]' }],
  renderHTML: () => ['hr', { 'data-collection-divider': '' }],
})

export const CollectionSectionDivider = Node.create({
  name: 'sectionDivider',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: () => ({ title: {
    default: '',
    parseHTML: (element) => element.getAttribute('data-title') ?? '',
    renderHTML: ({ title }) => ({ 'data-title': title }),
  } }),
  parseHTML: () => [{ tag: 'div[data-collection-section]' }],
  renderHTML: ({ node }) => ['div', { 'data-collection-section': '', 'data-title': node.attrs.title }, ['span', {}, node.attrs.title]],
})

export const CollectionSummaryBlock = Node.create({
  name: 'summaryBlock',
  group: 'block',
  content: 'paragraph+',
  defining: true,
  addAttributes: () => ({ color: {
    default: 'blue',
    parseHTML: (element) => element.getAttribute('data-color') ?? 'blue',
    renderHTML: ({ color }) => ({ 'data-color': color }),
  } }),
  parseHTML: () => [{ tag: 'aside[data-collection-summary]' }],
  renderHTML: ({ node }) => ['aside', { 'data-collection-summary': '', 'data-color': node.attrs.color }, 0],
})

// 表格节点刻意保持最简：没有合并单元格、列宽拖拽，结构完全对应 Markdown GFM 表格，
// 这样富文本、Markdown 与收藏文档三者可以无损互转。
export const CollectionTable = Node.create({
  name: 'table',
  group: 'block',
  content: 'tableRow+',
  isolating: true,
  parseHTML: () => [{ tag: 'table' }],
  renderHTML: () => ['table', 0],
})

export const CollectionTableRow = Node.create({
  name: 'tableRow',
  content: '(tableCell | tableHeader)+',
  defining: true,
  parseHTML: () => [{ tag: 'tr' }],
  renderHTML: () => ['tr', 0],
})

export const CollectionTableCell = Node.create({
  name: 'tableCell',
  content: 'paragraph+',
  isolating: true,
  parseHTML: () => [{ tag: 'td' }],
  renderHTML: () => ['td', 0],
})

export const CollectionTableHeader = Node.create({
  name: 'tableHeader',
  content: 'paragraph+',
  isolating: true,
  parseHTML: () => [{ tag: 'th' }],
  renderHTML: () => ['th', 0],
})
