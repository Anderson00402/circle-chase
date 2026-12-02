/** Top-level navigation, shared by the top bar. Change links here only. */
import { BASE, NO_DB, link } from '../web.ts';

/** The run console, where a case is picked: where "play something" and "back" links go. */
export const CONSOLE_HREF = link('/');

export interface NavItem {
	href: string;
	label: string;
	/** Route prefix that marks this item as the current page. */
	match: string;
	/** Other route prefixes that also mark it current (the play page belongs to Run). */
	also?: string[];
}

export const NAV: NavItem[] = [
	{ href: link('/'), label: 'Run', match: '/', also: ['/play'] },
	// The data views read the database, which the website does not have.
	...(NO_DB
		? []
		: [
				{ href: link('/dashboard'), label: 'Dashboard', match: '/dashboard' },
				{ href: link('/replays'), label: 'Replays', match: '/replays' }
			])
];

/** Developer tools: shown small and apart from the main links. */
export const DEV_NAV: NavItem[] = [
	// The simulator fills the database, which the website does not have.
	...(NO_DB ? [] : [{ href: link('/dev/simulate'), label: 'Simulate', match: '/dev/simulate' }]),
	{ href: link('/dev/strip'), label: 'Film strip', match: '/dev/strip' }
];

const under = (prefix: string, pathname: string) => pathname === prefix || pathname.startsWith(prefix + '/');

export function isCurrent(item: NavItem, address: string): boolean {
	const pathname = BASE && address.startsWith(BASE) ? address.slice(BASE.length) || '/' : address;
	if (item.also?.some((p) => under(p, pathname))) return true;
	return item.match === '/' ? pathname === '/' : under(item.match, pathname);
}
