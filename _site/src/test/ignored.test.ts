import * as assert from 'assert';
import { isGitignoreFile, makeIgnoredCheck } from '../graph/ignored';

suite('gitignore', () => {
    test('leaves out what a .gitignore lists, like build output and logs', () => {
        const isIgnored = makeIgnoredCheck(new Map([['.gitignore', '/.next/\n*.log\ncoverage\n']]));

        assert.ok(isIgnored('.next/dev/server/chunks/a.js'));
        assert.ok(isIgnored('logs/server.log'));
        assert.ok(isIgnored('packages/web/coverage/index.html'));
        assert.ok(!isIgnored('app/page.tsx'));
    });

    test('anchors a rule with a leading slash to its own folder', () => {
        const isIgnored = makeIgnoredCheck(new Map([['.gitignore', '/build\n']]));

        assert.ok(isIgnored('build/app.js'));
        assert.ok(!isIgnored('src/build/helpers.ts'));
    });

    test('applies each .gitignore only to the files under its folder, like projects side by side in one folder', () => {
        const isIgnored = makeIgnoredCheck(new Map([
            ['web/.gitignore', '/.next/\n'],
            ['api/.gitignore', '/logs/\n'],
        ]));

        assert.ok(isIgnored('web/.next/a.js'));
        assert.ok(!isIgnored('api/.next/a.js'));
        assert.ok(isIgnored('api/logs/today.txt'));
        assert.ok(!isIgnored('web/logs/today.txt'));
    });

    test('lets a deeper .gitignore un-ignore what one above it ignores', () => {
        const isIgnored = makeIgnoredCheck(new Map([
            ['.gitignore', '*.generated.ts\n'],
            ['src/.gitignore', '!keep.generated.ts\n'],
        ]));

        assert.ok(isIgnored('src/other.generated.ts'));
        assert.ok(!isIgnored('src/keep.generated.ts'));
    });

    test('ignores nothing without a .gitignore', () => {
        const isIgnored = makeIgnoredCheck(new Map());

        assert.ok(!isIgnored('.next/dev/a.js'));
    });

    test('knows a .gitignore when it sees one', () => {
        assert.ok(isGitignoreFile('.gitignore'));
        assert.ok(isGitignoreFile('web/.gitignore'));
        assert.ok(!isGitignoreFile('web/.gitignore.bak'));
    });
});
