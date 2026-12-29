// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { createFollowerState, createState } from '@/editor/create'
import { foldHeights } from '@/editor/minimapBlocks'
import { previewEffect } from '@/editor/previewMode'
import { readingEffect } from '@/editor/readingView'
import {
  closedSectionFolds,
  foldAllSections,
  foldAtCaret,
  hasSectionFolding,
  isSectionFoldedAtLine,
  scanFoldables,
  sectionFoldAtPos,
  toggleFoldAtCaret,
  unfoldAllSections,
  unfoldAtCaret,
} from '@/editor/sectionFold'
import { buildOutline, shownOutline } from '@/editor/stickyOutline'
import { scanHeadings } from '@/editor/headingSlug'

const SAMPLE = [
  '---',
  'title: Demo',
  '---',
  '',
  '# Top Section',
  'Intro paragraph.',
  '',
  '## Subsection A',
  'Body A line 1.',
  'Body A line 2.',
  '',
  '```ts',
  'const a = 1',
  '# not a heading',
  'const b = 2',
  '```',
  '',
  '## Empty Heading',
  '## Subsection B',
  'Body B.',
  '',
  'Setext Heading',
  '--------------',
  'Setext body.',
].join('\n')

function apply(state: EditorState, spec: ReturnType<typeof foldAtCaret>): EditorState {
  expect(spec).not.toBeNull()
  return state.update(spec!).state
}

describe('sectionFold: ISC-1733 & ISC-1734 (ATX, Setext, nested, code blocks, byte-exact)', () => {
  it('scans ATX headings, Setext headings, and fenced code blocks while skipping frontmatter, empty sections, and code headings', () => {
    const state = createState(SAMPLE, [], { preview: true })
    const regions = scanFoldables(state)

    // Frontmatter has no fold, `# not a heading` inside code fence is ignored, `## Empty Heading` has no body.
    const summary = regions.map((r) => ({
      kind: r.kind,
      line: r.headerLine,
      endLine: state.doc.lineAt(r.to).number,
      level: r.level,
    }))
    expect(summary).toEqual([
      { kind: 'heading', line: 5, endLine: 24, level: 1 },
      { kind: 'heading', line: 8, endLine: 16, level: 2 },
      { kind: 'code', line: 12, endLine: 16, level: undefined },
      { kind: 'heading', line: 19, endLine: 20, level: 2 },
      { kind: 'heading', line: 22, endLine: 24, level: 2 },
    ])
  })

  it('folds and unfolds heading sections and fenced code blocks without modifying a single byte', () => {
    let state = createState(SAMPLE, [], { preview: true })
    const beforeBytes = state.doc.toString()

    // Put caret inside Subsection A body (line 9) and fold -> folds Subsection A (line 8) and moves caret to line 8 end.
    state = state.update({ selection: { anchor: state.doc.line(9).from } }).state
    const foldTr = state.update(foldAtCaret(state)!)
    expect(foldTr.docChanged).toBe(false)
    state = foldTr.state
    expect(isSectionFoldedAtLine(state, 8)).toBe(true)
    expect(state.selection.main.head).toBe(state.doc.line(8).to)

    // Fold again from line 8 -> folds enclosing H1 (line 5), keeping nested H2 remembered.
    state = apply(state, foldAtCaret(state))
    expect(isSectionFoldedAtLine(state, 5)).toBe(true)
    expect(closedSectionFolds(state)).toHaveLength(1)
    expect(closedSectionFolds(state)[0]?.at).toBe(state.doc.line(5).from)

    // Unfold H1 -> H2 stays folded!
    state = apply(state, unfoldAtCaret(state))
    expect(isSectionFoldedAtLine(state, 5)).toBe(false)
    expect(isSectionFoldedAtLine(state, 8)).toBe(true)

    // Fold All & Unfold All
    const allTr = state.update(foldAllSections(state)!)
    expect(allTr.docChanged).toBe(false)
    state = allTr.state
    expect(isSectionFoldedAtLine(state, 5)).toBe(true)
    expect(isSectionFoldedAtLine(state, 12)).toBe(true)
    expect(isSectionFoldedAtLine(state, 22)).toBe(true)

    const openTr = state.update(unfoldAllSections(state)!)
    expect(openTr.docChanged).toBe(false)
    state = openTr.state
    expect(closedSectionFolds(state)).toHaveLength(0)
    expect(state.doc.toString()).toBe(beforeBytes)
  })

  it('folds tilde fences and toggles fold cleanly at caret', () => {
    const doc = ['# Title', '~~~py', 'x = 1', '~~~'].join('\n')
    let state = createState(doc, [], { preview: true })
    state = state.update({ selection: { anchor: state.doc.line(3).from } }).state
    state = apply(state, toggleFoldAtCaret(state))
    expect(isSectionFoldedAtLine(state, 2)).toBe(true)
    state = apply(state, toggleFoldAtCaret(state))
    expect(isSectionFoldedAtLine(state, 2)).toBe(false)
  })

  it('is disabled on plain-source states without the Markdown parser', () => {
    const plain = createState(SAMPLE, [], { parser: false })
    expect(hasSectionFolding(plain)).toBe(false)
    expect(foldAtCaret(plain)).toBeNull()
  })
})

describe('sectionFold: ISC-1735 (Live Preview, Source view, Reading view persistence)', () => {
  it('persists folds across Live Preview, Source view, and Reading view toggles', () => {
    let state = createFollowerState({ doc: createState(SAMPLE).doc })
    // Live Preview -> fold line 8 and line 19.
    state = apply(state, sectionFoldAtPos(state, state.doc.line(8).from, false))
    state = apply(state, sectionFoldAtPos(state, state.doc.line(19).from, false))
    expect(closedSectionFolds(state)).toHaveLength(2)

    // Toggle to Source view
    const toSource = previewEffect(state, false)
    expect(toSource).not.toBeNull()
    state = state.update({ effects: toSource! }).state
    expect(closedSectionFolds(state)).toHaveLength(2)
    expect(isSectionFoldedAtLine(state, 8)).toBe(true)

    // Can fold another section while in Source view
    state = apply(state, sectionFoldAtPos(state, state.doc.line(22).from, false))
    expect(closedSectionFolds(state)).toHaveLength(3)

    // Toggle back to Live Preview and then Reading view
    const toLive = previewEffect(state, true)
    expect(toLive).not.toBeNull()
    state = state.update({ effects: toLive! }).state
    const toReading = readingEffect(state, true)
    expect(toReading).not.toBeNull()
    state = state.update({ effects: toReading! }).state
    expect(closedSectionFolds(state)).toHaveLength(3)

    // Unfold inside Reading view (read-only) still succeeds because docChanged is false
    state = apply(state, sectionFoldAtPos(state, state.doc.line(8).from, true))
    expect(closedSectionFolds(state)).toHaveLength(2)
    expect(isSectionFoldedAtLine(state, 8)).toBe(false)
  })
})

describe('sectionFold: ISC-1736 (auto-open on selection jump)', () => {
  it('auto-opens enclosing folds when selection lands inside a folded heading or code block', () => {
    let state = createState(SAMPLE, [], { preview: true })
    state = apply(state, sectionFoldAtPos(state, state.doc.line(5).from, false))
    state = apply(state, sectionFoldAtPos(state, state.doc.line(12).from, false))
    expect(isSectionFoldedAtLine(state, 5)).toBe(true)

    // Jump selection to line 14 inside the nested code block -> opens both H1 and code block.
    state = state.update({ selection: { anchor: state.doc.line(14).from } }).state
    expect(isSectionFoldedAtLine(state, 5)).toBe(false)
    expect(isSectionFoldedAtLine(state, 12)).toBe(false)
  })

  it('keeps fold closed when selection stays on the heading line itself', () => {
    let state = createState(SAMPLE, [], { preview: true })
    state = apply(state, sectionFoldAtPos(state, state.doc.line(8).from, false))
    state = state.update({ selection: { anchor: state.doc.line(8).from + 4 } }).state
    expect(isSectionFoldedAtLine(state, 8)).toBe(true)
  })
})

describe('sectionFold: ISC-1737 (minimap and sticky headings awareness)', () => {
  it('collapses folded lines in minimap foldHeights and hides nested headings from sticky shownOutline', () => {
    let state = createState(SAMPLE, [], { preview: true })
    state = apply(state, sectionFoldAtPos(state, state.doc.line(8).from, false))

    const heights = foldHeights(state)
    expect(heights).toEqual([{ first: 9, last: 16, height: 0 }])

    // Now fold H1 (line 5) which hides Subsection A (8), Empty Heading (18), Subsection B (19), Setext (22).
    state = apply(state, sectionFoldAtPos(state, state.doc.line(5).from, false))
    const outline = buildOutline(
      state.doc,
      scanHeadings(state.doc).map((h) => ({ level: h.level, line: h.line })),
    )
    const shown = shownOutline(outline, closedSectionFolds(state))
    expect(shown.positions).toEqual([state.doc.line(5).from])
  })
})

describe('sectionFold: ISC-1738 (DOM chevron toggle and collapsed pill widgets)', () => {
  it('renders hover chevrons with data-hint (no title) and clickable fold pills', () => {
    const parent = document.createElement('div')
    document.body.append(parent)
    const view = new EditorView({
      state: createState(SAMPLE, [], { preview: true }),
      parent,
    })
    try {
      const toggles = view.dom.querySelectorAll<HTMLElement>('[data-fold-toggle]')
      expect(toggles.length).toBeGreaterThan(0)
      for (const toggle of toggles) {
        expect(toggle.hasAttribute('title')).toBe(false)
        expect(toggle.dataset.hint).toBeTruthy()
      }

      // Click the first toggle (H1) to fold.
      toggles[0]?.click()
      expect(isSectionFoldedAtLine(view.state, 5)).toBe(true)

      const pill = view.dom.querySelector<HTMLElement>('[data-fold-pill]')
      expect(pill).not.toBeNull()
      expect(pill?.hasAttribute('title')).toBe(false)
      expect(pill?.dataset.hint).toContain('Unfold')

      // Click the pill to unfold.
      pill?.click()
      expect(isSectionFoldedAtLine(view.state, 5)).toBe(false)
    } finally {
      view.destroy()
      parent.remove()
    }
  })

  it('keeps a folded code block closed on keyboard/pointer cursor moves while still unfolding on programmatic jumps', () => {
    let state = createState(SAMPLE, [], { preview: true })
    // Fold the fenced code block on line 12 (```ts .. ``` on line 16).
    state = apply(state, sectionFoldAtPos(state, state.doc.line(12).from, false))
    expect(isSectionFoldedAtLine(state, 12)).toBe(true)

    // Landing right after the fold (entry.to) or moving via keyboard/pointer stays folded.
    const foldEnd = state.doc.line(16).to
    state = state.update({ selection: { anchor: foldEnd }, userEvent: 'select.keyboard' }).state
    expect(isSectionFoldedAtLine(state, 12)).toBe(true)

    state = state.update({
      selection: { anchor: state.doc.line(13).from },
      userEvent: 'select.pointer',
    }).state
    expect(isSectionFoldedAtLine(state, 12)).toBe(true)

    // Programmatic jump (Find / Go to Line / Outline) into the hidden body auto-opens it.
    state = state.update({ selection: { anchor: state.doc.line(13).from } }).state
    expect(isSectionFoldedAtLine(state, 12)).toBe(false)
  })
})
