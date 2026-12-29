// What a press in the pane's tab `notes` does (PROTOCOL 22): which book and which note stand open, and what the office is
// asked for. Every press on a note does what the command of that name does, through the same function of the office. The
// wiring (hooks/register.tsx) hands in the office and the state; no engine is known here, so every press is tested
// without a pane.

import type { Ask } from '../core/asks'
import type { NoteBook } from '../core/commands'
import { readRef, refIn } from '../core/notes'
import type { PaneUi } from '../core/types'
import { rowKey, titleKey } from './keys'
import type { PaneActions } from './pane'
import type { Hand } from './rights'

/** The book and the number that a note of the open book is named by. Undefined: this is the name of no note. */
export function noteAt(book: string, id: string): { book: NoteBook; n: number } | undefined {
  const ref = refIn(book, id)
  const read = ref === undefined ? undefined : readRef(ref, { what: 'own', seat: '' })

  return read === undefined ? undefined : { book: read.what === 'own' ? { seat: read.seat } : { list: read.what }, n: read.n }
}

export type NotesPort = {
  office: () =>
    | {
        shareNote: (name: string, n: number) => Promise<string>
        refuseNote: (name: string, n: number) => Promise<string>
        dropNote: (book: NoteBook, n: number) => Promise<{ ask: Ask; go: () => Promise<string> } | { said: string }>
      }
    | undefined
  /** Stores where the boss is, then hands the keyboard to a button of the drawing that comes of it. */
  moved: (change: (was: PaneUi) => PaneUi, hand?: (now: PaneUi) => Hand | undefined) => void
  /** Brings a button of the next drawing into view, where it is not. The keyboard stays where it is. */
  show: (key: string) => void
  /** Reads for the pane the book that stands open by now, whichever was open when the press was made. */
  read: () => void
  told: (line: string) => void
  /** Puts a question to the boss: true only for its yes. `undone`: what was not done, for a question that could not be put. */
  sure: (ask: Ask, undone: string) => Promise<boolean>
}

type Acts = Pick<PaneActions, 'pickBook' | 'pickNote' | 'openNote' | 'shareNote' | 'refuseNote' | 'dropNote' | 'turnNotes'>

export function notesActs({ office, moved, show, read, told, sure }: NotesPort): Acts {
  /** What was done shows in the book at once: the next look of the office is a moment away. */
  const answered = (line: Promise<string>): void =>
    void line
      .then(text => {
        told(text)
        read()
      })
      .catch(() => undefined)

  return {
    pickBook: book => {
      moved(
        was => ({ ...was, book: was.book === book ? '' : book, note: '', older: 0, leaf: 0 }),
        now => {
          // Only now: of two quick presses that one drawing took, the second undoes the first.
          read()

          return now.book === book ? { key: titleKey('book', book), show: 'center' } : { key: rowKey('book', book, false) }
        },
      )
    },
    openNote: (book, ref) => {
      moved(
        was => ({ ...was, tab: 'notes', typing: '', book, note: ref, older: 0, leaf: 0 }),
        () => {
          read()

          return { key: titleKey('book', book), show: 'center' }
        },
      )
    },
    pickNote: (ref, page, last) => {
      moved(was => ({ ...was, note: was.note === ref ? '' : ref, older: page, leaf: 0 }))
      if (last !== undefined) show(last)
    },
    turnNotes: (what, page) => moved(was => (what === 'older' ? { ...was, older: page, note: '' } : { ...was, leaf: page })),
    shareNote: (member, id) => {
      const at = office()

      if (at !== undefined) answered(at.shareNote(member, Number(id)))
    },
    refuseNote: (member, id) => {
      const at = office()

      if (at !== undefined) answered(at.refuseNote(member, Number(id)))
    },
    dropNote: (book, ref) => {
      const at = noteAt(book, ref)
      const from = office()

      if (at === undefined || from === undefined) return

      const drop = async (): Promise<void> => {
        const asked = await from.dropNote(at.book, at.n)

        if ('said' in asked) return told(asked.said)
        if (await sure(asked.ask, 'nothing was dropped')) answered(asked.go())
      }

      void drop().catch(() => undefined)
    },
  }
}
