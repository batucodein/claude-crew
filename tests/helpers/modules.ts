// A crew with two submanagers, for the tests of what a submanager is, may touch and is asked about (PROTOCOL 21). In
// `billing` stand a member that works in a copy (`payments`) and one that works in the boss's own folder (`invoices`, from an
// office made before copies); in `sales` stands `orders`. `catalog` stands under the manager, and `crew-dev` under nobody.

import { put } from '../../src/core/circles'
import { addDev, addMember, addSub, newCrew } from '../../src/core/config'
import { newLedger } from '../../src/core/ledger'
import type { CrewFile, Ledger, OpenItem } from '../../src/core/types'

export const OFFICE = '/Users/b/crew/shop'
export const WIN_OFFICE = 'C:\\Users\\b\\crew\\shop'

export function done<T extends object>(got: T | { error: string }): T {
  if ('error' in got) throw new Error(got.error)

  return got
}

/** The crew with one more submanager, its module empty. */
export function withSub(crew: CrewFile, name: string, office = OFFICE): CrewFile {
  return done(addSub(crew, { name, office, sessionId: `s-${name}`, now: 5000 })).crew
}

export function placed(crew: CrewFile, names: string[], to: string): CrewFile {
  return { ...crew, modules: put(crew, names, to) }
}

export function modular(office = OFFICE, code = '/Users/b/code'): CrewFile {
  const at = (name: string): string => (code.includes('\\') ? `${code}\\${name}` : `${code}/${name}`)
  const hire = (crew: CrewFile, name: string, copy: boolean): CrewFile =>
    done(addMember(crew, { name, kind: 'service', root: at(name), office, protect: [], sessionId: `s-${name}`, now: 2000, ...(copy ? { source: at(name), owns: '', base: 'main' } : {}) })).crew
  const hired = [['orders', true], ['payments', true], ['invoices', false], ['catalog', true]].reduce((crew, [name, copy]) => hire(crew, String(name), copy === true), newCrew('shop', 's-manager', 1000))
  const led = withSub(withSub(done(addDev(hired, { office, sessionId: 's-dev', now: 1500 })).crew, 'billing', office), 'sales', office)

  return placed(placed(led, ['payments', 'invoices'], 'billing'), ['orders'], 'sales')
}

export function order(from: string, to: string, work: string, over: Partial<OpenItem> = {}): OpenItem {
  return { id: `${from.slice(0, 2)}${work.replace(/\D/g, '')}${to.length}`, kind: 'order', from, to, work, scope: work, ts: 1, first: 'Do it.', reminded: false, ...over }
}

export function books(...open: OpenItem[]): Ledger {
  return { ...newLedger(), open }
}
