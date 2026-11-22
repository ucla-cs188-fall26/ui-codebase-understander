import * as assert from 'assert';
import { ResolvedRequest } from '../graph/requests';
import { buildRequestEdges } from '../graph/routeMatch';
import { RouteHandler } from '../graph/routes';

// a request and some routes written by hand, all on line 1
function request(method: string | undefined, url: string): ResolvedRequest {
    return { file: 'client.ts', method: method, url: url, lines: { start: 1, end: 1 } };
}
function route(method: string, path: string, file = 'server.js'): RouteHandler {
    return { file: file, method: method, path: path, lines: { start: 1, end: 1 } };
}

// the routes a request matches, as "METHOD path"
function matched(requestMade: ResolvedRequest, routes: RouteHandler[]): string[] {
    return buildRequestEdges([requestMade], routes).edges.map((edge) => edge.name!);
}

suite('matching requests to routes', () => {
    test('matches a request whose front is unknown to the end of a route\'s path', () => {
        const routes = [route('get', '/app/api/v1/event'), route('get', '/app/api/v1/user')];

        assert.deepStrictEqual(matched(request('get', '*/api/v1/event'), routes), ['GET /app/api/v1/event']);
    });

    test('ignores the scheme, host, query and fragment', () => {
        const routes = [route('get', '/api/users')];

        assert.deepStrictEqual(matched(request('get', 'https://example.com/api/users?page=2#top'), routes), ['GET /api/users']);
    });

    test('prefers text matching text, then an unknown piece matching a parameter', () => {
        const routes = [route('get', '/api/event/past'), route('get', '/api/event/future'), route('get', '/api/event/:uuid')];

        assert.deepStrictEqual(matched(request('get', '*/api/event/future*'), routes), ['GET /api/event/future']);
        assert.deepStrictEqual(matched(request('get', '*/api/event/*'), routes), ['GET /api/event/:uuid']);
    });

    test('treats :id, [id] and {id} in routes as parameters', () => {
        const routes = [route('get', '/api/users/[id]/posts'), route('get', '/api/teams/{id}/posts')];

        assert.deepStrictEqual(matched(request('get', '/api/users/*/posts'), routes), ['GET /api/users/[id]/posts']);
    });

    test('keeps methods apart, except that get answers head and any route answers options', () => {
        const routes = [route('get', '/api/users'), route('post', '/api/users')];

        assert.deepStrictEqual(matched(request('delete', '/api/users'), routes), []);
        assert.deepStrictEqual(matched(request('head', '/api/users'), routes), ['GET /api/users']);
        assert.deepStrictEqual(matched(request('options', '/api/users'), routes), ['GET /api/users', 'POST /api/users']);
        assert.deepStrictEqual(matched(request(undefined, '/api/users'), routes), ['GET /api/users', 'POST /api/users']);
    });

    test('needs at least two segments of text, so a bare parameter route matches nothing on its own', () => {
        const routes = [route('get', '/:uuid'), route('get', '/users')];

        assert.deepStrictEqual(matched(request('get', '*/users'), routes), []);
    });

    test('lists a request no route handles, and links nothing for it', () => {
        const result = buildRequestEdges([request('get', 'https://api.github.com/repos/x')], [route('get', '/api/users')]);

        assert.deepStrictEqual(result.edges, []);
        assert.strictEqual(result.unhandled.length, 1);
    });

    test('makes the edge from the requesting file to the handling file, named by the route', () => {
        const result = buildRequestEdges([request('post', '/api/users')], [route('post', '/api/users', 'routes/users.js')]);

        assert.deepStrictEqual(result.edges, [
            { from: 'client.ts', to: 'routes/users.js', kind: 'request', lines: { start: 1, end: 1 }, name: 'POST /api/users' },
        ]);
    });
});
