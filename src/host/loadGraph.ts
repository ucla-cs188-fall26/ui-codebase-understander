import * as vscode from 'vscode';
import { posix } from 'path';
import { isAliasConfigFile, readAliasConfigs } from '../graph/aliases';
import { buildEdges, buildTree } from '../graph/build';
import { buildExternalNodes } from '../graph/external';
import { isGitignoreFile, makeIgnoredCheck } from '../graph/ignored';
import { buildSignalEdges, FoundSignals } from '../graph/events';
import { CODE_EXTENSIONS, FoundImport } from '../graph/imports';
import { FoundModule } from '../graph/modules';
import { buildRequests, FoundRequests } from '../graph/requests';
import { buildRequestEdges } from '../graph/routeMatch';
import { buildRouteHandlers, FoundRoutes } from '../graph/routes';
import { scanFile } from '../graph/scan';
import { Graph } from '../graph/types';

// directories that are generated or installed rather than written by hand; left out even in a project without a
// .gitignore, and before reading any, since they can be huge
const EXCLUDE_GLOB = '**/{node_modules,.git,dist,out}/**';

// how many files are read at once: enough to hide the wait on each read, which is long on a remote file system like
// SSH or a container, without asking for every file at the same moment
const READS_AT_ONCE = 32;

/**
 * Builds the graph for a workspace folder.
 * @param workspaceFolder The workspace folder to scan.
 * @returns Every file and directory as nodes, and every file-to-file import, event, message and web request as edges.
 */
export async function loadGraph(workspaceFolder: vscode.WorkspaceFolder): Promise<Graph> {
    const pattern = new vscode.RelativePattern(workspaceFolder, '**/*');
    const found = await vscode.workspace.findFiles(pattern, EXCLUDE_GLOB);

    // files the project's .gitignore files leave out, like build output, aren't the developers' own code
    const gitignoreUris = found.filter(function isGitignore(uri: vscode.Uri): boolean {
        return isGitignoreFile(relativePath(uri));
    });
    const isIgnored = makeIgnoredCheck(await readTexts(gitignoreUris));
    const uris = found.filter(function isKept(uri: vscode.Uri): boolean {
        return !isIgnored(relativePath(uri));
    });

    const decoder = new TextDecoder();
    const importsByFile = new Map<string, FoundImport[]>();
    const signalsByFile = new Map<string, FoundSignals>();
    const routesByFile = new Map<string, FoundRoutes>();
    const requestsByFile = new Map<string, FoundRequests>();
    const modulesByFile = new Map<string, FoundModule>();
    const codeUris: vscode.Uri[] = [];
    const configUris: vscode.Uri[] = [];
    for (const uri of uris) {
        const path = relativePath(uri);

        // tsconfig.json and jsconfig.json can set up import aliases, like @/lib/config
        if (isAliasConfigFile(path)) {
            configUris.push(uri);
        }

        // non-code files still become nodes, they just have no imports
        if (!CODE_EXTENSIONS.includes(posix.extname(path))) {
            importsByFile.set(path, []);
            continue;
        }
        codeUris.push(uri);
    }

    // code files are read a batch at a time, then scanned one by one
    for (let start = 0; start < codeUris.length; start += READS_AT_ONCE) {
        const batch = codeUris.slice(start, start + READS_AT_ONCE);
        const contents = await Promise.all(batch.map(readFile));
        for (let i = 0; i < batch.length; i++) {
            const path = relativePath(batch[i]);

            // read once, for everything found in it
            const scan = scanFile(decoder.decode(contents[i]), path);
            importsByFile.set(path, scan.imports);
            signalsByFile.set(path, scan.signals);
            routesByFile.set(path, scan.routes);
            requestsByFile.set(path, scan.requests);
            modulesByFile.set(path, scan.module);
        }
    }

    const aliases = readAliasConfigs(await readTexts(configUris));

    const nodes = buildTree(workspaceFolder.name, Array.from(importsByFile.keys()));
    // web requests, matched to the routes that handle them, wherever in the repo both are
    const files = new Set(importsByFile.keys());
    const routes = buildRouteHandlers(routesByFile, modulesByFile, files, aliases);
    const requests = buildRequests(requestsByFile, modulesByFile, files, aliases, routes);
    const matched = buildRequestEdges(requests, routes);

    // requests nothing here handles go to the External box, so they still show where they're going
    const external = buildExternalNodes(matched.unhandled);
    nodes.push(...external.nodes);

    // imports first, then events, messages and requests, which link files that don't import each other
    const edges = buildEdges(importsByFile, aliases).concat(buildSignalEdges(signalsByFile), matched.edges, external.edges);
    return { nodes: nodes, edges: edges };
}

/**
 * Reads a file's bytes through VS Code, which also works for files on a remote machine.
 * @param uri The file.
 * @returns Its bytes, once read.
 */
function readFile(uri: vscode.Uri): Thenable<Uint8Array> {
    return vscode.workspace.fs.readFile(uri);
}

/**
 * Reads some small files' text all at once, like the .gitignore and tsconfig.json files.
 * @param uris The files.
 * @returns Each file's text, by its repo-relative path.
 */
async function readTexts(uris: vscode.Uri[]): Promise<Map<string, string>> {
    const decoder = new TextDecoder();
    const contents = await Promise.all(uris.map(readFile));
    const texts = new Map<string, string>();
    for (let i = 0; i < uris.length; i++) {
        texts.set(relativePath(uris[i]), decoder.decode(contents[i]));
    }
    return texts;
}

/**
 * Writes a file's path the way the graph names it.
 * @param uri The file.
 * @returns Its repo-relative path with forward slashes, like src/graph/build.ts.
 */
function relativePath(uri: vscode.Uri): string {
    return vscode.workspace.asRelativePath(uri, false);
}
