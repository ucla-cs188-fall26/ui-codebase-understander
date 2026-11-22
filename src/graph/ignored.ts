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
 * Makes a check for whether a file is ignored, by every .gitignore in the folder, the way git reads them: each one
 * applies to the files under its own folder, and a deeper one can ignore more, or un-ignore with a ! rule, what the
 * ones above it ignore. Folders that aren't one git repo, like a folder holding several projects, work too, since
 * each project's .gitignore applies to its own files.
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
