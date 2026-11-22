import { ResolvedRequest } from './requests';
import { Edge, Node } from './types';
import { splitHost, withoutQuery } from './urls';

// the External box: what the code reaches outside the open folder, like a web API that no file here handles. It's a
// box of its own beside the repo's, with the URLs reached nested inside it by their paths, the way the server would
// organize its routes, so a link that leaves the folder still shows where it goes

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

// a folder in the tree of URLs while it's built: a host or a piece of a path, what's under it, and the requests that
// end there, by method
interface Folder {
    id: string;
    name: string;
    folders: Map<string, Folder>;
    endpoints: Map<string, { url: string; requests: ResolvedRequest[] }>;
}

/**
 * Makes the External box and what's in it, for requests that nothing in the folder handles. URLs are nested by their
 * paths, under a box for their host when they name one, like api.github.com, and each method a URL is requested with
 * is a box at the end, like GET inside api/v1/event, since a path can lead further too, like api/v1/event/future. A
 * folder with only one folder in it is shown as one box, like api/v1, the way the Explorer compacts folders. URLs are
 * kept without their query and fragment, so a request with different parameters goes to the same box.
 * @param unhandled The requests no route in the folder handles, from buildRequestEdges.
 * @returns The new nodes, External first, and an edge from each requesting file to the box of its URL and method;
 *   nothing at all when every request is handled. External has no parent: it's a box of its own beside the repo's,
 *   since what's in it is outside the folder.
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
        // an unknown piece stuck to the end of the last piece, like future* from '/future' + query, is nearly always a
        // query string, so it isn't part of the path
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
