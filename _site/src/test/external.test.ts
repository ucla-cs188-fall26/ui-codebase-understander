import * as assert from 'assert';
import { buildExternalNodes, EXTERNAL_ID, isExternal } from '../graph/external';
import { ResolvedRequest } from '../graph/requests';

// a request made by hand, on line 1
function request(file: string, method: string | undefined, url: string): ResolvedRequest {
    return { file: file, method: method, url: url, lines: { start: 1, end: 1 } };
}

suite('the External box', () => {
    test('nests URLs by their paths, under a box for their host, with a box per method at the end', () => {
        const external = buildExternalNodes([
            request('a.ts', 'get', 'https://api.github.com/repos/x?page=2'),
            request('a.ts', 'get', '*/api/v1/event'),
            request('a.ts', 'post', '*/api/v1/event'),
            request('b.ts', 'get', '*/api/v1/event/future*'),
            request('b.ts', 'delete', '*/api/v1/user/*'),
        ]);

        const summary = external.nodes.map((node) => [node.id, node.name, node.parent, node.childCount]);
        assert.deepStrictEqual(summary, [
            [EXTERNAL_ID, 'External', null, 2],
            [EXTERNAL_ID + '/api.github.com/repos/x', 'api.github.com/repos/x', EXTERNAL_ID, 1],
            [EXTERNAL_ID + '/api.github.com/repos/x#GET', 'GET', EXTERNAL_ID + '/api.github.com/repos/x', 0],
            [EXTERNAL_ID + '/api/v1', 'api/v1', EXTERNAL_ID, 2],
            [EXTERNAL_ID + '/api/v1/event', 'event', EXTERNAL_ID + '/api/v1', 3],
            [EXTERNAL_ID + '/api/v1/event#GET', 'GET', EXTERNAL_ID + '/api/v1/event', 0],
            [EXTERNAL_ID + '/api/v1/event#POST', 'POST', EXTERNAL_ID + '/api/v1/event', 0],
            [EXTERNAL_ID + '/api/v1/event/future', 'future', EXTERNAL_ID + '/api/v1/event', 1],
            [EXTERNAL_ID + '/api/v1/event/future#GET', 'GET', EXTERNAL_ID + '/api/v1/event/future', 0],
            [EXTERNAL_ID + '/api/v1/user/*', 'user/*', EXTERNAL_ID + '/api/v1', 1],
            [EXTERNAL_ID + '/api/v1/user/*#DELETE', 'DELETE', EXTERNAL_ID + '/api/v1/user/*', 0],
        ]);
        assert.ok(external.nodes.every((node) => node.kind === 'external'));
    });

    test('links each requesting file to the box of its URL and method, once each', () => {
        const external = buildExternalNodes([
            request('a.ts', 'get', '/api/users?page=1'),
            request('a.ts', 'get', '/api/users?page=2'),
            request('b.ts', undefined, '/api/users'),
        ]);

        assert.deepStrictEqual(external.edges.map((edge) => [edge.from, edge.to, edge.kind, edge.name]), [
            ['a.ts', EXTERNAL_ID + '/api/users#GET', 'request', 'GET /api/users'],
            ['b.ts', EXTERNAL_ID + '/api/users#ANY', 'request', 'ANY /api/users'],
        ]);
    });

    test('makes nothing when every request is handled', () => {
        assert.deepStrictEqual(buildExternalNodes([]), { nodes: [], edges: [] });
    });

    test('knows External and what\'s inside it', () => {
        assert.ok(isExternal(EXTERNAL_ID));
        assert.ok(isExternal(EXTERNAL_ID + '/api.github.com'));
        assert.ok(!isExternal('src/external.ts'));
    });
});
