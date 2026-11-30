/**
 * Plays one simulated block as fast as the CPU allows and measures it with the real tracker and
 * clip recorder, exactly as `Game.svelte` + `client.svelte.ts` do in the browser:
 * - the engine steps at the game's fixed 1/120 s, the bot looks before every step;
 * - a scene is taken every second step (a 60 Hz display), fed to the recorder and the tracker;
 * - each finished trial becomes `trials.save` arguments through the shared `trialWrite`;
 * - at the end of the block `tracker.finish()` closes a running power-up as `quit`, like `endBlock`.
 * Pure: no DOM, no Convex. Deterministic for a seed.
 */
import { createBot, type BotOptions } from '../game/engine/bot';
import { createGame, STUDY_CONFIG } from '../game/engine/game';
import type { GameConfig } from '../game/types';
import { createRecorder } from '../telemetry/recorder';
import { createRunRecorder, type RunChunk } from '../telemetry/runrec';
import { createTracker } from '../telemetry/tracker';
import type { TrialMeasures } from '../telemetry/types';
import { createWriteQueue, trialWrite } from '../telemetry/write';
import type { TrialAwareness } from './model';

const STEP = 1 / 120;
/** Engine steps per measured scene: 2 steps of 1/120 s = one 60 Hz display frame. */
const STEPS_PER_FRAME = 2;

export interface BlockPlan {
	cue: string;
	seed: number;
	/** Seconds of play in the block (the most it lasts when `powerUps` is set). */
	seconds: number;
	/**
	 * End the block once this many power-ups have been measured (their trials closed, aftermath
	 * included), the way the run console's run length ends a human run. Unset: play `seconds`.
	 */
	powerUps?: number;
	skill: number;
	/** Awareness for the k-th power-up of this block (0-based). */
	awareness: (k: number) => TrialAwareness;
	/** Engine settings on top of the study rules (diagnosis and tests; stored data uses the study rules). */
	config?: Partial<GameConfig>;
	/** Bot settings on top of skill and awareness (diagnosis: another way of chasing). */
	bot?: Partial<BotOptions>;
	/**
	 * Also keep the whole block as a full-run recording (runrec.ts), like a browser run. Off by
	 * default: about 15 KB per simulated minute, a lot for thousands of blocks.
	 */
	recordRun?: boolean;
}

export interface BlockKeys {
	sessionKey: string;
	blockKey: string;
	/** Makes a fresh unique key for a trial. */
	trialKey: () => string;
	/** Trial index to start counting from (0 for a new block). */
	firstTrialIndex?: number;
}

export type TrialArgs = ReturnType<typeof trialWrite>;

export interface SimTrial {
	args: TrialArgs;
	measures: TrialMeasures;
	/** What the bot was given for this power-up (null only if the tracker saw a power the loop did not). */
	awareness: TrialAwareness | null;
	/** The belief error the bot drew for this power-up, seconds (positive: thought it had more time). */
	error: number | null;
}

export interface BlockResult {
	trials: SimTrial[];
	deaths: number;
	score: number;
	/** Game seconds simulated. */
	seconds: number;
	/** The full-run recording's chunks, when `recordRun` was set. */
	chunks?: RunChunk[];
}

export function simulateBlock(plan: BlockPlan, keys: BlockKeys): BlockResult {
	const game = createGame({ ...STUDY_CONFIG, ...plan.config, seed: plan.seed });
	// Awareness is set at each power-up below; before the first one it does not matter.
	const bot = createBot(game, { ...plan.bot, seed: plan.seed, skill: plan.skill });
	const tracker = createTracker();
	const recorder = createRecorder();
	const chunks: RunChunk[] = [];
	// Wall-clock times of a simulated run: as if played in real time from now.
	const wall0 = Date.now();
	let gameT = 0;
	const runRec = plan.recordRun ? createRunRecorder({ blockKey: keys.blockKey, onChunk: (c) => chunks.push(c), now: () => wall0 + Math.round(gameT * 1000) }) : null;
	// Like the browser: a trial that ended in a death is stored once its clip holds the dying phase.
	const queue = createWriteQueue();
	const out: SimTrial[] = [];
	// The awareness each power-up was played with, by power serial.
	const bySerial = new Map<number, TrialAwareness>();
	const errors = new Map<number, number>();
	let trialIndex = keys.firstTrialIndex ?? 0;
	let serial = 0, k = 0;

	const store = (m: TrialMeasures) => {
		const args = trialWrite(m, recorder, {
			key: keys.trialKey(), sessionKey: keys.sessionKey, blockKey: keys.blockKey, trialIndex: trialIndex++,
			cue: plan.cue, sound: true, reducedMotion: false, inputType: 'none', difficulty: game.config.difficulty
		});
		out.push({ args, measures: m, awareness: bySerial.get(m.serial) ?? null, error: errors.get(m.serial) ?? null });
		runRec?.mark({ k: 'trial', key: args.key, s: m.startedAt, e: m.endedAt });
	};

	const steps = Math.round(plan.seconds / STEP);
	let played = 0;
	for (let i = 1; i <= steps; i++) {
		if (plan.powerUps && out.length >= plan.powerUps) { played = i - 1; break; }
		played = i;
		// A new power-up: set this trial's awareness before the bot draws its error for it.
		const s = game.peek().power.serial;
		if (s !== serial) {
			serial = s;
			const a = plan.awareness(k++);
			bySerial.set(s, a);
			bot.options.awarenessNoise = a.noise;
			bot.options.caution = a.caution;
			bot.options.reaction = a.reaction;
		}
		bot.step();
		if (s > 0 && !errors.has(s)) errors.set(s, bot.error);
		game.update(STEP);
		if (i % STEPS_PER_FRAME === 0) {
			const scene = game.scene();
			gameT = scene.frame.t;
			runRec?.push(scene);
			recorder.push(scene);
			for (const t of tracker.onScene(scene)) queue.add(t);
			for (const t of queue.ready(scene.frame.t)) store(t);
		}
	}
	// A block that reached its run length ends there. A power dot eaten in the last trial's aftermath
	// opens a new trial on that very frame (power dots no longer stay away for the aftermath); it was
	// not played, so it is not stored as a zero-length 'quit'.
	const full = !!plan.powerUps && out.length >= plan.powerUps;
	for (const t of tracker.finish()) if (!full) queue.add(t);
	for (const t of queue.drain()) if (!full || out.length < plan.powerUps!) store(t);
	runRec?.flush();
	return { trials: out, deaths: game.deaths, score: game.peek().score, seconds: played * STEP, ...(runRec ? { chunks } : {}) };
}
