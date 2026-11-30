/**
 * The website build (`npm run build:web`): the same app on GitHub Pages, under /circle-chase, with
 * no database. Nothing played there is stored or sent. Everywhere else both values are off.
 */
export const NO_DB: boolean = import.meta.env?.PUBLIC_NO_DATABASE === '1';

/** Where the app is served from: '' on the study machine, '/circle-chase' on the website. */
export const BASE: string = import.meta.env?.PUBLIC_BASE_PATH ?? '';

/** An in-app address ("/play/timer-bar") where this build is served. */
export const link = (path: string): string => BASE + path;
