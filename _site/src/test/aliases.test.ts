import * as assert from 'assert';
import { isAliasConfigFile, readAliasConfigs } from '../graph/aliases';
import { resolveImport } from '../graph/resolve';

suite('import aliases', () => {
    const files = new Set(['lib/config.ts', 'src/app.ts', 'src/utils/index.ts', 'web/src/main.ts', 'web/src/api.ts']);

    test('resolves an alias from tsconfig paths, measured from the config\'s folder without a baseUrl', () => {
        const aliases = readAliasConfigs(new Map([
            ['tsconfig.json', '{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }'],
        ]));

        assert.strictEqual(resolveImport('@/lib/config', 'src/app.ts', files, aliases), 'lib/config.ts');
        assert.strictEqual(resolveImport('@/src/utils', 'src/app.ts', files, aliases), 'src/utils/index.ts');
    });

    test('measures paths from baseUrl when there is one, and lets bare imports start from it', () => {
        const aliases = readAliasConfigs(new Map([
            ['tsconfig.json', '{ "compilerOptions": { "baseUrl": "src", "paths": { "~/*": ["*"] } } }'],
        ]));

        assert.strictEqual(resolveImport('~/app', 'lib/config.ts', files, aliases), 'src/app.ts');
        assert.strictEqual(resolveImport('utils', 'lib/config.ts', files, aliases), 'src/utils/index.ts');
    });

    test('reads configs with comments and trailing commas, the way TypeScript allows', () => {
        const text = [
            '{',
            '    // aliases for the app',
            '    "compilerOptions": {',
            '        "paths": { "@/*": ["./*"], },',
            '    },',
            '}',
        ].join('\n');

        const aliases = readAliasConfigs(new Map([['tsconfig.json', text]]));

        assert.strictEqual(resolveImport('@/lib/config', 'src/app.ts', files, aliases), 'lib/config.ts');
    });

    test('uses the nearest config above the importing file', () => {
        const aliases = readAliasConfigs(new Map([
            ['tsconfig.json', '{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }'],
            ['web/tsconfig.json', '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }'],
        ]));

        assert.strictEqual(resolveImport('@/api', 'web/src/main.ts', files, aliases), 'web/src/api.ts');
        assert.strictEqual(resolveImport('@/lib/config', 'src/app.ts', files, aliases), 'lib/config.ts');
    });

    test('takes paths from a config it extends, measured from that config\'s folder', () => {
        const aliases = readAliasConfigs(new Map([
            ['tsconfig.base.json', '{ "compilerOptions": { "paths": { "@lib/*": ["./lib/*"] } } }'],
            ['web/tsconfig.json', '{ "extends": "../tsconfig.base.json" }'],
        ]));

        assert.strictEqual(resolveImport('@lib/config', 'web/src/main.ts', files, aliases), 'lib/config.ts');
    });

    test('leaves packages, and aliases that point nowhere, unresolved', () => {
        const aliases = readAliasConfigs(new Map([
            ['tsconfig.json', '{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }'],
        ]));

        assert.strictEqual(resolveImport('react', 'src/app.ts', files, aliases), undefined);
        assert.strictEqual(resolveImport('@/missing', 'src/app.ts', files, aliases), undefined);
    });

    test('knows which files can hold aliases', () => {
        assert.ok(isAliasConfigFile('tsconfig.json'));
        assert.ok(isAliasConfigFile('web/tsconfig.app.json'));
        assert.ok(isAliasConfigFile('jsconfig.json'));
        assert.ok(!isAliasConfigFile('package.json'));
    });
});
