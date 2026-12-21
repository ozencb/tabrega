import { defaultKeymap, history, historyKeymap, isolateHistory, redo, redoDepth, undo, undoDepth } from '@codemirror/commands'
import { lintGutter, setDiagnostics } from '@codemirror/lint'
import { EditorState } from '@codemirror/state'
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view'
import { useEffect, useEffectEvent, useImperativeHandle, useRef, type Ref } from 'react'
import type { TextError } from '../player/parse-song.ts'

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--ink)', backgroundColor: 'transparent', fontSize: '14px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '22px' },
  '.cm-content': { caretColor: 'var(--accent)' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--muted)', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--soft) 50%, transparent)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--soft) !important' },
  '.cm-tooltip': { backgroundColor: 'var(--paper)', color: 'var(--ink)', border: '1px solid var(--line)' },
})

export interface TextChange {
  text: string
  /** Typed by hand, so more is probably coming. */
  typed: boolean
  canUndo: boolean
  canRedo: boolean
}

export interface TextHandle {
  /** Changes only the part that differs, as one step to undo. */
  replace(text: string): void
  undo(): void
  redo(): void
}

interface Props {
  ref: Ref<TextHandle>
  initial: string
  errors: TextError[]
  visible: boolean
  onChange(change: TextChange): void
  onSave(): void
}

function difference(before: string, after: string) {
  let from = 0
  while (from < before.length && from < after.length && before[from] === after[from]) from++
  let end = 0
  while (end < before.length - from && end < after.length - from && before.at(-1 - end) === after.at(-1 - end)) end++
  return { from, to: before.length - end, insert: after.slice(from, after.length - end) }
}

/** Holds the song's text and its undo history, also while it is hidden. */
export function TextPane({ ref, initial, errors, visible, onChange, onSave }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(null)
  const changed = useEffectEvent(onChange)
  const save = useEffectEvent(onSave)

  useImperativeHandle(ref, () => ({
    replace(text) {
      const editor = view.current
      if (!editor) return
      editor.dispatch({ changes: difference(editor.state.doc.toString(), text), annotations: isolateHistory.of('full') })
    },
    undo: () => void (view.current && undo(view.current)),
    redo: () => void (view.current && redo(view.current)),
  }))

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial,
        extensions: [
          lineNumbers(),
          lintGutter(),
          history(),
          highlightActiveLine(),
          keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => (save(), true) }, ...historyKeymap, ...defaultKeymap]),
          EditorView.contentAttributes.of({ 'aria-label': 'Song text', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
          EditorView.updateListener.of(update => {
            if (!update.docChanged) return
            changed({
              text: update.state.doc.toString(),
              typed: update.transactions.some(step => step.isUserEvent('input') || step.isUserEvent('delete')),
              canUndo: undoDepth(update.state) > 0,
              canRedo: redoDepth(update.state) > 0,
            })
          }),
          theme,
        ],
      }),
    })
    view.current = editor
    return () => editor.destroy()
  }, [initial])

  useEffect(() => {
    if (visible) view.current?.focus()
  }, [visible])

  useEffect(() => {
    const editor = view.current
    if (!editor) return
    const { doc } = editor.state
    const diagnostics = errors.map(({ line, column, message }) => {
      const at = doc.line(Math.min(line, doc.lines))
      const from = Math.min(at.from + column - 1, at.to)
      const length = /^\S*/.exec(doc.sliceString(from, at.to))?.[0].length ?? 0
      return { from, to: Math.max(from + length, from), severity: 'error' as const, message }
    })
    editor.dispatch(setDiagnostics(editor.state, diagnostics))
  }, [errors])

  return <div className="text-pane" ref={host} />
}
