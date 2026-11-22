import { ResolvedRequest } from './requests';
import { RouteHandler } from './routes';
import { Edge } from './types';
import { splitHost, withoutQuery } from './urls';

// matching web requests to the routes that handle them: a request for */api/v1/event/* in the client reaches
// GET /app/api/v1/event/:uuid on the server, so an edge goes from the file making the request to the file handling it

// one piece of a path, between slashes
interface Segment {
    text: string; // the text it must equal, or start with when isPrefix is set; empty for a wildcard
    isWildcard: boolean; // a parameter like :id, [id] or {id}, or a piece of a URL that couldn't be worked out
    isPrefix: boolean; // text followed by something unknown, like future* from '/future' + query
}

// a path split for matching
interface SplitPath {
    segments: Segment[];
    openStart: boolean; // the front is unknown, so it can stand for any number of segments
}

// how few segments of real text a match needs, so a path like /:uuid can't match everything
const MIN_TEXT_SEGMENTS = 2;

/**
 * Matches every request to the routes that handle it, as edges from the file making the request to the file handling
 * it. A request that more than one route could handle goes to the ones that match most of its text, like
 * /event/future rather than /event/:uuid.
 * @param requests Every request in the repo, from buildRequests.
 * @param handlers Every route in the repo, from buildRouteHandlers.
 * @returns The edges, one per requesting file, handling file and route, carrying the lines of the first such request;
 *   and the requests no route handles.
 */
export function buildRequestEdges(requests: ResolvedRequest[], handlers: RouteHandler[]): { edges: Edge[]; unhandled: ResolvedRequest[] } {
    const splitHandlers = handlers.map(function split(handler: RouteHandler): { handler: RouteHandler; path: SplitPath } {
        return { handler: handler, path: splitRoute(handler.path) };
    });

    const edges: Edge[] = [];
    const unhandled: ResolvedRequest[] = [];
    const seen = new Set<string>();
    for (const request of requests) {
        const requestPath = splitUrl(request.url);

        // the routes that match, keeping only those matching the most text
        let best = 0;
        let matches: RouteHandler[] = [];
        for (const { handler, path } of splitHandlers) {
            if (!methodsAgree(request.method, handler.method)) {
                continue;
            }
            const score = matchScore(requestPath, path);
            if (score > best) {
                best = score;
                matches = [handler];
            } else if (score === best && score > 0) {
                matches.push(handler);
            }
        }

        if (matches.length === 0) {
            unhandled.push(request);
            continue;
        }
        for (const handler of matches) {
            const name = handler.method.toUpperCase() + ' ' + handler.path;
            const key = request.file + '\n' + handler.file + '\n' + name;
            if (request.file !== handler.file && !seen.has(key)) {
                seen.add(key);
                edges.push({ from: request.file, to: handler.file, kind: 'request', lines: request.lines, name: name });
            }
        }
    }
    return { edges: edges, unhandled: unhandled };
}

/**
 * Checks whether a request's method can reach a route's. Like most servers, a route for get also answers head, and
 * options is answered for any route, as browsers send it before some requests.
 * @param requestMethod The request's method, if the code says.
 * @param routeMethod The route's method; all for every method.
 * @returns True unless both are known and can't meet.
 */
function methodsAgree(requestMethod: string | undefined, routeMethod: string): boolean {
    if (requestMethod === undefined || routeMethod === 'all' || requestMethod === routeMethod || requestMethod === 'options') {
        return true;
    }
    return requestMethod === 'head' && routeMethod === 'get';
}

// what each lined-up pair of segments adds to a match's score, so the most likely route wins: the same text, then text
// followed by something unknown, like future* for future, then something unknown for a parameter like :id; an unknown
// piece against text, like an id against /past, adds nothing
const SAME_TEXT = 3;
const SAME_PREFIX = 2;
const UNKNOWN_FOR_PARAMETER = 1;

/**
 * Scores how well a request's path matches a route's: lined up from the end, every segment has to match, and an
 * unknown front on either one can stand for any segments the other has before that.
 * @param request The request's path.
 * @param route The route's path.
 * @returns Higher for a likelier match; 0 if they don't match, or match too little text to count.
 */
function matchScore(request: SplitPath, route: SplitPath): number {
    const r = request.segments;
    const h = route.segments;

    // without an unknown front, the shorter one can't leave anything of the longer one unmatched
    if ((r.length > h.length && !route.openStart) || (h.length > r.length && !request.openStart)) {
        return 0;
    }

    let score = 0;
    let textSegments = 0;
    for (let i = 1; i <= Math.min(r.length, h.length); i++) {
        const a = r[r.length - i];
        const b = h[h.length - i];
        if (a.isWildcard && b.isWildcard) {
            score += UNKNOWN_FOR_PARAMETER;
            continue;
        }
        if (a.isWildcard || b.isWildcard) {
            continue;
        }
        if (!segmentsMatch(a, b)) {
            return 0;
        }
        textSegments++;
        score += a.isPrefix || b.isPrefix ? SAME_PREFIX : SAME_TEXT;
    }
    return textSegments >= MIN_TEXT_SEGMENTS ? score : 0;
}

/**
 * Checks whether two segments of text match.
 * @param a One segment.
 * @param b The other.
 * @returns True if they're the same, or one starts with the other's text where it's followed by something unknown.
 */
function segmentsMatch(a: Segment, b: Segment): boolean {
    if (a.isPrefix) {
        return b.text.startsWith(a.text);
    }
    if (b.isPrefix) {
        return a.text.startsWith(b.text);
    }
    return a.text === b.text;
}

/**
 * Splits a route's path into segments, with its parameters as wildcards.
 * @param path Like /app/api/v1/event/:uuid; a route whose top mount couldn't be followed has an unknown front, but
 *   that can't be told from the path, so every route's front counts as open.
 * @returns Its segments.
 */
function splitRoute(path: string): SplitPath {
    return { segments: splitSegments(path), openStart: true };
}

/**
 * Splits a request's URL into segments: without its scheme and host, query and fragment, and with every piece that
 * couldn't be worked out as a wildcard.
 * @param url Like https://example.com/users?page=2, with * for each piece that couldn't be worked out.
 * @returns Its segments, and whether its front is unknown.
 */
function splitUrl(url: string): SplitPath {
    let path = withoutQuery(splitHost(url)?.path ?? url);
    const openStart = path.startsWith('*');
    if (openStart) {
        path = path.replace(/^\*+/, '');
    }
    return { segments: splitSegments(path), openStart: openStart };
}

/**
 * Splits a path into segments, leaving out empty ones.
 * @param path The path.
 * @returns Its segments; :id, [id], {id} and * are wildcards, and text ending in * is a prefix.
 */
function splitSegments(path: string): Segment[] {
    const segments: Segment[] = [];
    for (const piece of path.split('/')) {
        if (piece === '') {
            continue;
        }
        const isParameter = piece.startsWith(':') || /^\[.*\]$/.test(piece) || /^\{.*\}$/.test(piece) || /^\*+$/.test(piece);
        if (isParameter) {
            segments.push({ text: '', isWildcard: true, isPrefix: false });
        } else if (piece.includes('*')) {
            segments.push({ text: piece.slice(0, piece.indexOf('*')), isWildcard: false, isPrefix: true });
        } else {
            segments.push({ text: piece, isWildcard: false, isPrefix: false });
        }
    }
    return segments;
}
