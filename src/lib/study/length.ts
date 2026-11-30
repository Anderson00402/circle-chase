/**
 * How long a run is: a run ends itself once this many power-ups have been measured (the trial in
 * progress always finishes first, aftermath included), or earlier at game over (3 lives; a normal
 * end, not a broken run). Counted in power-ups rather than minutes because decisions come from
 * power-ups. Under study rules power dots do not grow back, so a maze holds 4 power-ups and the
 * next ones come only after it is cleared: a power-up comes about every 27 s (simulated players,
 * 2026-11-18). docs/STUDY.md "How long a run is" has the numbers.
 *
 * Pure, so the simulator (src/lib/sim/session.ts) plays its blocks to the same length.
 */

/** The default: 16 power-ups (four mazes cleared), about 7 minutes when the player keeps a life. */
export const RUN_LENGTH = 16;

/** The choices on the run console; 0 is "no limit" (the researcher ends the run). */
export const RUN_LENGTHS: readonly number[] = [8, 12, 16, 24, 0];

/** Seconds a power-up takes under study rules, on average, from one to the next (for the estimate shown). */
export const SECONDS_PER_POWER_UP = 27;

/** Plain words for a run length: "16 power-ups, about 7 min". */
export function runLengthWords(n: number): string {
	if (!n) return 'No limit';
	const min = Math.max(1, Math.round((n * SECONDS_PER_POWER_UP) / 60));
	return `${n} power-ups, about ${min} min`;
}
