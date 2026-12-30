import {
  EditorSelection,
  type ChangeDesc,
  type ChangeSet,
  type EditorState,
  type StateEffect,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { loadCodeLanguages } from '@/editor/codeLanguages'
import { holdJump } from '@/editor/holdJump'
import {
  PARSE_AHEAD,
  parsedChars,
  parsedUpTo,
  parseLater,
  parseToward,
  SHOW_BUDGET_MS,
} from '@/editor/parsed'
import { previewShown } from '@/editor/previewMode'
import { revealMarkEffect } from '@/editor/revealMark'
import { syncAnnotation, type FollowerLink } from '@/editor/sync'
import type { Endings } from '@/lib/endings'

/** True when the line of text at `pos` is drawn inside the view's box. */
function isOnScreen(view: EditorView, pos: number): boolean {
  const place = view.coordsAtPos(pos)
  const box = view.scrollDOM.getBoundingClientRect()
  return place !== null && place.top >= box.top && place.bottom <= box.bottom
}

/**
 * The first and last position of the lines that are wholly inside the view's box, or null when
 * there is none. From what is measured already, since it runs on every tab switch.
 */
function linesOnScreen(view: EditorView): { from: number; to: number } | null {
  const box = view.scrollDOM.getBoundingClientRect()
  const top = box.top - view.documentTop
  const bottom = box.bottom - view.documentTop
  const whole = view.viewportLineBlocks.filter((line) => line.top >= top && line.bottom <= bottom)
  const first = whole[0]
  const last = whole.at(-1)
  return first === undefined || last === undefined ? null : { from: first.from, to: last.to }
}

/** What a follower needs from the document it follows. */
export interface FollowerHost {
  forward(origin: Follower, transactions: readonly Transaction[]): void
  undo(origin: Follower): boolean
  redo(origin: Follower): boolean
  endings(): Endings
  /** Turns a follower's state into live preview of a file above the size limit, or back. */
  parsing(rendered: boolean): StateEffect<unknown>
}

/**
 * Told when the whole parse of a rendered tab begins and when it ends, so the session can say
 * which renders were seen to the end.
 */
export interface RenderWatcher {
  /** Resolves once the session on disk no longer counts the tab as rendered. */
  started(tab: string): Promise<void>
  finished(tab: string): void
}

let renders: RenderWatcher | undefined

/** One watcher, the session's. */
export function watchRenders(watcher: RenderWatcher): void {
  renders = watcher
}

/**
 * One tab's editor state, kept in step with its document. While a view shows it, the view owns the
 * state and changes from other tabs are dispatched into it. While no view shows it (a tab behind
 * another in its pane, or no view at all, as in tests), changes from elsewhere are only noted, as
 * one composed change set, and applied when the state is next read. That keeps typing in one pane
 * from doing parse work in every parked tab.
 */
export class Follower implements FollowerLink {
  readonly id: string
  #state: EditorState
  #pending: ChangeSet | null = null
  #view: EditorView | null = null
  readonly #host: FollowerHost
  /**
   * Where this tab was scrolled to when it last left the screen, as the effect CodeMirror gives for
   * it. It names a place in the text, not a number of pixels, so it still means the same place when
   * the text above it changed meanwhile. Null until the tab has been shown and left once.
   */
  #scroll: StateEffect<unknown> | null = null

  constructor(id: string, host: FollowerHost, makeState: (link: FollowerLink) => EditorState) {
    this.id = id
    this.#host = host
    this.#state = makeState(this)
  }

  /** The follower's state as it is now, with any changes made elsewhere applied. */
  get state(): EditorState {
    if (this.#view !== null) return this.#view.state
    if (this.#pending !== null) {
      this.#mapScroll(this.#pending)
      this.#state = this.#state.update({
        changes: this.#pending,
        annotations: syncAnnotation.of(true),
      }).state
      this.#pending = null
    }
    return this.#state
  }

  /** True while a view shows this state. */
  get shown(): boolean {
    return this.#view !== null
  }

  /** The view that shows this state, or null. Find and replace run their commands on it. */
  get view(): EditorView | null {
    return this.#view
  }

  /** How far the last view had drawn when this tab left it, or null before it was ever shown. */
  #seen: number | null = null

  /** The whole lines that were on screen when this tab last left it, or null before that. */
  #onScreen: { from: number; to: number } | null = null

  /** True while this tab of a file above the size limit is asked to be drawn rendered. */
  #rendered = false
  /** True until the whole text of such a tab is parsed: nothing of it is drawn rendered before. */
  #whole = false
  /**
   * What the parser waits for, or null when nothing is under way: the load of the code block
   * languages, as a parse begun before would skip those blocks and go over them again on screen,
   * and the session's note of the render, so that one the app dies in is not begun again.
   */
  #loading: Promise<void> | null = null

  get rendered(): boolean {
    return this.#rendered
  }

  /**
   * Asks for live preview on a tab that opens as plain source, or for its source again, which
   * drops the parser and what it had done. No view may be showing the state: the pane takes it back
   * first, so that a half-parsed text is never drawn.
   */
  render(rendered: boolean): void {
    if (rendered === this.#rendered) return
    this.#rendered = rendered
    this.#whole = rendered
    if (!rendered) {
      this.#loading = null
      this.reconfigure(this.#host.parsing(false))
      return
    }
    const noted = renders?.started(this.id) ?? Promise.resolve()
    const waits = [noted, loadCodeLanguages(this.state.doc)]
    // Neither holds the render back for good: it goes on without a language or a note.
    const loading = Promise.allSettled(waits).then(() => {
      // Not when the render was called off meanwhile, or asked for anew.
      if (this.#loading !== loading) return
      this.#loading = null
      this.reconfigure(this.#host.parsing(true))
    })
    this.#loading = loading
  }

  /**
   * Parses toward the place this tab shows next, or with `all` to the end, for about `budget`
   * milliseconds. True once there, and always for plain source and raw Markdown, which need no
   * parser to be drawn right. Nothing in the document changes.
   */
  prepare(budget: number, reach: 'shown' | 'all' = 'shown'): boolean {
    if (this.#loading !== null) return false
    const state = this.state
    if (!previewShown(state)) return true
    const upto = reach === 'all' ? state.doc.length : this.#shownEnd(state)
    if (parsedUpTo(state, upto)) {
      this.#parsedWhole()
      return true
    }
    if (!parseToward(state, upto, budget)) return false
    this.#parsedWhole()
    const annotations = syncAnnotation.of(true)
    if (this.#view !== null) this.#view.dispatch({ annotations })
    else this.#state = state.update({ annotations }).state
    return true
  }

  /** A render is over once the parse it waited for has reached the end of the text. */
  #parsedWhole(): void {
    if (!this.#whole) return
    this.#whole = false
    renders?.finished(this.id)
  }

  /** How much of the parse the place this tab shows next needs is done, from 0 to 1. */
  parseShare(): number {
    if (this.#loading !== null) return 0
    const state = this.state
    const upto = Math.min(this.#shownEnd(state), state.doc.length)
    if (!previewShown(state) || upto === 0) return 1
    return Math.min(1, parsedChars(state) / upto)
  }

  /** How far the text must be parsed before the place this tab shows next can be drawn. */
  #shownEnd(state: EditorState): number {
    if (this.#whole) return state.doc.length
    return (this.#revealOnShow ?? this.#seen ?? state.selection.main.head) + PARSE_AHEAD
  }

  /** The selection nobody has placed yet, which the tab opens at the top of the page for. */
  #unplaced: EditorSelection | null = null

  /**
   * Says the caret is where a document with frontmatter opens, and not where anyone put it. The
   * first show then starts at the top of the page, however far down that caret is: in source view
   * the whole frontmatter is above it.
   */
  openAtTop(): void {
    this.#unplaced = this.state.selection
  }

  /** Puts this state in `view`, which must not be showing another follower. */
  show(view: EditorView): void {
    // Never source: whatever the first frame shows is parsed before the view gets it.
    this.prepare(SHOW_BUDGET_MS)
    const state = this.state
    this.#view = null
    view.setState(state)
    this.#view = view
    if (this.#revealOnShow !== null) {
      const pos = Math.min(this.#revealOnShow, view.state.doc.length)
      this.#revealOnShow = null
      view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'start' }) })
      this.#hold(view, pos)
      return
    }
    // The pane's one view keeps its scroll offset across `setState`, so without this a tab opens
    // wherever the tab before it was scrolled to. A tab shown before goes back to where it was; a
    // new one starts at its caret, which is the top for a new file.
    const place = this.#unplaced?.eq(state.selection) === true ? 0 : state.selection.main.head
    this.#unplaced = null
    view.dispatch({
      effects: this.#scroll ?? EditorView.scrollIntoView(place, { y: 'center' }),
    })
  }

  /** How often `reveal` took the caret somewhere. Back and Forward keep such a jump however short. */
  #jumps = 0

  get jumps(): number {
    return this.#jumps
  }

  /** A position to scroll to the top of the view when this state is next shown. */
  #revealOnShow: number | null = null

  /** Ends the hold on the last jump, which keeps its place while the page settles. */
  #letGo: (() => void) | null = null

  #hold(view: EditorView, pos: number): void {
    this.#letGo?.()
    this.#letGo = holdJump(view, pos)
  }

  /**
   * Puts the caret at `pos` and scrolls it to the top of the view. A follower no view shows keeps
   * the scroll for when it is shown, so a jump into a tab that is about to open still lands.
   * `length` characters from `pos` are marked as the match the jump is about, until the caret
   * moves. Only a folder search gives one, so the mark goes and comes with its other marks.
   */
  reveal(pos: number, length = 0): void {
    this.#jumps += 1
    const doc = this.state.doc
    const at = Math.max(0, Math.min(pos, doc.length))
    const selection = EditorSelection.cursor(at)
    const mark = revealMarkEffect.of(
      length > 0 ? { from: at, to: Math.min(at + length, doc.length), search: true } : null,
    )
    if (this.#view !== null) {
      this.#view.dispatch({
        selection,
        effects: [EditorView.scrollIntoView(at, { y: 'start' }), mark],
      })
      this.#hold(this.#view, at)
      return
    }
    // No view draws it yet, so the parsing waits until one is about to.
    this.dispatch({ selection, effects: mark, annotations: parseLater.of(true) })
    this.#revealOnShow = at
  }

  /**
   * Puts the caret back at `pos`, for Back and Forward. Unlike a jump, it leaves the scroll alone
   * when the place is on screen already, or was when this tab was last shown; otherwise it brings
   * the place to the middle.
   */
  returnTo(pos: number): void {
    const { doc, selection } = this.state
    const at = Math.max(0, Math.min(pos, doc.length))
    if (selection.main.head === at) return
    const view = this.#view
    const onScreen =
      view === null
        ? this.#onScreen !== null && at >= this.#onScreen.from && at <= this.#onScreen.to
        : isOnScreen(view, at)
    const mark = revealMarkEffect.of(null)
    const toMiddle = EditorView.scrollIntoView(at, { y: 'center' })
    this.dispatch({
      selection: EditorSelection.cursor(at),
      effects: view === null || onScreen ? mark : [mark, toMiddle],
      ...(view === null ? { annotations: parseLater.of(true) } : {}),
    })
    // With no scroll remembered, the tab opens with its caret in the middle.
    if (view === null) {
      this.#revealOnShow = null
      this.#unplaced = null
      if (!onScreen) this.#scroll = null
    }
  }

  /** Takes the state back from its view, which is about to show something else. */
  park(): void {
    if (this.#view === null) return
    this.#letGo?.()
    this.#letGo = null
    this.#scroll = this.#view.scrollSnapshot()
    this.#seen = this.#view.viewport.to
    this.#onScreen = linesOnScreen(this.#view)
    this.#state = this.#view.state
    this.#view = null
  }

  /** A change the user (or a test) makes here. Goes through the view when one shows this state. */
  dispatch(spec: TransactionSpec): void {
    if (this.#view !== null) {
      this.#view.dispatch(spec)
      return
    }
    const tr = this.state.update(spec)
    this.#mapScroll(tr.changes)
    this.#state = tr.state
    this.#host.forward(this, [tr])
  }

  /** Applies a change the document made, from another follower or from undo and redo. */
  receive(changes: ChangeSet, selection?: EditorSelection): void {
    if (this.#view !== null) {
      this.#view.dispatch({
        changes,
        selection,
        scrollIntoView: selection !== undefined,
        annotations: syncAnnotation.of(true),
      })
    } else if (selection !== undefined) {
      this.#mapScroll(changes)
      this.#state = this.state.update({
        changes,
        selection,
        annotations: syncAnnotation.of(true),
      }).state
    } else {
      this.#pending = this.#pending === null ? changes : this.#pending.compose(changes)
    }
  }

  /** Keeps the remembered scroll on the same text when a change lands above or inside it. */
  #mapScroll(changes: ChangeDesc): void {
    this.#scroll = this.#scroll?.map(changes) ?? null
    if (this.#seen !== null) this.#seen = changes.mapPos(this.#seen)
    if (this.#onScreen !== null) {
      const { from, to } = this.#onScreen
      this.#onScreen = { from: changes.mapPos(from), to: changes.mapPos(to) }
    }
  }

  /** Applies a setting change the document made, such as the file turning read-only. */
  reconfigure(effect: StateEffect<unknown>): void {
    const annotations = syncAnnotation.of(true)
    if (this.#view !== null) {
      this.#view.dispatch({ effects: effect, annotations })
    } else {
      this.#state = this.state.update({ effects: effect, annotations }).state
    }
  }

  forward(transactions: readonly Transaction[]): void {
    this.#host.forward(this, transactions)
  }

  undo(): boolean {
    return this.#host.undo(this)
  }

  redo(): boolean {
    return this.#host.redo(this)
  }

  endings(): Endings {
    return this.#host.endings()
  }
}
