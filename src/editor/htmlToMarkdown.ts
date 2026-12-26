import { DROPPED_WITH_CONTENT, isLinkTarget } from './htmlAllowlist'

/**
 * Safe HTML-to-Markdown converter for clipboard paste (ISC-1725 to ISC-1727).
 * Parses untrusted clipboard HTML exclusively through the browser's inert `DOMParser` (runs no
 * scripts, loads no external assets, never inserts markup into the live DOM), strips
 * `DROPPED_WITH_CONTENT` tags, validates every link/image URL through `isLinkTarget`, and returns
 * null when the HTML holds no semantic formatting (so plain text or code-editor copies paste as
 * plain text).
 */

const MAX_HTML_CHARS = 200_000
const MAX_NODES = 5_000
const MAX_DEPTH = 48

interface Context {
  nodes: number
  semantic: boolean
  paragraphs: number
}

class LimitExceeded extends Error {}

function countNode(ctx: Context): void {
  ctx.nodes++
  if (ctx.nodes > MAX_NODES) throw new LimitExceeded()
}

function collapseInlineWhitespace(text: string): string {
  return text.replace(/[\t\r\n]+/g, ' ').replace(/ {2,}/g, ' ')
}

function wrapInline(marker: string, content: string): string {
  const lead = /^[ \t]*/.exec(content)?.[0] ?? ''
  const trail = /[ \t]*$/.exec(content)?.[0] ?? ''
  const core = content.slice(lead.length, content.length - trail.length)
  if (core === '') return content
  return `${lead}${marker}${core}${marker}${trail}`
}

function wrapInlineCode(code: string): string {
  let maxRun = 0
  for (const m of code.matchAll(/`+/g)) {
    if (m[0].length > maxRun) maxRun = m[0].length
  }
  const fence = '`'.repeat(maxRun + 1)
  const needsPad =
    code.startsWith('`') ||
    code.endsWith('`') ||
    (code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '')
  return needsPad ? `${fence} ${code} ${fence}` : `${fence}${code}${fence}`
}

function codeFenceFor(code: string): string {
  let maxRun = 2
  for (const m of code.matchAll(/`{3,}/g)) {
    if (m[0].length > maxRun) maxRun = m[0].length
  }
  return '`'.repeat(maxRun + 1)
}

function languageHint(el: Element): string {
  const classes = [
    el.getAttribute('class') ?? '',
    el.parentElement?.getAttribute('class') ?? '',
  ].join(' ')
  const match = /(?:^|\s)(?:language-|lang-|highlight-source-)([a-z0-9_+-]+)/i.exec(classes)
  return match?.[1] ?? ''
}

function formatLinkTarget(href: string): string {
  const trimmed = href.trim()
  return /[\s()]/.test(trimmed) ? `<${trimmed}>` : trimmed
}

function escapeAlt(text: string): string {
  return text.replace(/[[\]]/g, (ch) => `\\${ch}`)
}

function renderInline(nodes: Iterable<Node>, ctx: Context, depth: number): string {
  if (depth > MAX_DEPTH) throw new LimitExceeded()
  let out = ''
  for (const node of nodes) {
    countNode(ctx)
    if (node.nodeType === 3) {
      out += collapseInlineWhitespace(node.textContent ?? '')
      continue
    }
    if (node.nodeType !== 1) continue
    const el = node as Element
    const tag = el.tagName.toLowerCase()
    if (DROPPED_WITH_CONTENT.has(tag)) continue
    if (tag === 'br') {
      out += '\n'
      continue
    }
    if (tag === 'code') {
      const raw = (el.textContent ?? '').replace(/\r\n?/g, '\n')
      if (raw !== '') {
        ctx.semantic = true
        out += wrapInlineCode(raw)
      }
      continue
    }
    if (tag === 'strong' || tag === 'b') {
      const inner = renderInline(el.childNodes, ctx, depth + 1)
      if (inner.trim() !== '') {
        ctx.semantic = true
        out += wrapInline('**', inner)
      } else {
        out += inner
      }
      continue
    }
    if (tag === 'em' || tag === 'i') {
      const inner = renderInline(el.childNodes, ctx, depth + 1)
      if (inner.trim() !== '') {
        ctx.semantic = true
        out += wrapInline('*', inner)
      } else {
        out += inner
      }
      continue
    }
    if (tag === 'del' || tag === 's' || tag === 'strike') {
      const inner = renderInline(el.childNodes, ctx, depth + 1)
      if (inner.trim() !== '') {
        ctx.semantic = true
        out += wrapInline('~~', inner)
      } else {
        out += inner
      }
      continue
    }
    if (tag === 'a') {
      const inner = renderInline(el.childNodes, ctx, depth + 1)
      const href = el.getAttribute('href')?.trim() ?? ''
      if (href !== '' && isLinkTarget(href)) {
        ctx.semantic = true
        const label = inner.trim() || href
        const lead = /^[ \t]*/.exec(inner)?.[0] ?? ''
        const trail = /[ \t]*$/.exec(inner)?.[0] ?? ''
        out += `${lead}[${label}](${formatLinkTarget(href)})${trail}`
      } else {
        out += inner
      }
      continue
    }
    if (tag === 'img') {
      const src = el.getAttribute('src')?.trim() ?? ''
      const alt = el.getAttribute('alt') ?? ''
      if (src !== '' && isLinkTarget(src)) {
        ctx.semantic = true
        out += `![${escapeAlt(alt)}](${formatLinkTarget(src)})`
      } else if (alt !== '') {
        out += alt
      }
      continue
    }
    out += renderInline(el.childNodes, ctx, depth + 1)
  }
  return out
}

function renderList(el: Element, ctx: Context, depth: number, indent: string): string {
  ctx.semantic = true
  const ordered = el.tagName.toLowerCase() === 'ol'
  const startAttr = ordered ? Number.parseInt(el.getAttribute('start') ?? '1', 10) : 1
  let index = Number.isFinite(startAttr) && startAttr >= 0 ? startAttr : 1
  const lines: string[] = []

  for (const child of Array.from(el.children)) {
    countNode(ctx)
    if (child.tagName.toLowerCase() !== 'li') continue
    const marker = ordered ? `${String(index)}. ` : '- '
    if (ordered) index++
    const childIndent = `${indent}${' '.repeat(marker.length)}`

    // Detect a leading task checkbox inside the <li>.
    let taskPrefix = ''
    const inlineParts: Node[] = []
    const nestedLists: Element[] = []
    for (const part of Array.from(child.childNodes)) {
      if (part.nodeType === 1) {
        const tag = (part as Element).tagName.toLowerCase()
        if (
          taskPrefix === '' &&
          tag === 'input' &&
          (part as Element).getAttribute('type')?.toLowerCase() === 'checkbox'
        ) {
          taskPrefix = (part as Element).hasAttribute('checked') ? '[x] ' : '[ ] '
          continue
        }
        if (tag === 'ul' || tag === 'ol') {
          nestedLists.push(part as Element)
          continue
        }
      }
      inlineParts.push(part)
    }

    const head = renderInline(inlineParts, ctx, depth + 1).trim()
    lines.push(`${indent}${marker}${taskPrefix}${head}`.trimEnd())
    for (const sub of nestedLists) {
      const subText = renderList(sub, ctx, depth + 1, childIndent)
      if (subText !== '') lines.push(subText)
    }
  }
  return lines.join('\n')
}

function renderTable(table: Element, ctx: Context, depth: number): string | null {
  const rows: { cells: string[]; aligns: (string | null)[] }[] = []
  const trs = Array.from(table.querySelectorAll('tr')).filter((tr) => tr.closest('table') === table)
  if (trs.length === 0) return null
  for (const tr of trs) {
    countNode(ctx)
    const cells: string[] = []
    const aligns: (string | null)[] = []
    for (const cell of Array.from(tr.children)) {
      const tag = cell.tagName.toLowerCase()
      if (tag !== 'td' && tag !== 'th') continue
      if (
        (Number.parseInt(cell.getAttribute('colspan') ?? '1', 10) || 1) > 1 ||
        (Number.parseInt(cell.getAttribute('rowspan') ?? '1', 10) || 1) > 1
      ) {
        return null
      }
      const raw = renderInline(cell.childNodes, ctx, depth + 1)
        .trim()
        .replace(/\|/g, '\\|')
        .replace(/\n+/g, '<br>')
      cells.push(raw)
      aligns.push(cell.getAttribute('align')?.trim().toLowerCase() ?? null)
    }
    if (cells.length > 0) rows.push({ cells, aligns })
  }
  if (rows.length === 0) return null
  const cols = Math.max(...rows.map((r) => r.cells.length))
  if (cols === 0) return null
  ctx.semantic = true

  const header = rows[0]
  if (header === undefined) return null
  const pad = (list: readonly string[]): string[] =>
    Array.from({ length: cols }, (_, i) => list[i] ?? '')
  const formatRow = (list: readonly string[]): string => `| ${pad(list).join(' | ')} |`
  const delimiter = Array.from({ length: cols }, (_, i) => {
    const align = header.aligns[i] ?? rows[1]?.aligns[i] ?? null
    if (align === 'center') return ':---:'
    if (align === 'right') return '---:'
    if (align === 'left') return ':---'
    return '---'
  })

  const out = [formatRow(header.cells), `| ${delimiter.join(' | ')} |`]
  for (const row of rows.slice(1)) out.push(formatRow(row.cells))
  return out.join('\n')
}

const BLOCK_CONTAINERS = new Set([
  'article',
  'aside',
  'blockquote',
  'body',
  'div',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'ul',
])

function renderBlocks(parent: Node, ctx: Context, depth: number): string[] {
  if (depth > MAX_DEPTH) throw new LimitExceeded()
  const blocks: string[] = []
  let inlineBuffer: Node[] = []

  const flushInline = (): void => {
    if (inlineBuffer.length === 0) return
    const text = renderInline(inlineBuffer, ctx, depth + 1).trim()
    inlineBuffer = []
    if (text !== '') blocks.push(text)
  }

  for (const node of Array.from(parent.childNodes)) {
    countNode(ctx)
    if (node.nodeType === 3) {
      if ((node.textContent ?? '').trim() !== '' || inlineBuffer.length > 0) {
        inlineBuffer.push(node)
      }
      continue
    }
    if (node.nodeType !== 1) continue
    const el = node as Element
    const tag = el.tagName.toLowerCase()
    if (DROPPED_WITH_CONTENT.has(tag)) continue

    if (!BLOCK_CONTAINERS.has(tag)) {
      inlineBuffer.push(el)
      continue
    }

    flushInline()

    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag.charAt(1))
      const text = renderInline(el.childNodes, ctx, depth + 1).trim()
      if (text !== '') {
        ctx.semantic = true
        blocks.push(`${'#'.repeat(level)} ${text}`)
      }
      continue
    }
    if (tag === 'p') {
      const text = renderInline(el.childNodes, ctx, depth + 1).trim()
      if (text !== '') {
        ctx.paragraphs++
        blocks.push(text)
      }
      continue
    }
    if (tag === 'hr') {
      ctx.semantic = true
      blocks.push('---')
      continue
    }
    if (tag === 'pre') {
      const codeEl = el.querySelector('code') ?? el
      const raw = (codeEl.textContent ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '')
      ctx.semantic = true
      const lang = languageHint(codeEl)
      const fence = codeFenceFor(raw)
      blocks.push(`${fence}${lang}\n${raw}\n${fence}`)
      continue
    }
    if (tag === 'ul' || tag === 'ol') {
      const list = renderList(el, ctx, depth + 1, '')
      if (list !== '') blocks.push(list)
      continue
    }
    if (tag === 'blockquote') {
      const inner = renderBlocks(el, ctx, depth + 1).join('\n\n')
      if (inner !== '') {
        ctx.semantic = true
        blocks.push(
          inner
            .split('\n')
            .map((line) => (line === '' ? '>' : `> ${line}`))
            .join('\n'),
        )
      }
      continue
    }
    if (tag === 'table') {
      const table = renderTable(el, ctx, depth + 1)
      if (table !== null) blocks.push(table)
      else blocks.push(...renderBlocks(el, ctx, depth + 1))
      continue
    }
    blocks.push(...renderBlocks(el, ctx, depth + 1))
  }

  flushInline()
  return blocks
}

/**
 * Converts untrusted clipboard HTML into clean Markdown, or returns null when the HTML is empty,
 * oversized, or contains no semantic formatting beyond plain text containers.
 */
export function htmlToMarkdown(html: string): string | null {
  if (html.trim() === '' || html.length > MAX_HTML_CHARS) return null
  if (typeof DOMParser === 'undefined') return null
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const ctx: Context = { nodes: 0, semantic: false, paragraphs: 0 }
    const blocks = renderBlocks(doc.body, ctx, 0)
    if (!ctx.semantic && ctx.paragraphs < 2) return null
    const result = blocks
      .join('\n\n')
      .replace(/\r\n?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    return result === '' ? null : result
  } catch {
    return null
  }
}
