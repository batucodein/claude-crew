/**
 * The time limit of a test that lets many looks of the office pass: from half a second to three on a free machine, and
 * past the kit's 5 s where other programs share it. The suite also runs on the owner's own computer, before a change to
 * Crew goes live, and a test that is only late there would refuse a good change.
 */
export const SLOW = { timeoutMs: 60_000 }
