import { fromMarkdown } from 'mdast-util-from-markdown'
import type { RootContent } from 'mdast'

/** Render a small, inert Markdown vocabulary using DOM nodes, never HTML. */
export function renderProse(text: string, document: Document): DocumentFragment {
  const fragment = document.createDocumentFragment()

  function children(parent: Node, items: RootContent[]) {
    for (const item of items) append(parent, item)
  }

  function append(parent: Node, item: RootContent) {
    switch (item.type) {
      case 'text':
      case 'html':
        parent.appendChild(document.createTextNode(item.value))
        return
      case 'break':
        parent.appendChild(document.createElement('br'))
        return
      case 'image':
      case 'imageReference':
        parent.appendChild(document.createTextNode(item.alt ?? ''))
        return
      case 'definition':
        return
      case 'link':
      case 'linkReference':
        // Display their labels without exposing navigation or network access.
        children(parent, item.children)
        return
      case 'code': {
        const pre = document.createElement('pre')
        const code = document.createElement('code')
        code.textContent = item.value
        pre.append(code)
        parent.appendChild(pre)
        return
      }
      case 'paragraph': {
        // Existing unformatted lessons can be long. Group complete sentences
        // into paragraphs without deleting, rewriting, or reordering any text.
        if (item.children.length === 1 && item.children[0].type === 'text' && item.children[0].value.length > 320) {
          for (const part of sentenceParagraphs(item.children[0].value)) {
            const paragraph = document.createElement('p')
            paragraph.textContent = part
            parent.appendChild(paragraph)
          }
          return
        }
        break
      }
    }

    const tags: Partial<Record<RootContent['type'], keyof HTMLElementTagNameMap>> = {
      paragraph: 'p', strong: 'strong', emphasis: 'em', inlineCode: 'code',
      heading: 'h4', blockquote: 'blockquote', list: item.type === 'list' && item.ordered ? 'ol' : 'ul',
      listItem: 'li', thematicBreak: 'hr',
    }
    const tag = tags[item.type]
    if (!tag) {
      if ('children' in item) children(parent, item.children)
      else if ('value' in item) parent.appendChild(document.createTextNode(String(item.value)))
      return
    }
    const element = document.createElement(tag)
    if (item.type === 'list' && item.ordered && item.start != null) element.setAttribute('start', String(item.start))
    if ('children' in item) children(element, item.children)
    if ('value' in item) element.textContent = item.value
    parent.appendChild(element)
  }

  children(fragment, fromMarkdown(text).children)
  return fragment
}

function sentenceParagraphs(text: string): string[] {
  const paragraphs: string[] = []
  let pending = ''
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)) {
    if (pending.length >= 140 && pending.length + segment.length > 220) {
      paragraphs.push(pending)
      pending = ''
    }
    pending += segment
  }
  if (pending) paragraphs.push(pending)
  return paragraphs
}
