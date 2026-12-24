// What the guard answers a member that lacks a permission of the catalog (PROTOCOL 19), for the tests that hold a line
// is refused whatever it needed: the many spellings of one `git push` are about how a line is read, and which permission
// it needs is held in tests/remote.test.ts and tests/guard-rights.test.ts.

import { CATALOG, givenWith, permissionOf, startRights } from '../../src/core/permissions'
import type { PermissionId, Rights } from '../../src/core/permissions'

/** The exact text for one permission. */
export function mayNot(id: PermissionId): string {
  return `You may not ${permissionOf(id).not} here. Do the rest, and say in your report what is left for the boss.`
}

export const NOT_GIVEN = '<a permission that was not given>'

/** The text for a variable that holds a login. */
export function notYours(name: string): string {
  return `${name} belongs to the boss's login on the server, where you may do nothing. Do the rest, and say in your report what is left for the boss.`
}

/** The text with the refusal for any permission of the catalog put into one word; every other text as it is. */
export function lackIn(deny: string | undefined): string | undefined {
  const login = /^[A-Z_]+(?= belongs to the boss's login)/.exec(deny ?? '')?.[0]

  if (login !== undefined && deny?.startsWith(notYours(login)) === true) return NOT_GIVEN + deny.slice(notYours(login).length)

  const lack = CATALOG.map(one => mayNot(one.id)).find(text => deny?.startsWith(text) === true)

  return lack === undefined || deny === undefined ? deny : NOT_GIVEN + deny.slice(lack.length)
}

/** A member with a repository that was given these, and what comes with each. */
export function withRights(...ids: PermissionId[]): Rights {
  const start = startRights('service')

  return { ...start, may: { ...start.may, ...Object.fromEntries(ids.flatMap(givenWith).map(id => [id, true])) } }
}

/** One that was given everything there is. */
export const EVERYTHING: Rights = { ...withRights(...CATALOG.map(one => one.id)), skills: ['*'], servers: ['*'], plugins: ['*'] }
