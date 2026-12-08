import { ResolvedRequest } from './requests';
import { Edge, Node } from './types';
import { splitHost, withoutQuery } from './urls';

// The External box holds URLs the code requests that no route in this folder handles, like a third-party API. It
// sits beside the repo's box, with URLs nested by path, so a request that leaves the folder still shows where it goes.

// the External box's id; repo paths never start with two slashes, so it can't be taken for a file
export const EXTERNAL_ID = '//external';

/**
 * Checks whether a node is the External box or inside it.
 * @param id The node's id.
 * @returns True for External and everything in it.
 */
export function isExternal(id: string): boolean {
    return id === EXTERNAL_ID || id.startsWith(EXTERNAL_ID + '/');
}

// One level of the URL tree while it's being built: a host or a path segment, its children, and the requests that
// end here, keyed by method.
interface Folder {
    id: string;
    name: string;
    folders: Map<string, Folder>;
    endpoints: Map<string, { url: string; requests: ResolvedRequest[] }>;
}

/**
 * Builds the External box from requests that no route in the folder handles.
 *
 * - URLs are nested by path segment, under a host box if they have a host (e.g. api.github.com).
 * - Each method is a leaf box under its path (e.g. GET inside api/v1/event). The method gets its own box because
 *   a path can also have children (api/v1/event/future).
 * - A chain of single-child folders is merged into one box (e.g. api/v1), like the Explorer does.
 * - Query strings and fragments are dropped, so requests that differ only in parameters share a box.
 *
 * @param unhandled Requests no route handles, from buildRequestEdges.
 * @returns External (first, with no parent) and its contents, plus one edge from each requesting file to its
 *   method box. Empty when every request is handled.
 */
export function buildExternalNodes(unhandled: ResolvedRequest[]): { nodes: Node[]; edges: Edge[] } {
    const top: Folder = { id: EXTERNAL_ID, name: 'External', folders: new Map(), endpoints: new Map() };

    // every request into the tree: its host, if any, then each piece of its path
    for (const request of unhandled) {
        const url = withoutQuery(request.url);
        if (url === '') {
            continue;
        }
        let folder = top;
        let path = url.replace(/^\*+/, '');
        const host = splitHost(url);
        if (host !== undefined && host.host !== '') {
            folder = folderIn(folder, host.host);
            path = host.path;
        }
        // Drop an unknown (*) stuck to the end of the last segment, like future* from '/future' + query. It's
        // almost always a query string.
        path = path.replace(/([^/*])\*+$/, '$1');
        for (const piece of path.split('/')) {
            if (piece !== '') {
                folder = folderIn(folder, piece);
            }
        }
        const method = request.method === undefined ? 'ANY' : request.method.toUpperCase();
        const endpoint = folder.endpoints.get(method) ?? { url: url, requests: [] };
        endpoint.requests.push(request);
        folder.endpoints.set(method, endpoint);
    }
    if (top.folders.size === 0 && top.endpoints.size === 0) {
        return { nodes: [], edges: [] };
    }

    // the tree as nodes, with folders holding only one folder merged into it
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    function addFolder(folder: Folder, parent: string | null, isTop: boolean): void {
        let shown = folder;
        let name = folder.name;
        while (!isTop && shown.endpoints.size === 0 && shown.folders.size === 1) {
            shown = Array.from(shown.folders.values())[0];
            name += '/' + shown.name;
        }
        const node: Node = {
            id: shown.id,
            kind: 'external',
            name: name,
            parent: parent,
            path: isTop ? 'Outside this folder' : shown.id.slice(EXTERNAL_ID.length + 1),
            childCount: shown.folders.size + shown.endpoints.size,
        };
        nodes.push(node);

        for (const [method, endpoint] of shown.endpoints) {
            const id = shown.id + '#' + method;
            nodes.push({ id: id, kind: 'external', name: method, parent: shown.id, path: method + ' ' + endpoint.url, childCount: 0 });
            addEdges(endpoint.requests, id, method + ' ' + endpoint.url);
        }
        for (const child of shown.folders.values()) {
            addFolder(child, shown.id, false);
        }
    }

    // one edge per requesting file, carrying the lines of its first request
    function addEdges(requests: ResolvedRequest[], to: string, name: string): void {
        const linked = new Set<string>();
        for (const request of requests) {
            if (!linked.has(request.file)) {
                linked.add(request.file);
                edges.push({ from: request.file, to: to, kind: 'request', lines: request.lines, name: name });
            }
        }
    }

    addFolder(top, null, true);
    return { nodes: nodes, edges: edges };
}

/**
 * Finds a folder inside another, making it the first time.
 * @param parent The folder it's in.
 * @param name Its name: a host, or a piece of a path, like v1 or * for an unknown piece.
 * @returns The folder.
 */
function folderIn(parent: Folder, name: string): Folder {
    let folder = parent.folders.get(name);
    if (folder === undefined) {
        folder = { id: parent.id + '/' + name, name: name, folders: new Map(), endpoints: new Map() };
        parent.folders.set(name, folder);
    }
    return folder;
}
