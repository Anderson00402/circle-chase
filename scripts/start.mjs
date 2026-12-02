// Starts everything Circle Chase needs, in one window: the local database (Convex), then the app
// (Vite), then opens the browser. Closing the window or pressing Ctrl+C stops both.
//
// The setup scripts in the repository root ("Setup (macOS).command", "Setup (Windows).bat",
// "Setup (Linux).sh") make sure Node and the packages are installed, then run this file. It works
// the same on all three systems, so the platform scripts stay small.
//
//   node scripts/start.mjs            start and open the browser
//   node scripts/start.mjs --no-open  start without opening the browser (for checks)

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const isWindows = process.platform === 'win32';
const openBrowser = !process.argv.includes('--no-open');
// Written while this launcher runs, so a second double-click opens the page instead of starting a
// second database on the same files.
const runFile = path.join(root, '.tmp', 'start.json');
const children = [];
let stopping = false;

function say(text = '') {
	process.stdout.write(text + '\n');
}

/** Prints why, stops everything and exits. Returns a promise that never settles, so callers can `return fail(...)`. */
function fail(text) {
	say();
	say(`Could not start Circle Chase: ${text}`);
	stopAll(1);
	return new Promise(() => {});
}

function isAlive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch (e) {
		return e.code === 'EPERM';
	}
}

async function answers(url) {
	try {
		const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
		return res.status < 500;
	} catch {
		return false;
	}
}

function open(url) {
	if (!openBrowser) return;
	const [cmd, args] = isWindows
		? ['cmd', ['/c', 'start', '""', url]]
		: process.platform === 'darwin'
			? ['open', [url]]
			: ['xdg-open', [url]];
	try {
		// windowsVerbatimArguments keeps `start ""` (the empty window title) as written.
		const child = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true, windowsVerbatimArguments: isWindows });
		child.on('error', () => say(`Open ${url} in your browser.`));
		child.unref();
	} catch {
		say(`Open ${url} in your browser.`);
	}
}

/** True when something already accepts connections on this port (IPv4 or IPv6 loopback). */
function portTaken(port) {
	const probe = (host) =>
		new Promise((resolve) => {
			const socket = net.connect({ port, host });
			socket.setTimeout(500);
			socket.once('connect', () => (socket.destroy(), resolve(true)));
			socket.once('timeout', () => (socket.destroy(), resolve(false)));
			socket.once('error', () => resolve(false));
		});
	return Promise.all([probe('127.0.0.1'), probe('::1')]).then((r) => r.some(Boolean));
}

async function freePort(first) {
	for (let port = first; port < first + 50; port++) {
		if (!(await portTaken(port))) return port;
	}
	return fail(`ports ${first} to ${first + 49} are all in use.`);
}

/**
 * Runs a Node script from node_modules as a child, printing its output with a label in front. Node
 * runs it directly (no shell, no npm), so the same call works on Windows, macOS and Linux.
 */
function startChild(label, script, args, env = {}) {
	const lines = [];
	const child = spawn(process.execPath, [path.join(root, script), ...args], {
		cwd: root,
		// Output goes through a pipe, so ask for colours explicitly; the window is a real terminal.
		env: { ...process.env, ...env, FORCE_COLOR: '1' },
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true
	});
	const onData = (chunk) => {
		for (const raw of chunk.toString().split(/\r?\n/)) {
			// Spinners redraw with carriage returns; keep the last state of each line.
			const line = raw.split('\r').pop().trimEnd();
			if (!line) continue;
			lines.push(line);
			if (lines.length > 40) lines.shift();
			say(`[${label}] ${line}`);
			child.emit('line', line);
		}
	};
	child.stdout.on('data', onData);
	child.stderr.on('data', onData);
	child.recentLines = lines;
	child.label = label;
	child.on('exit', (code, signal) => {
		// Ctrl+C and closing the window reach the children at the same moment as this launcher, so
		// give our own signal handler a moment before calling the exit unexpected.
		setTimeout(() => {
			if (!stopping) fail(`the ${label} stopped (${signal ?? `exit code ${code}`}). Its last lines are above.`);
		}, 500);
	});
	children.push(child);
	return child;
}

function waitForLine(child, text, timeoutMs, what) {
	return new Promise((resolve) => {
		const timer = setTimeout(() => fail(`${what} did not start within ${Math.round(timeoutMs / 60000)} minutes.`), timeoutMs);
		child.on('line', (line) => {
			if (line.includes(text)) {
				clearTimeout(timer);
				resolve();
			}
		});
	});
}

/**
 * True when the app answers on this port. Vite listens on whichever address "localhost" means on
 * this computer (IPv4 or IPv6), and Node's own lookup of "localhost" may pick the other one, so try
 * both loopback addresses directly as well.
 */
async function appAnswers(port) {
	for (const host of ['localhost', '127.0.0.1', '[::1]']) {
		if (await answers(`http://${host}:${port}/`)) return true;
	}
	return false;
}

async function waitForApp(port, timeoutMs) {
	const end = Date.now() + timeoutMs;
	while (Date.now() < end) {
		if (await appAnswers(port)) return;
		await new Promise((r) => setTimeout(r, 500));
	}
	return fail(`the app did not answer on port ${port} within ${Math.round(timeoutMs / 1000)} seconds.`);
}

function stopChild(child) {
	if (child.exitCode !== null || child.signalCode !== null) return;
	if (isWindows) {
		// Also stops what the child started (the Convex backend binary).
		spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
	} else {
		// Convex shuts its backend down cleanly on Ctrl+C (SIGINT).
		child.kill('SIGINT');
	}
}

function stopAll(code = 0) {
	if (stopping) return;
	stopping = true;
	say();
	say('Stopping Circle Chase...');
	try {
		const run = JSON.parse(readFileSync(runFile, 'utf8'));
		if (run.pid === process.pid) rmSync(runFile, { force: true });
	} catch {
		/* no run file */
	}
	for (const child of children) stopChild(child);
	const running = () => children.filter((c) => c.exitCode === null && c.signalCode === null);
	const started = Date.now();
	const timer = setInterval(() => {
		if (running().length === 0 || Date.now() - started > 10000) {
			for (const child of running()) child.kill('SIGKILL');
			clearInterval(timer);
			say('Stopped.');
			process.exit(code);
		}
	}, 200);
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
	try {
		process.on(signal, () => stopAll(0));
	} catch {
		/* signal not supported on this system */
	}
}

// A bug in this file must not leave the database and the app running with no window to stop them.
process.on('uncaughtException', (e) => fail(`unexpected error: ${e?.stack ?? e}`));
process.on('unhandledRejection', (e) => fail(`unexpected error: ${e?.stack ?? e}`));

// --- Already running? Then just show it. ---
try {
	const run = JSON.parse(readFileSync(runFile, 'utf8'));
	if (run.pid !== process.pid && isAlive(run.pid) && (await appAnswers(run.port))) {
		say(`Circle Chase is already running at ${run.url} (in another window).`);
		open(run.url);
		process.exit(0);
	}
} catch {
	/* not running */
}

for (const needed of ['node_modules/convex/bin/main.js', 'node_modules/vite/bin/vite.js']) {
	if (!existsSync(path.join(root, needed))) {
		say(`Missing ${needed}. Run the setup script for your system (or "npm install") first.`);
		process.exit(1);
	}
}

// --- 1. The database. ---
// The first start downloads the Convex backend (about 100 MB) and creates .convex/ and .env.local.
// No account or login: CONVEX_AGENT_MODE=anonymous keeps everything on this computer.
const convexEnv = { CONVEX_AGENT_MODE: 'anonymous', CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS: '240' };
// No database yet means this start creates it: the moment to load the demo data, once.
const newDatabase = !existsSync(path.join(root, '.convex', 'local', 'default', 'config.json'));
say('Starting the database (the first start downloads it, which can take a few minutes)...');
const convex = startChild('database', 'node_modules/convex/bin/main.js', ['dev'], convexEnv);
await waitForLine(convex, 'Convex functions ready!', 15 * 60 * 1000, 'The database');

// --- 1b. Demo data, into a brand-new database only. ---
// A small simulated set (6 bot participants, every case, about 1,000 power-ups) so a new install
// has something to look at on the Simulate page and in the downloads. It is stored as bot data, so
// it never mixes with real participants; README.md says how to clear it before a real study.
const demoData = path.join('data', 'simulated-demo.zip');
if (newDatabase && existsSync(path.join(root, demoData))) {
	say('Loading the simulated demo data into the new database...');
	// The import prints a line per table and per spinner tick: keep them, show them only on failure.
	const lines = [];
	const code = await new Promise((resolve) => {
		const child = spawn(
			process.execPath,
			[path.join(root, 'node_modules/convex/bin/main.js'), 'import', '--replace-all', '--yes', demoData],
			{ cwd: root, env: { ...process.env, ...convexEnv }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
		);
		const onData = (chunk) => {
			for (const raw of chunk.toString().split(/\r?\n/)) {
				const line = raw.split('\r').pop().trimEnd();
				if (line) lines.push(line);
			}
		};
		child.stdout.on('data', onData);
		child.stderr.on('data', onData);
		child.on('error', (e) => (lines.push(e.message), resolve(1)));
		child.on('exit', (c) => resolve(c ?? 1));
	});
	if (code === 0) {
		say(`[demo data] ${lines.findLast((l) => l.includes('Added')) ?? 'Loaded.'}`);
	} else {
		// The app works without it, so a failed load is only a warning.
		for (const line of lines.slice(-15)) say(`[demo data] ${line}`);
		say('The demo data did not load (the reason is above). The app works without it; to try again later run: npm run data:import');
	}
}

// --- 2. The app. It reads the database address from .env.local, so it starts second. ---
const port = await freePort(5173);
const url = `http://localhost:${port}/`;
say(`Starting the app on port ${port}...`);
startChild('app', 'node_modules/vite/bin/vite.js', ['dev', '--port', String(port)]);
await waitForApp(port, 120 * 1000);

mkdirSync(path.dirname(runFile), { recursive: true });
writeFileSync(runFile, JSON.stringify({ pid: process.pid, port, url }, null, '\t'));

say();
say('============================================================');
say(`  Circle Chase is running: ${url}`);
say('  Leave this window open while you use it.');
say('  To stop: close this window or press Ctrl+C.');
say('============================================================');
say();
open(url);
