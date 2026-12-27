// What a press in the pane's tab `permissions` does (PROTOCOL 19): the words the office is given, what a second press
// takes back, and where the boss is in the tab. The wiring (hooks/register.tsx) hands in the office and the state; no
// engine and no element is known here, so every press is tested without a pane.

import type { GearRow, KeptName, PaneUi, RightsRow, View } from '../core/types'
import { EVERY, PERMISSION_IDS, allowed, denied, itemOf, itemWord, listOf, startMay } from '../core/permissions'
import type { Item, Rights } from '../core/permissions'
import { hasNeed } from '../core/refused'
import { addKey, rowKey, titleKey, turnedKey } from './keys'
import type { PaneActions } from './pane'

/** A row of the view as the value the catalog's own functions read. */
export function rightsOfRow(row: RightsRow): Rights {
  const may = startMay(row.kind)

  for (const id of PERMISSION_IDS) may[id] = row.may.includes(id)

  return { may, skills: [...row.skills], servers: [...row.servers], plugins: [...row.plugins] }
}

/** The member has exactly this item: a permission that is on, a name that stands in its own list. */
export function hasItem(rights: Rights, item: Item): boolean {
  return item.kind === 'may' ? rights.may[item.id] : rights[listOf(item.kind)].includes(item.name)
}

/** What the last press that gave something added: whose, for which line, the items, and what the member had right after it. */
export type LastGiven = { name: string; word: string; added: Item[]; after: string }

/** What a member has as one text, to tell whether anything changed since. */
function mark(rights: Rights): string {
  return JSON.stringify([Object.entries(rights.may).filter(([, on]) => on).map(([id]) => id).sort(), [...rights.skills].sort(), [...rights.servers].sort(), [...rights.plugins].sort()])
}

/**
 * A press on the line of `word`: what is off is given, what is on is taken away. The press right after the one that
 * gave it takes back everything that one added (`pr` gives `push` and `read-remote` along), and nothing the member had
 * before; once anything else of the member changed, it takes what the line says, as `/crew deny` does. Undefined: the
 * word is no item. Items come out, never words: a name may hold what a typed line is cut at (`ux,everything`).
 */
export function pressOf(row: RightsRow, word: string, last: LastGiven | undefined): { does: 'allow' | 'deny'; items: Item[]; given?: LastGiven } | undefined {
  const item = itemOf(word)

  if (item === undefined) return undefined

  const rights = rightsOfRow(row)

  if (!hasItem(rights, item)) {
    const next = allowed(rights, [item])

    return { does: 'allow', items: [item], given: { name: row.name, word, added: next.added, after: mark(next.rights) } }
  }

  const back = last !== undefined && last.name === row.name && last.word === word && last.after === mark(rights) && last.added.length > 0

  return { does: 'deny', items: back ? last.added : [item] }
}

/** The order the groups of a list stand in: what is the boss's own first, what comes with Claude Code last. */
const FROM: readonly GearRow['from'][] = ['yours', 'repository', 'plugin', 'connector', 'built-in']

/**
 * What can still be given to this member of one kind, each name once, by where it comes from and then by name: what it
 * has already, by the name or with something wider, is left out, and so is what lies in another member's repository.
 */
export function gearFor(gear: readonly GearRow[], kind: GearRow['kind'], row: RightsRow, has: (name: string) => boolean): GearRow[] {
  const seen = new Set<string>()

  return gear
    .filter(one => one.kind === kind && one.name !== EVERY && (one.from !== 'repository' || one.of === undefined || one.of === row.name) && !has(one.name))
    .sort((a, b) => FROM.indexOf(a.from) - FROM.indexOf(b.from) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .filter(one => !seen.has(one.name) && seen.add(one.name))
}

/** A skill, a server or a plugin: an item with a name of its own, not a permission of the catalog. */
export type NameItem = Extract<Item, { name: string }>

/** The names that are assigned to a member, as items: skills, servers, plugins. */
export function namesOf(row: RightsRow): NameItem[] {
  return [...row.skills.map(name => ({ kind: 'skill' as const, name })), ...row.servers.map(name => ({ kind: 'mcp' as const, name })), ...row.plugins.map(name => ({ kind: 'plugin' as const, name }))]
}

function nameItem(word: string): NameItem[] {
  const item = itemOf(word)

  return item === undefined || item.kind === 'may' ? [] : [item]
}

/** The names that were refused to a member and that it still does not have. */
function askedNames(row: RightsRow): NameItem[] {
  const rights = rightsOfRow(row)

  return row.refused.filter(one => !hasNeed(rights, one.need)).flatMap(one => nameItem(one.need))
}

/** The order the names of an entry stand in. */
const KINDS: readonly NameItem['kind'][] = ['skill', 'mcp', 'plugin']

function inOrder(items: readonly NameItem[]): NameItem[] {
  const byWord = new Map(items.map(item => [itemWord(item), item] as const))

  return [...byWord.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/** The names that keep their line from the moment an entry is opened, or a list in it: those that the member was refused by then. */
export function keptFirst(row: RightsRow | undefined): KeptName[] {
  return row === undefined ? [] : askedNames(row).map(item => ({ word: itemWord(item), at: 'refused' }))
}

/**
 * The names an open entry has a line for, in their place: those the member has, and those that keep their line. They
 * stand by kind and then by name, on or off, so a press moves none of them. A name that was given from the list has its
 * line there, not here as well.
 */
export function entryNames(row: RightsRow, kept: readonly KeptName[]): NameItem[] {
  const elsewhere = new Set(kept.filter(one => one.at === 'list' || one.at === 'late').map(one => one.word))

  return inOrder([...namesOf(row).filter(item => !elsewhere.has(itemWord(item))), ...kept.filter(one => one.at === 'had' || one.at === 'refused').flatMap(one => nameItem(one.word))])
}

/**
 * The names that were refused while the entry was open. They stand at its end, behind every other button: a line that
 * came in between would push the others on, under the finger of whoever is about to press one.
 */
export function lateNames(row: RightsRow, kept: readonly KeptName[]): NameItem[] {
  const here = new Set(kept.filter(one => one.at === 'had' || one.at === 'refused').map(one => one.word))

  return inOrder([...askedNames(row).filter(item => !here.has(itemWord(item))), ...kept.filter(one => one.at === 'late').flatMap(one => nameItem(one.word))])
}

/** The names that keep their line once `word` was pressed: that one does too, where it was pressed (`listed`: in the list). */
export function keptWith(kept: readonly KeptName[], row: RightsRow, word: string, listed: boolean): KeptName[] {
  const at = listed ? 'list' : lateNames(row, kept).some(item => itemWord(item) === word) ? 'late' : 'had'

  return kept.some(one => one.word === word && (one.at === at || (at === 'had' && one.at === 'refused'))) ? [...kept] : [...kept, { word, at }]
}

/**
 * What a member had when its open list was drawn first, as far as the names tell: what was given since is still in the
 * list, and what was taken away since has its line above it. So the list and its pages stay as they are.
 */
export function rightsForList(row: RightsRow, kept: readonly KeptName[]): Rights {
  const rights = rightsOfRow(row)

  for (const one of kept) {
    for (const item of nameItem(one.word)) {
      const list = listOf(item.kind)
      const others = rights[list].filter(name => name !== item.name)

      rights[list] = one.at === 'had' && item.name !== EVERY ? [...others, item.name] : others
    }
  }

  return rights
}

/** Which button has the keyboard after a press, by a key that only the next drawing has. `show`: it is brought into view as well, to the top of the pane or into its middle; the keyboard alone does that only in a pane that has it, so not after a click. */
export type Hand = { key: string; show?: 'start' | 'center' }

/**
 * What the presses need of the wiring. `view`: the team as it is at the press. `ui`: where the boss was when the pane was
 * drawn. `moved` stores where they are and then hands the keyboard to the button that `hand` names for it (none: it
 * stays). `memo` outlives one drawing; `ahead`: a member with what it will have once the office has done the presses that
 * it was handed and has not answered yet.
 */
export type RightsPort = {
  office: () => { press: (verb: 'allow' | 'deny', name: string, items: readonly Item[]) => Promise<string>; gear: () => Promise<GearRow[]> } | undefined
  view: () => View | null | undefined
  ui: PaneUi
  moved: (change: (was: PaneUi) => PaneUi, hand?: (now: PaneUi) => Hand | undefined) => void
  keep: (gear: GearRow[]) => void
  told: (line: Promise<string>) => void
  memo: { given?: LastGiven | undefined; ahead?: RightsRow | undefined }
}

export function rightsActs(port: RightsPort): Pick<PaneActions, 'pickRights' | 'showRights' | 'pressRight' | 'pickGear' | 'pageGear'> {
  const first = (name: string): KeptName[] => keptFirst(port.view()?.rights.find(one => one.name === name))

  return {
    // Another member, or none: a list that was open belonged to the one before.
    pickRights: name =>
      port.moved(
        was => ({ ...was, member: was.member === name ? '' : name, list: '', page: 0, kept: first(name) }),
        now => (now.member === name ? { key: titleKey('rights', name), show: 'center' } : { key: rowKey('rights', name, false) }),
      ),
    // The keyboard goes to the member's name: a second press closes the entry and switches nothing in it.
    showRights: name =>
      port.moved(
        was => ({ ...was, tab: 'permissions', typing: '', member: name, kept: first(name), ...(was.member === name ? {} : { list: '', page: 0 }) }),
        () => ({ key: titleKey('rights', name), show: 'center' }),
      ),
    pressRight: (name, word, listed = false) => {
      const office = port.office()
      const { memo } = port
      // The office takes a moment to write what was pressed. The second of two quick presses reads what the first one
      // asked for: read from the drawing, it would ask for the same thing again and take nothing back.
      const row = memo.ahead?.name === name ? memo.ahead : port.view()?.rights.find(one => one.name === name)
      const press = row === undefined ? undefined : pressOf(row, word, memo.given)

      if (office === undefined || row === undefined || press === undefined) return

      // Before the office is asked, so that no drawing in between moves a line.
      if (itemOf(word)?.kind !== 'may') port.moved(was => ({ ...was, kept: keptWith(was.kept, row, word, listed) }))

      const { may, ...names } = (press.does === 'allow' ? allowed : denied)(rightsOfRow(row), press.items).rights
      const ahead = { ...row, ...names, may: PERMISSION_IDS.filter(id => may[id]) }
      const answer = office.press(press.does, name, press.items)
      const settled = (): void => {
        if (memo.ahead === ahead) memo.ahead = undefined
      }

      memo.given = press.given
      memo.ahead = ahead
      void answer.then(settled, settled)
      port.told(answer)
    },
    pickGear: kind => {
      const { member } = port.ui

      // An open list may be a screen below the edge: its button goes to the top of the pane.
      port.moved(
        was => ({ ...was, list: was.list === kind ? '' : kind, page: 0, kept: first(member) }),
        now => ({ key: addKey(member, kind, now.list === kind), ...(now.list === kind ? { show: 'start' as const } : {}) }),
      )

      // Asked at every opening: the office reads again only what is older than a few minutes.
      if (port.ui.list !== kind) void port.office()?.gear().then(port.keep).catch(() => undefined)
    },
    // Counted from the page the boss is on by now: two quick presses turn two pages, also when both met one drawing.
    pageGear: (step, last) =>
      port.moved(
        was => ({ ...was, page: Math.min(last, Math.max(0, Math.min(was.page, last) + step)) }),
        now => ({ key: turnedKey(now.member, now.page, last, step > 0) }),
      ),
  }
}
