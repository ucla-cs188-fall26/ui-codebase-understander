import * as assert from 'assert';
import { FoundModule } from '../graph/modules';
import { buildRequests, FoundRequests } from '../graph/requests';
import { buildRouteHandlers, FoundRoutes } from '../graph/routes';
import { scanFile } from '../graph/scan';

// scans some files written in place, and lists every request as "METHOD url file:line"
function requestsOf(sources: Record<string, string>): string[] {
    const requestsByFile = new Map<string, FoundRequests>();
    const routesByFile = new Map<string, FoundRoutes>();
    const modulesByFile = new Map<string, FoundModule>();
    for (const [path, source] of Object.entries(sources)) {
        const scan = scanFile(source, path);
        requestsByFile.set(path, scan.requests);
        routesByFile.set(path, scan.routes);
        modulesByFile.set(path, scan.module);
    }
    const files = new Set(Object.keys(sources));
    const routes = buildRouteHandlers(routesByFile, modulesByFile, files);
    const requests = buildRequests(requestsByFile, modulesByFile, files, [], routes);
    return requests.map((request) => (request.method ?? '?').toUpperCase() + ' ' + request.url + ' ' + request.file + ':' + request.lines.start);
}

suite('requests', () => {
    test('rebuilds a fetch URL from strings and templates, with the method from its options', () => {
        const requests = requestsOf({
            'events.ts': [
                "fetch('/api/events');",
                "fetch(`/api/events/${id}`, { method: 'DELETE' });",
                "fetch('/api/events/' + id + '/rsvp', { method: method });",
            ].join('\n'),
        });

        assert.deepStrictEqual(requests, [
            'GET /api/events events.ts:1',
            'DELETE /api/events/* events.ts:2',
            '? /api/events/*/rsvp events.ts:3',
        ]);
    });

    test('looks up paths in a config object another file exports', () => {
        const requests = requestsOf({
            'lib/config.ts': [
                'const config = {',
                '    API_URL: process.env.API_URL,',
                "    routes: { events: { event: '/api/v1/event' } },",
                '};',
                'export default config;',
            ].join('\n'),
            'app/fetchEvents.ts': [
                "import Config from '../lib/config';",
                'fetch(Config.API_URL + Config.routes.events.event);',
            ].join('\n'),
        });

        assert.deepStrictEqual(requests, ['GET */api/v1/event app/fetchEvents.ts:2']);
    });

    test('follows strings built from other strings, in the same file and across files', () => {
        const requests = requestsOf({
            'api.ts': "export const BASE = '/api';\nexport const USERS = BASE + '/users';",
            'client.ts': "import { USERS } from './api';\nclient.get(USERS + '/' + id);",
        });

        assert.deepStrictEqual(requests, ['GET /api/users/* client.ts:2']);
    });

    test('finds axios-style requests, and skips what only looks like one', () => {
        const requests = requestsOf({
            'client.ts': [
                "axios.post('/api/users', data);",
                "cookies.get('token');",
                "files.get('src/app.ts');",
                'cache.get(key);',
            ].join('\n'),
        });

        assert.deepStrictEqual(requests, ['POST /api/users client.ts:1']);
    });

    test('doesn\'t take a server\'s routes for requests, even with a named handler', () => {
        const requests = requestsOf({
            'server.js': [
                'const router = express.Router();',
                "router.get('/users', listUsers);",
                "router.post('/users', (req, res) => {});",
            ].join('\n'),
        });

        assert.deepStrictEqual(requests, []);
    });
});
