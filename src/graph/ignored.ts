import ignore = require('ignore');
import { posix } from 'path';

// the files a project keeps out of git, by its .gitignore files: build output, installed packages, logs and the like,
// which the developers didn't write, so the graph leaves them out too

/**
 * Tells whether a file is a .gitignore.
 * @param path The file's repo-relative path.
 * @returns True for .gitignore, in any folder.
 */
export function isGitignoreFile(path: string): boolean {
    return posix.basename(path) === '.gitignore';
}

/**
 * Makes a check for whether a file is ignored by the folder's .gitignore files, the way git reads them.
 *
 * - each .gitignore applies to the files under its own folder
 * - a deeper one can ignore more, or un-ignore (with !) what the ones above it ignore
 * - works for folders that aren't one git repo too, like a folder of several projects
 * @param textsByPath The text of every .gitignore, by repo-relative path.
 * @returns A function telling whether a repo-relative path is ignored.
 */
export function makeIgnoredCheck(textsByPath: Map<string, string>): (path: string) => boolean {
    // each .gitignore's rules, by the folder it's in, outermost first so deeper ones are checked after
    const rules: { directory: string; rules: ignore.Ignore }[] = [];
    for (const [path, text] of textsByPath) {
        const directory = posix.dirname(path) === '.' ? '' : posix.dirname(path);
        rules.push({ directory: directory, rules: ignore().add(text) });
    }
    rules.sort(function outermostFirst(a: { directory: string }, b: { directory: string }): number {
        return a.directory.split('/').length - b.directory.split('/').length || a.directory.localeCompare(b.directory);
    });

    return function isIgnored(path: string): boolean {
        let ignored = false;
        for (const entry of rules) {
            if (entry.directory !== '' && !path.startsWith(entry.directory + '/')) {
                continue;
            }
            const result = entry.rules.test(entry.directory === '' ? path : path.slice(entry.directory.length + 1));
            if (result.ignored) {
                ignored = true;
            } else if (result.unignored) {
                ignored = false;
            }
        }
        return ignored;
    };
}
