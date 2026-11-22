import * as ts from 'typescript';
import { posix } from 'path';

// import aliases, like @/lib/config meaning lib/config, from the compilerOptions in tsconfig.json and jsconfig.json:
// paths maps patterns to folders, and baseUrl is a folder bare imports can start from. Next.js, Vite, Nuxt and
// SvelteKit projects, and many TypeScript backends, set these up

// one config file's aliases, with every folder in it already made repo-relative
export interface AliasConfig {
    directory: string; // the folder the config is in, like '' for the repo's top or packages/web
    baseUrl: string | undefined; // the folder bare imports start from, if the config sets one
    paths: AliasPattern[];
}

// one entry of paths, like "@/*": ["./src/*"]
export interface AliasPattern {
    pattern: string; // what an import is matched against; at most one *, which stands for any text
    targets: string[]; // repo-relative paths to try in order, with the * filled in from the import
}

/**
 * Tells whether a file is a TypeScript or JavaScript config that can hold aliases, like tsconfig.json or
 * tsconfig.app.json.
 * @param path The file's repo-relative path.
 * @returns True for tsconfig*.json and jsconfig*.json.
 */
export function isAliasConfigFile(path: string): boolean {
    return /^(tsconfig|jsconfig)(\..+)?\.json$/.test(posix.basename(path));
}

/**
 * Reads the aliases from every config file. A config that extends another one in the repo gets its baseUrl and paths
 * when it doesn't set its own, the way TypeScript does; configs extended from packages aren't followed.
 * @param textsByPath The text of every config file, by repo-relative path.
 * @returns One entry per config file that has aliases, in path order.
 */
export function readAliasConfigs(textsByPath: Map<string, string>): AliasConfig[] {
    // a config's own options: baseUrl and paths as written, relative to its folder
    interface Options {
        baseUrl?: string;
        paths?: Record<string, string[]>;
        directory: string; // where the folders in baseUrl and paths are measured from
    }

    // follows extends to the config that sets each option, so an option measured from a config's folder stays right
    function optionsOf(path: string, seen: Set<string>): Options | undefined {
        const text = textsByPath.get(path);
        if (text === undefined || seen.has(path)) {
            return undefined;
        }
        const parsed = ts.parseConfigFileTextToJson(path, text);
        const config = parsed.config;
        if (config === undefined || config === null || typeof config !== 'object') {
            return undefined;
        }

        const directory = posix.dirname(path);
        const compilerOptions = typeof config.compilerOptions === 'object' && config.compilerOptions !== null ? config.compilerOptions : {};
        const own: Options = { directory: directory };
        if (typeof compilerOptions.baseUrl === 'string') {
            own.baseUrl = posix.join(directory, compilerOptions.baseUrl);
        }
        if (typeof compilerOptions.paths === 'object' && compilerOptions.paths !== null) {
            own.paths = compilerOptions.paths;
        }

        // what it doesn't set comes from the config it extends, if that's a file in the repo
        if (typeof config.extends === 'string' && config.extends.startsWith('.')) {
            let parentPath = posix.join(directory, config.extends);
            if (!parentPath.endsWith('.json')) {
                parentPath += '.json';
            }
            const parent = optionsOf(parentPath, new Set(seen).add(path));
            if (parent !== undefined) {
                if (own.baseUrl === undefined && parent.baseUrl !== undefined) {
                    own.baseUrl = parent.baseUrl;
                }
                if (own.paths === undefined && parent.paths !== undefined) {
                    own.paths = parent.paths;
                    own.directory = parent.directory;
                }
            }
        }
        return own;
    }

    const configs: AliasConfig[] = [];
    for (const path of Array.from(textsByPath.keys()).toSorted()) {
        const options = optionsOf(path, new Set());
        if (options === undefined || (options.baseUrl === undefined && options.paths === undefined)) {
            continue;
        }

        // paths are measured from baseUrl when there is one, and from the config's own folder otherwise
        const pathsFrom = options.baseUrl ?? options.directory;
        const paths: AliasPattern[] = [];
        for (const [pattern, targets] of Object.entries(options.paths ?? {})) {
            if (Array.isArray(targets)) {
                const repoTargets: string[] = [];
                for (const target of targets) {
                    if (typeof target === 'string') {
                        repoTargets.push(posix.join(pathsFrom, target));
                    }
                }
                paths.push({ pattern: pattern, targets: repoTargets });
            }
        }
        configs.push({ directory: normalDirectory(posix.dirname(path)), baseUrl: options.baseUrl, paths: paths });
    }
    return configs;
}

/**
 * Lists the paths an import could mean under the aliases that apply to the file it's in: those of the configs in the
 * nearest folder above the file that has any.
 * @param importPath The import as written, like @/lib/config.
 * @param fromFile The repo-relative path of the file it's in.
 * @param configs Every config's aliases, from readAliasConfigs.
 * @returns Repo-relative paths to look for, best first, without extensions filled in; empty if no alias applies.
 */
export function aliasCandidates(importPath: string, fromFile: string, configs: AliasConfig[]): string[] {
    // the nearest folder above the file with a config; a folder can have several, like tsconfig.app.json
    let nearest = -1;
    for (const config of configs) {
        if (isInsideDirectory(fromFile, config.directory)) {
            nearest = Math.max(nearest, config.directory.length);
        }
    }

    const candidates: string[] = [];
    for (const config of configs) {
        if (config.directory.length !== nearest || !isInsideDirectory(fromFile, config.directory)) {
            continue;
        }
        for (const alias of config.paths) {
            const filled = matchPattern(alias.pattern, importPath);
            if (filled !== undefined) {
                for (const target of alias.targets) {
                    candidates.push(target.replace('*', filled));
                }
            }
        }
        if (config.baseUrl !== undefined) {
            candidates.push(posix.join(config.baseUrl, importPath));
        }
    }
    return candidates;
}

/**
 * Matches an import against an alias pattern, like @/lib/config against @/*.
 * @param pattern The pattern; at most one *.
 * @param importPath The import as written.
 * @returns The text the * stands for (empty for a pattern without one), or undefined if it doesn't match.
 */
function matchPattern(pattern: string, importPath: string): string | undefined {
    const star = pattern.indexOf('*');
    if (star === -1) {
        return pattern === importPath ? '' : undefined;
    }
    const before = pattern.slice(0, star);
    const after = pattern.slice(star + 1);
    if (importPath.length >= before.length + after.length && importPath.startsWith(before) && importPath.endsWith(after)) {
        return importPath.slice(before.length, importPath.length - after.length);
    }
    return undefined;
}

/**
 * Writes a folder the way configs are compared: '' for the repo's top, and no ./ in front.
 * @param directory A folder from posix.dirname, like . or packages/web.
 * @returns The folder.
 */
function normalDirectory(directory: string): string {
    return directory === '.' ? '' : directory;
}

/**
 * Checks whether a file is somewhere inside a folder.
 * @param file A repo-relative file path.
 * @param directory A folder, '' for the repo's top.
 * @returns True if the file is in it, at any depth.
 */
function isInsideDirectory(file: string, directory: string): boolean {
    return directory === '' || file.startsWith(directory + '/');
}
