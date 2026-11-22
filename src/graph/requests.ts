import * as ts from 'typescript';
import { AliasConfig } from './aliases';
import { FoundModule, makeFollower } from './modules';
import { RouteHandler } from './routes';
import { Collector, lineOf } from './syntax';
import { LineRange } from './types';
import { hasScheme } from './urls';

// the client side of web requests: the calls a file makes to a URL, like fetch(Config.API_URL + '/users/' + id) or
// api.post('/users', data), with each URL rebuilt as far as the code says, so it can be matched to the route that
// handles it. Strings and names other files define, like a config object of paths, are looked up across files

// the request methods a client like axios has a function for
const REQUEST_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

// a piece of a URL as it's written
export type UrlPart =
    | { kind: 'text'; text: string } // written out, like '/users/'
    | { kind: 'ref'; path: string[] } // a name or a property path, to look up later, like Config.routes.users
    | { kind: 'unknown' }; // anything else, like a variable holding an id

// a request a file makes
export interface FoundRequest {
    method: string | undefined; // get, post and so on, when the code says
    url: UrlPart[];
    isFetch: boolean; // fetch is always a request; client.get(...) could also be something else, like a Map
    lines: LineRange;
}

// the requests a file makes, and the strings it defines that a URL could be built from
export interface FoundRequests {
    requests: FoundRequest[];
    constants: Record<string, UrlPart[]>; // by name or property path, like BASE or config.routes.users
}

// a request with its URL rebuilt as far as it's known
export interface ResolvedRequest {
    file: string;
    method: string | undefined;
    url: string; // like */api/v1/event/*, with * for every piece that couldn't be worked out
    lines: LineRange;
}

/**
 * Makes a collector for the requests a file makes and the strings it defines, to find them while its syntax tree is
 * walked:
 * - fetch(url, options), with the method from options.method, or get when there are no options
 * - client.get(url), client.post(url, data) and the like, as axios and clients like it are called; a call with a
 *   function written among its arguments is a server route instead, so it's skipped
 * - strings and objects of strings set to a name, like const BASE = '/api' or const config = { routes: { ... } }, and
 *   ones exported as the whole module
 * @param file The file's syntax tree.
 * @returns The collector.
 */
export function requestCollector(file: ts.SourceFile): Collector<FoundRequests> {
    const found: FoundRequests = { requests: [], constants: {} };

    function enter(node: ts.Node): void {
        if (ts.isCallExpression(node)) {
            visitCall(node);
        }

        // const BASE = '/api', const config = { routes: { users: '/users' } }
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
            addConstants(node.name.text, node.initializer);
        }

        // export default { ... }
        if (ts.isExportAssignment(node)) {
            addConstants('default', node.expression);
        }

        // module.exports = { ... }
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
            && ts.isPropertyAccessExpression(node.left) && ts.isIdentifier(node.left.expression)
            && node.left.expression.text === 'module' && node.left.name.text === 'exports') {
            addConstants('default', node.right);
        }
    }

    function visitCall(call: ts.CallExpression): void {
        const first = call.arguments[0];
        if (first === undefined) {
            return;
        }

        // fetch(url) and window.fetch(url)
        const callee = call.expression;
        const isFetch = (ts.isIdentifier(callee) && callee.text === 'fetch')
            || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'fetch');
        if (isFetch) {
            found.requests.push({ method: fetchMethod(call.arguments[1]), url: urlParts(first), isFetch: true, lines: lineOf(file, call) });
            return;
        }

        // api.get(url), axios.post(url, data); a function among the arguments makes it a server route
        if (ts.isPropertyAccessExpression(callee) && REQUEST_METHODS.includes(callee.name.text)
            && !call.arguments.some(ts.isFunctionLike)) {
            found.requests.push({ method: callee.name.text, url: urlParts(first), isFetch: false, lines: lineOf(file, callee.name) });
        }
    }

    // records a string under its name, or every string in an object under its property path
    function addConstants(name: string, expression: ts.Expression): void {
        const value = unwrap(expression);
        if (ts.isObjectLiteralExpression(value)) {
            for (const property of value.properties) {
                if (ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) {
                    addConstants(name + '.' + property.name.text, property.initializer);
                }
            }
            return;
        }
        const parts = urlParts(value);
        if (!parts.some(isUnknown)) {
            found.constants[name] = parts;
        }
    }

    return {
        enter: enter,
        leave: function leave(): void {
            // names are kept per file, so nothing changes on the way out
        },
        finish: function finish(): FoundRequests {
            return found;
        },
    };
}

/**
 * Splits a URL as written into pieces: text, names to look up later, and anything unknown.
 * @param expression The URL, like Config.API_URL + '/users/' + id, or a template.
 * @returns Its pieces, in order.
 */
function urlParts(expression: ts.Expression): UrlPart[] {
    const value = unwrap(expression);
    if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) {
        return [{ kind: 'text', text: value.text }];
    }
    if (ts.isTemplateExpression(value)) {
        const parts: UrlPart[] = [{ kind: 'text', text: value.head.text }];
        for (const span of value.templateSpans) {
            parts.push(...urlParts(span.expression));
            parts.push({ kind: 'text', text: span.literal.text });
        }
        return parts;
    }
    if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        return urlParts(value.left).concat(urlParts(value.right));
    }
    const path = propertyPath(value);
    if (path !== undefined) {
        return [{ kind: 'ref', path: path }];
    }
    return [{ kind: 'unknown' }];
}

/**
 * Reads a name or a chain of properties on a name, like Config.routes.users.
 * @param expression What's written.
 * @returns The names in order, like ['Config', 'routes', 'users'], or undefined for anything else.
 */
function propertyPath(expression: ts.Expression): string[] | undefined {
    if (ts.isIdentifier(expression)) {
        return [expression.text];
    }
    if (ts.isPropertyAccessExpression(expression)) {
        const before = propertyPath(expression.expression);
        return before === undefined ? undefined : before.concat(expression.name.text);
    }
    return undefined;
}

/**
 * Looks past what doesn't change a value: parentheses, and TypeScript's as and satisfies.
 * @param expression The expression.
 * @returns The expression inside.
 */
function unwrap(expression: ts.Expression): ts.Expression {
    let current = expression;
    while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current)) {
        current = current.expression;
    }
    return current;
}

/**
 * Reads the method a fetch call uses, from its options.
 * @param options The second argument, if any.
 * @returns The method in lower case; get without options, as fetch does; undefined if it isn't written out.
 */
function fetchMethod(options: ts.Expression | undefined): string | undefined {
    if (options === undefined) {
        return 'get';
    }
    const value = unwrap(options);
    if (!ts.isObjectLiteralExpression(value)) {
        return undefined;
    }
    for (const property of value.properties) {
        if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === 'method') {
            const method = unwrap(property.initializer);
            return ts.isStringLiteral(method) ? method.text.toLowerCase() : undefined;
        }
    }
    return 'get';
}

/**
 * Checks whether a piece of a URL is unknown.
 * @param part The piece.
 * @returns True if it couldn't be read.
 */
function isUnknown(part: UrlPart): boolean {
    return part.kind === 'unknown';
}

/**
 * Rebuilds the URL of every request in the repo, looking up the names and property paths in it: in the same file
 * first, then by following the name to the file it's imported from, and last, as a property path any one file
 * defines. What only looks like a request is left out: a URL that doesn't look like one (see looksLikeUrl), and a
 * route on a server, like router.get('/users', listUsers), which is written the same way as a client's request.
 * @param requestsByFile Every code file's requests and strings, from scanFile.
 * @param modulesByFile Every code file's names and exports, from scanFile, for following names across files.
 * @param files Every file in the repo, for working out which file an import means.
 * @param aliases The import aliases from the repo's tsconfig and jsconfig files.
 * @param routes Every route handler in the repo, from buildRouteHandlers, so they aren't taken for requests.
 * @returns Every request, with its URL as far as it's known.
 */
export function buildRequests(requestsByFile: Map<string, FoundRequests>, modulesByFile: Map<string, FoundModule>, files: Set<string>,
    aliases: AliasConfig[] = [], routes: RouteHandler[] = []): ResolvedRequest[] {
    const follower = makeFollower(modulesByFile, files, aliases);

    // the pieces of a URL as text, with * for each piece that can't be worked out, never more than a few lookups deep
    function resolve(file: string, parts: UrlPart[], depth: number): string {
        let url = '';
        for (const part of parts) {
            if (part.kind === 'text') {
                url += part.text;
            } else if (part.kind === 'ref' && depth < 10) {
                const value = lookUp(file, part.path);
                url += value === undefined ? '*' : resolve(value.file, value.parts, depth + 1);
            } else {
                url += '*';
            }
        }
        return url;
    }

    // the string a name or property path stands for, and the file that defines it
    function lookUp(file: string, path: string[]): { file: string; parts: UrlPart[] } | undefined {
        const local = requestsByFile.get(file)?.constants[path.join('.')];
        if (local !== undefined) {
            return { file: file, parts: local };
        }

        // the name it starts with, followed to where it's defined; a whole module's first property is an export
        let followed = follower.follow(file, { kind: 'name', name: path[0] });
        let rest = path.slice(1);
        if (followed.kind === 'module' && rest.length > 0) {
            followed = follower.followExport(followed.file, rest[0]);
            rest = rest.slice(1);
        }
        if (followed.kind === 'local') {
            const defined = requestsByFile.get(followed.file)?.constants[[followed.name].concat(rest).join('.')];
            if (defined !== undefined) {
                return { file: followed.file, parts: defined };
            }
        }

        // a property path at least two deep that only one file defines, like routes.users wherever it is
        return uniqueByTail(path.slice(1));
    }

    function uniqueByTail(tail: string[]): { file: string; parts: UrlPart[] } | undefined {
        if (tail.length < 2) {
            return undefined;
        }
        const ending = '.' + tail.join('.');
        let match: { file: string; parts: UrlPart[] } | undefined = undefined;
        for (const [file, found] of requestsByFile) {
            for (const [name, parts] of Object.entries(found.constants)) {
                if (name.endsWith(ending)) {
                    if (match !== undefined) {
                        return undefined;
                    }
                    match = { file: file, parts: parts };
                }
            }
        }
        return match;
    }

    // where each route is, as file and line; a request in the same spot is that route
    const routeSpots = new Set<string>();
    for (const route of routes) {
        routeSpots.add(route.file + '\n' + route.lines.start);
    }

    const resolved: ResolvedRequest[] = [];
    for (const file of Array.from(requestsByFile.keys()).toSorted()) {
        for (const request of requestsByFile.get(file)!.requests) {
            const url = resolve(file, request.url, 0);
            if (looksLikeUrl(url, request.isFetch) && !routeSpots.has(file + '\n' + request.lines.start)) {
                resolved.push({ file: file, method: request.method, url: url, lines: request.lines });
            }
        }
    }
    return resolved;
}

/**
 * Checks whether a rebuilt URL looks like a request's URL. It needs a slash in what's known of it. Beyond fetch, which
 * is always a request, it also has to start like a URL: with a slash, like /api/users, with a scheme, like
 * https://example.com/users, or with a piece that couldn't be worked out, like a base URL from a setting. That keeps
 * out lookups with slashes in their keys, like files.get('src/app.ts').
 * @param url The URL, with * for unknown pieces.
 * @param isFetch Whether it's passed to fetch.
 * @returns True if it looks like a URL.
 */
function looksLikeUrl(url: string, isFetch: boolean): boolean {
    if (!url.replace(/\*/g, '').includes('/')) {
        return false;
    }
    return isFetch || url.startsWith('/') || url.startsWith('*') || hasScheme(url);
}
