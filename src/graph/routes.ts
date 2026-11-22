import * as ts from 'typescript';
import { AliasConfig } from './aliases';
import { Expr, exprOf, FoundModule, makeFollower } from './modules';
import { Collector, lineOf } from './syntax';
import { LineRange } from './types';

// the server side of web requests: the routes a file handles, like router.get('/users/:id', handler), and the full
// path each one ends up at once routers mounted inside other routers, like router.use('/api', usersRouter), add their
// prefixes. Express, and libraries written like it (Koa's router, Fastify, Hono), define routes this way

// the request methods a route can be defined for, and all for every method
const ROUTE_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all'];

// a route a file defines, on one of its routers
export interface RouteDefinition {
    router: string; // the variable it's defined on
    method: string; // get, post and so on, or all
    path: string; // as written, like /:uuid
    hasInlineHandler: boolean; // a function is written right there, like (req, res) => ...
    lines: LineRange;
}

// one router added inside another at a prefix, like router.use('/v1', require('./v1').router)
export interface RouteMount {
    router: string; // the variable it's mounted on
    prefix: string; // '' when it's mounted without one
    target: Expr;
}

// everything about routes found in one file
export interface FoundRoutes {
    definitions: RouteDefinition[];
    mounts: RouteMount[];
}

// a route with the full path it's reached at, as far as it's known
export interface RouteHandler {
    file: string;
    method: string;
    path: string; // like /v1/event/:uuid; any prefix that couldn't be followed is missing from the front
    lines: LineRange;
}

/**
 * Makes a collector for the routes a file defines and where it mounts routers, to find them while its syntax tree is
 * walked. What its names are set to and what it exports, which mounts are followed through, come from
 * moduleCollector.
 * @param file The file's syntax tree.
 * @returns The collector.
 */
export function routeCollector(file: ts.SourceFile): Collector<FoundRoutes> {
    const found: FoundRoutes = { definitions: [], mounts: [] };

    function enter(node: ts.Node): void {
        if (ts.isCallExpression(node)) {
            visitCall(node);
        }
    }

    function visitCall(call: ts.CallExpression): void {
        if (!ts.isPropertyAccessExpression(call.expression)) {
            return;
        }
        const method = call.expression.name.text;
        const on = call.expression.expression;

        // router.get('/x', handler)
        if (ROUTE_METHODS.includes(method) && ts.isIdentifier(on)) {
            const path = routePath(call.arguments[0]);
            if (path !== undefined && call.arguments.length > 1) {
                addDefinition(on.text, method, path, call.arguments.slice(1), call.expression.name);
            }
            return;
        }

        // router.route('/x').get(handler).post(handler): each method call in the chain is one route
        if (ROUTE_METHODS.includes(method)) {
            const route = routeCallUnder(on);
            if (route !== undefined) {
                addDefinition(route.router, method, route.path, Array.from(call.arguments), call.expression.name);
            }
            return;
        }

        // router.use('/v1', auth, require('./v1').router), or router.use(otherRouter)
        if (method === 'use' && ts.isIdentifier(on) && call.arguments.length > 0) {
            const prefix = routePath(call.arguments[0]);
            const target = call.arguments[call.arguments.length - 1];
            if (prefix !== undefined && call.arguments.length > 1) {
                found.mounts.push({ router: on.text, prefix: prefix, target: exprOf(target) });
            } else if (prefix === undefined && call.arguments.length === 1) {
                found.mounts.push({ router: on.text, prefix: '', target: exprOf(target) });
            }
        }
    }

    // at is where the line comes from: the method's name, so each method in a chain gets its own line
    function addDefinition(router: string, method: string, path: string, handlers: ts.Expression[], at: ts.Node): void {
        found.definitions.push({
            router: router,
            method: method,
            path: path,
            hasInlineHandler: handlers.some(ts.isFunctionLike),
            lines: lineOf(file, at),
        });
    }

    return {
        enter: enter,
        leave: function leave(): void {
            // names are kept per file, so nothing changes on the way out
        },
        finish: function finish(): FoundRoutes {
            // in a chain like route('/x').get(a).post(b), the walk reaches post's call before get's, which is inside it
            found.definitions.sort(function byLine(a: RouteDefinition, b: RouteDefinition): number {
                return a.lines.start - b.lines.start;
            });
            return found;
        },
    };
}

/**
 * Reads a route path or mount prefix written as a string starting with a slash, like '/users/:id'.
 * @param expression What's written, if anything.
 * @returns The path, or undefined if it isn't one.
 */
function routePath(expression: ts.Expression | undefined): string | undefined {
    if (expression !== undefined && (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression))
        && expression.text.startsWith('/')) {
        return expression.text;
    }
    return undefined;
}

/**
 * Finds the router.route('/x') call at the start of a chain like router.route('/x').get(a).post(b), from what a method
 * in the chain is called on.
 * @param expression What the method is called on.
 * @returns The router's name and the path, or undefined if it isn't such a chain.
 */
function routeCallUnder(expression: ts.Expression): { router: string; path: string } | undefined {
    let current = expression;
    while (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
        const method = current.expression.name.text;
        const on = current.expression.expression;
        if (method === 'route' && ts.isIdentifier(on)) {
            const path = routePath(current.arguments[0]);
            return path === undefined ? undefined : { router: on.text, path: path };
        }
        if (!ROUTE_METHODS.includes(method)) {
            return undefined;
        }
        current = on;
    }
    return undefined;
}

// a router, by the file it's in and its variable there
interface RouterRef {
    file: string;
    name: string;
}

/**
 * Works out the full path of every route in the repo: each route's own path, after the prefixes of every router it's
 * mounted inside, following mounts across files through requires, imports and exports. A router mounted in more than
 * one place has a route for each. A mount that can't be followed leaves its prefix off the front.
 * @param routesByFile Every code file, mapped to its routes, from scanFile.
 * @param modulesByFile Every code file's names and exports, from scanFile, for following mounts across files.
 * @param files Every file in the repo, for working out which file an import means.
 * @param aliases The import aliases from the repo's tsconfig and jsconfig files, from readAliasConfigs.
 * @returns Every route, with its file, method, full path and lines.
 */
export function buildRouteHandlers(routesByFile: Map<string, FoundRoutes>, modulesByFile: Map<string, FoundModule>, files: Set<string>,
    aliases: AliasConfig[] = []): RouteHandler[] {
    // follows mount targets across files, stopping at routers
    const follower = makeFollower(modulesByFile, files, aliases, isRouter);

    // a mount's target as a router; a whole module stands for its default export, like module.exports = router
    function followRouter(file: string, expr: Expr): RouterRef | undefined {
        let followed = follower.follow(file, expr);
        if (followed.kind === 'module') {
            followed = follower.followExport(followed.file, 'default');
        }
        if (followed.kind === 'local' && isRouter(followed.file, followed.name)) {
            return { file: followed.file, name: followed.name };
        }
        return undefined;
    }

    // a variable is a router if it defines a route with a function written right there, mounts or is mounted, or is
    // made by a call named like a router or an app, like express.Router() or express()
    const mountedOrMounting = new Set<string>();
    function isRouter(file: string, name: string): boolean {
        const found = routesByFile.get(file);
        if (found === undefined) {
            return false;
        }
        if (mountedOrMounting.has(file + '\n' + name)) {
            return true;
        }
        if (found.definitions.some(function inline(definition: RouteDefinition): boolean {
            return definition.router === name && definition.hasInlineHandler;
        })) {
            return true;
        }
        const binding = modulesByFile.get(file)?.bindings[name];
        return binding !== undefined && binding.kind === 'call' && /router|^express$|^app$/i.test(binding.callee);
    }

    // routers that mount others count as routers, and so do the ones they mount, once found
    const mounts: { parent: RouterRef; prefix: string; child: RouterRef }[] = [];
    for (const [file, found] of routesByFile) {
        for (const mount of found.mounts) {
            mountedOrMounting.add(file + '\n' + mount.router);
        }
    }
    for (const [file, found] of routesByFile) {
        for (const mount of found.mounts) {
            const child = followRouter(file, mount.target);
            if (child !== undefined) {
                mountedOrMounting.add(child.file + '\n' + child.name);
                mounts.push({ parent: { file: file, name: mount.router }, prefix: mount.prefix, child: child });
            }
        }
    }

    // every prefix a router is reached at, from the routers it's mounted inside, up to ones mounted nowhere
    function prefixesOf(router: RouterRef, seen: Set<string>): string[] {
        const key = router.file + '\n' + router.name;
        if (seen.has(key)) {
            return [];
        }
        const parents = mounts.filter(function mountsThis(mount: { child: RouterRef }): boolean {
            return mount.child.file === router.file && mount.child.name === router.name;
        });
        if (parents.length === 0) {
            return [''];
        }
        const prefixes: string[] = [];
        for (const mount of parents) {
            for (const above of prefixesOf(mount.parent, new Set(seen).add(key))) {
                prefixes.push(joinPaths(above, mount.prefix));
            }
        }
        return prefixes;
    }

    const handlers: RouteHandler[] = [];
    const seen = new Set<string>();
    for (const file of Array.from(routesByFile.keys()).toSorted()) {
        const definitions = routesByFile.get(file)!.definitions;
        for (const definition of definitions) {
            if (!isRouter(file, definition.router) || isMiddleware(definition, definitions)) {
                continue;
            }
            for (const prefix of prefixesOf({ file: file, name: definition.router }, new Set())) {
                const path = joinPaths(prefix, definition.path);

                // a router mounted twice at the same prefix would list each route twice
                const key = definition.method + ' ' + path + ' ' + definition.lines.start;
                if (!seen.has(key)) {
                    seen.add(key);
                    handlers.push({ file: file, method: definition.method, path: path, lines: definition.lines });
                }
            }
        }
    }
    return handlers;
}

/**
 * Checks whether a route for every method is really middleware, like router.route('/x').all(checkAuth).get(handler):
 * it is when the same router has a route for a particular method at the same path.
 * @param definition The route.
 * @param definitions Every route in its file.
 * @returns True for an all() next to routes for particular methods.
 */
function isMiddleware(definition: RouteDefinition, definitions: RouteDefinition[]): boolean {
    if (definition.method !== 'all') {
        return false;
    }
    return definitions.some(function sameRoute(other: RouteDefinition): boolean {
        return other.method !== 'all' && other.router === definition.router && other.path === definition.path;
    });
}

/**
 * Joins two pieces of a route path, with one slash between them and none at the end.
 * @param before The first piece, like /api.
 * @param after The second, like /users/ or /.
 * @returns Like /api/users; / for nothing at all.
 */
export function joinPaths(before: string, after: string): string {
    const joined = (before + '/' + after).replace(/\/+/g, '/').replace(/\/$/, '');
    return joined === '' ? '/' : joined;
}
