// small helpers for URLs as the code writes them, like https://api.example.com/users?page=2 or */api/users, with *
// for pieces that couldn't be worked out

// a scheme at the start of a URL, like https://
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Checks whether a URL starts with a scheme, like https://.
 * @param url The URL.
 * @returns True if it does.
 */
export function hasScheme(url: string): boolean {
    return SCHEME.test(url);
}

/**
 * Leaves off a URL's query and fragment, which don't change which route it reaches.
 * @param url Like /users?page=2#top.
 * @returns Like /users.
 */
export function withoutQuery(url: string): string {
    return url.replace(/[?#].*$/, '');
}

/**
 * Splits a URL into its host and path, when it names a host.
 * @param url Like https://api.example.com/users.
 * @returns Like { host: 'api.example.com', path: '/users' }, or undefined for a URL without a scheme and host.
 */
export function splitHost(url: string): { host: string; path: string } | undefined {
    const match = /^[a-z][a-z0-9+.-]*:\/\/([^/]*)(.*)$/i.exec(url);
    return match === null ? undefined : { host: match[1], path: match[2] };
}
