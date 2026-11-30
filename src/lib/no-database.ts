/**
 * Stands in for `convex-svelte` in the website build (see vite.config.ts): there is no database, so
 * queries have no answer, writes go nowhere, and no connection is opened.
 */
const none = () => Promise.reject(new Error('The website has no database'));
const client = {
	query: none, mutation: none, action: none,
	connectionState: () => { throw new Error('The website has no database'); },
	subscribeToConnectionState: () => () => {}
};
export function setupConvex(): void {}
export const useConvexClient = () => client;
export const useQuery = () => ({ data: undefined, error: undefined, isLoading: false, isStale: false });
