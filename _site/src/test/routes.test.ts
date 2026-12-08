import * as assert from 'assert';
import { FoundModule } from '../graph/modules';
import { buildRouteHandlers, FoundRoutes, joinPaths } from '../graph/routes';
import { scanFile } from '../graph/scan';

// scans some files written in place, and lists every route as "METHOD path file:line"
function handlersOf(sources: Record<string, string>): string[] {
    const routesByFile = new Map<string, FoundRoutes>();
    const modulesByFile = new Map<string, FoundModule>();
    for (const [path, source] of Object.entries(sources)) {
        const scan = scanFile(source, path);
        routesByFile.set(path, scan.routes);
        modulesByFile.set(path, scan.module);
    }
    const handlers = buildRouteHandlers(routesByFile, modulesByFile, new Set(Object.keys(sources)));
    return handlers.map((handler) => handler.method.toUpperCase() + ' ' + handler.path + ' ' + handler.file + ':' + handler.lines.start);
}

suite('route handlers', () => {
    test('finds routes defined on a router, each with its line', () => {
        const handlers = handlersOf({
            'users.js': [
                'const router = express.Router();',
                "router.get('/users', (req, res) => res.send(list));",
                "router.post('/users', createUser);",
            ].join('\n'),
        });

        assert.deepStrictEqual(handlers, ['GET /users users.js:2', 'POST /users users.js:3']);
    });

    test('gives each method in a route() chain its own line', () => {
        const handlers = handlersOf({
            'event.js': [
                'const router = express.Router();',
                'router',
                "    .route('/:uuid')",
                '    .get(function show(req, res) {})',
                '    .delete(function remove(req, res) {});',
            ].join('\n'),
        });

        assert.deepStrictEqual(handlers, ['GET /:uuid event.js:4', 'DELETE /:uuid event.js:5']);
    });

    test('leaves out all() used as middleware next to routes for particular methods', () => {
        const handlers = handlersOf({
            'event.js': [
                'const router = express.Router();',
                "router.route('/').all(checkAuth).get((req, res) => {});",
                "router.route('/open').all((req, res) => {});",
            ].join('\n'),
        });

        assert.deepStrictEqual(handlers, ['GET / event.js:2', 'ALL /open event.js:3']);
    });

    test('adds the prefixes of routers mounted inside others, through require', () => {
        const handlers = handlersOf({
            'api/index.js': [
                'const router = express.Router();',
                "router.use('/v1', auth, require('./v1').router);",
                'module.exports = { router };',
            ].join('\n'),
            'api/v1/index.js': [
                'const router = express.Router();',
                "router.use('/event', require('./event').router);",
                'module.exports = { router };',
            ].join('\n'),
            'api/v1/event.js': [
                'const router = express.Router();',
                "router.get('/:uuid', (req, res) => {});",
                'module.exports = { router };',
            ].join('\n'),
        });

        assert.deepStrictEqual(handlers, ['GET /v1/event/:uuid api/v1/event.js:2']);
    });

    test('follows a mount through other modules\' exports, like app.api.router', () => {
        const handlers = handlersOf({
            'index.js': [
                'const app = require(\'./app\');',
                'const server = express();',
                "server.use('/app/api', app.api.router);",
            ].join('\n'),
            'app/index.js': "const api = require('./api');\nmodule.exports = { api };",
            'app/api/index.js': [
                'const router = express.Router();',
                "router.get('/health', (req, res) => {});",
                'module.exports = { router };',
            ].join('\n'),
        });

        assert.deepStrictEqual(handlers, ['GET /app/api/health app/api/index.js:2']);
    });

    test('follows ES module imports and default exports', () => {
        const handlers = handlersOf({
            'server.ts': [
                "import users from './users';",
                'const app = express();',
                "app.use('/users', users);",
            ].join('\n'),
            'users.ts': [
                'const router = Router();',
                "router.get('/:id', getUser);",
                'export default router;',
            ].join('\n'),
        });

        assert.deepStrictEqual(handlers, ['GET /users/:id users.ts:2']);
    });

    test('doesn\'t mistake an HTTP client for a router', () => {
        const handlers = handlersOf({
            'client.js': [
                'const api = axios.create({ baseURL: base });',
                "api.post('/users', data);",
                "api.get('/users', { params: query });",
            ].join('\n'),
        });

        assert.deepStrictEqual(handlers, []);
    });
});

suite('joinPaths', () => {
    test('joins with one slash, and drops a slash at the end', () => {
        assert.strictEqual(joinPaths('/api', '/users/'), '/api/users');
        assert.strictEqual(joinPaths('', '/'), '/');
        assert.strictEqual(joinPaths('/api/', '/'), '/api');
    });
});
