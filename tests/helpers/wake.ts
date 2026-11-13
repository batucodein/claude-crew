import { OFFICE } from '../../src/core/types'
import type { Envelope, Sys } from '../../src/core/types'
import type { Office } from '../../src/host/host'
import { appendOutbox } from '../../src/io/office'

/**
 * Wakes a member and nothing else: an urgent notice of the office's own for `seat`. It starts a run, opens no item and
 * expects nothing back, so a test that needs a run (a failed one, a lost conversation, a seat open elsewhere) gets
 * one without budgets, nudges or reports of the office's own in its way.
 *
 * `office`: the running office, which is asked to look at once, or the office's folder where a test cannot reach the
 * office itself (the wiring's tests): there its timer finds the notice at its next look.
 */
export async function wake(at: { sys: Sys; office: Pick<Office, 'kick' | 'view'> | string }, seat: string, text = 'Look at this now.'): Promise<Envelope> {
  const folder = typeof at.office === 'string' ? at.office : at.office.view().office
  const sent = await appendOutbox(at.sys, folder, OFFICE, 'o', { from: OFFICE, to: seat, kind: 'notice', urgent: true, text })

  if (typeof at.office !== 'string') at.office.kick()

  return sent
}
