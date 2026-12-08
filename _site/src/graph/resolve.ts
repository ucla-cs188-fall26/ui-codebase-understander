import { posix } from 'path';
import { AliasConfig, aliasCandidates } from './aliases';
import { CODE_EXTENSIONS } from './imports';

// tried in order, so .ts wins over .js when both exist
const EXTENSIONS = [...CODE_EXTENSIONS, '.json'];

// other filenames to look for when a compiled file doesn't exist
const COMPILED_TO_SOURCE: Record<string, string[]> = {
    '.js': ['.ts', '.tsx'],
    '.jsx': ['.tsx'],
    '.mjs': ['.mts'],
    '.cjs': ['.cts'],
};

/**
 * Finds the repo file that an import path points to.
 * @param importPath The path as written in the code, like `./lib/b`, or an alias like `@/lib/b`.
 * @param fromFile The repo-relative path of the file containing the import.
 * @param files Every file path in the repo.
 * @param aliases The import aliases from the repo's tsconfig and jsconfig files, from readAliasConfigs.
 * @returns The matching repo path, or undefined if it isn't in the repo.
 */
export function resolveImport(importPath: string, fromFile: string, files: Set<string>, aliases: AliasConfig[] = []): string | undefined {
    // relative imports start with a dot
    if (importPath.startsWith('.')) {
        // repo path of the import, e.g. src + ./lib/b = src/lib/b
        const fromDirectory = posix.dirname(fromFile);
        return findFile(posix.join(fromDirectory, importPath), files);
    }

    // anything else is an alias the config sets up, or else a package
    for (const candidate of aliasCandidates(importPath, fromFile, aliases)) {
        const found = findFile(candidate, files);
        if (found !== undefined) {
            return found;
        }
    }
    return undefined;
}

/**
 * Finds the repo file an import means once it's a repo path: the file itself, its source if it names a compiled file,
 * the path with an extension added, or a folder's index file.
 * @param basePath The repo-relative path, like src/lib/b.
 * @param files Every file path in the repo.
 * @returns The matching repo path, or undefined if there's none.
 */
function findFile(basePath: string, files: Set<string>): string | undefined {
    // import already has its full filename
    if (files.has(basePath)) {
        return basePath;
    }

    // ./b.js can mean b.ts, because b.js doesn't exist until the code is compiled
    const compiledExtension = posix.extname(basePath);
    const pathWithoutExtension = basePath.slice(0, basePath.length - compiledExtension.length);
    const sourceExtensions = COMPILED_TO_SOURCE[compiledExtension] ?? [];
    for (const sourceExtension of sourceExtensions) {
        const candidate = pathWithoutExtension + sourceExtension;
        if (files.has(candidate)) {
            return candidate;
        }
    }

    // import left off the extension, e.g. ./lib/b = src/lib/b.ts
    for (const extension of EXTENSIONS) {
        const candidate = basePath + extension;
        if (files.has(candidate)) {
            return candidate;
        }
    }

    // import is a directory, e.g. ./utils = src/utils/index.ts
    for (const extension of EXTENSIONS) {
        const candidate = posix.join(basePath, 'index' + extension);
        if (files.has(candidate)) {
            return candidate;
        }
    }

    // not a file in the repo
    return undefined;
}