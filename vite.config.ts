import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
// @ts-ignore: the project has no Node type definitions; this runs in Node when Vite loads the config.
import { fileURLToPath } from 'node:url';
// @ts-ignore: as above.
import { execSync } from 'node:child_process';
import pkg from './package.json';

/**
 * The build identifier stored with every session and trial (`appVersion`): package version plus the
 * git commit, e.g. "0.0.1+e8606d3" for a build, "0.0.1+e8606d3.dev" from the dev server (whose code
 * may be ahead of the commit).
 */
function appBuild(command: string): string {
	const version = pkg.version;
	let commit = 'nogit';
	try { commit = (execSync as (cmd: string, o: object) => { toString(): string })('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* not a checkout */ }
	return `${version}+${commit}${command === 'serve' ? '.dev' : ''}`;
}

// @ts-ignore: as above.
const env = process.env as Record<string, string | undefined>;
/** The website build (npm run build:web): no database, served from a folder of the site. */
const web = env.PUBLIC_NO_DATABASE === '1';

export default defineConfig(({ command }) => ({
	define: { __APP_BUILD__: JSON.stringify(appBuild(command)) },
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// The app is a single-page app: the game, Convex client and charts all run in the browser.
			adapter: adapter({ fallback: 'index.html' }),
			paths: { base: (env.PUBLIC_BASE_PATH ?? '') as '' | `/${string}`, relative: false }
		})
	],
	resolve: web ? { alias: { 'convex-svelte': fileURLToPath(new URL('./src/lib/no-database.ts', import.meta.url)) } } : {},
	// PUBLIC_CONVEX_URL is written to .env.local by `convex dev`.
	envPrefix: ['VITE_', 'PUBLIC_'],
	server: { port: 5173, strictPort: true },
	test: { include: ['src/**/*.test.ts', 'convex/**/*.test.ts'] }
}));
