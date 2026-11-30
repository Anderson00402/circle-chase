// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};

interface ImportMetaEnv {
	readonly PUBLIC_CONVEX_URL: string;
	/** '1' in the website build (src/lib/web.ts). */
	readonly PUBLIC_NO_DATABASE?: string;
	readonly PUBLIC_BASE_PATH?: string;
}
interface ImportMeta {
	readonly env: ImportMetaEnv;
}
