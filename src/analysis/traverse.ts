import { Edge, Node } from '../graph/types';
import { indexEdgesFrom, indexEdgesTo, isInside, keepOnePerPair } from './edges';

// following arrows through the graph: the paths from one node to another, and everything a node reaches. A node can
// be a directory, standing for every file inside it

// the most paths findPaths returns, so a busy graph stays fast and the list stays readable
export const MAX_PATHS = 20;

// one way from a start to an end: the nodes in order, and the edge taken between each pair
export interface FlowPath {
    nodes: string[];
    edges: Edge[]; // edges[i] goes from nodes[i] to nodes[i + 1]
}

// what a start reaches: how many steps away each node is, and the edges that get there in the fewest steps
export interface Reach {
    distances: Map<string, number>; // nodes outside the start only
    edges: Edge[];
}

/**
 * Finds the paths from one node to another along the arrows, fewest steps first.
 *
 * - a path starts at a file inside the start (or the start itself) and stops when it first enters the end
 * - no node repeats, and no node after the first is inside the start, so each path begins where it last leaves it
 * - between two nodes, only the first edge is followed
 * @param fromId The start node.
 * @param toId The end node.
 * @param edges The edges to follow, like the kinds shown.
 * @param nodesById Every node in the graph, by id.
 * @param maxSteps The most edges a path may have.
 * @param limit The most paths to return.
 * @returns Up to limit paths, fewest steps first, then in edge order.
 */
export function findPaths(fromId: string, toId: string, edges: Edge[], nodesById: Map<string, Node>, maxSteps: number, limit: number = MAX_PATHS): FlowPath[] {
    const steps = indexEdgesFrom(keepOnePerPair(edges));
    function isStart(id: string): boolean {
        return isInside(id, fromId, nodesById);
    }
    function isEnd(id: string): boolean {
        return isInside(id, toId, nodesById);
    }

    // how few steps each node is from the end, so the search skips nodes that can't get there in time
    const toEnd = stepsToEnd(edges, isEnd, maxSteps);

    // every node in the start that an edge leaves from, in edge order
    const starts: string[] = [];
    for (const id of steps.keys()) {
        if (isStart(id) && !isEnd(id)) {
            starts.push(id);
        }
    }

    const paths: FlowPath[] = [];

    // extends a path by one edge at a time, keeping only paths that end at exactly length steps
    function walk(nodes: string[], taken: Edge[], length: number): void {
        const current = nodes[nodes.length - 1];
        const left = length - taken.length;
        for (const edge of steps.get(current) ?? []) {
            if (paths.length >= limit) {
                return;
            }
            const next = edge.to;
            if (nodes.includes(next)) {
                continue;
            }
            if (isEnd(next)) {
                if (left === 1) {
                    paths.push({ nodes: nodes.concat(next), edges: taken.concat(edge) });
                }
                continue;
            }
            const distance = toEnd.get(next);
            if (isStart(next) || distance === undefined || distance > left - 1) {
                continue;
            }
            walk(nodes.concat(next), taken.concat(edge), length);
        }
    }

    // one length at a time, so shorter paths come first
    for (let length = 1; length <= maxSteps && paths.length < limit; length++) {
        for (const start of starts) {
            walk([start], [], length);
        }
    }
    return paths;
}

/**
 * Finds how few steps each node is from the end, walking the edges backward.
 * @param edges The edges.
 * @param isEnd Whether a node is inside the end.
 * @param maxSteps How far back to walk.
 * @returns Each node within maxSteps of the end, with its steps; end nodes are 0.
 */
function stepsToEnd(edges: Edge[], isEnd: (id: string) => boolean, maxSteps: number): Map<string, number> {
    const into = indexEdgesTo(edges);
    const distances = new Map<string, number>();
    let frontier: string[] = [];
    for (const id of into.keys()) {
        if (isEnd(id)) {
            distances.set(id, 0);
            frontier.push(id);
        }
    }
    for (let step = 1; step <= maxSteps && frontier.length > 0; step++) {
        const next: string[] = [];
        for (const id of frontier) {
            for (const edge of into.get(id) ?? []) {
                if (!distances.has(edge.from)) {
                    distances.set(edge.from, step);
                    next.push(edge.from);
                }
            }
        }
        frontier = next;
    }
    return distances;
}

/**
 * Finds every node a start reaches along the arrows, within a number of steps.
 * @param fromId The start node; a directory starts from every file inside it.
 * @param edges The edges to follow, like the kinds shown.
 * @param nodesById Every node in the graph, by id.
 * @param maxSteps The most steps to go.
 * @returns Each node outside the start that's reached, with its fewest steps, and every edge that reaches a node in
 *   its fewest steps.
 */
export function findReach(fromId: string, edges: Edge[], nodesById: Map<string, Node>, maxSteps: number): Reach {
    const steps = indexEdgesFrom(keepOnePerPair(edges));
    const distances = new Map<string, number>();
    const used: Edge[] = [];

    let frontier: string[] = [];
    for (const id of steps.keys()) {
        if (isInside(id, fromId, nodesById)) {
            frontier.push(id);
        }
    }

    // breadth first, so each node's first step count is its fewest
    for (let step = 1; step <= maxSteps && frontier.length > 0; step++) {
        const next: string[] = [];
        for (const id of frontier) {
            for (const edge of steps.get(id) ?? []) {
                if (isInside(edge.to, fromId, nodesById)) {
                    continue;
                }
                if (!distances.has(edge.to)) {
                    distances.set(edge.to, step);
                    next.push(edge.to);
                }
                if (distances.get(edge.to) === step) {
                    used.push(edge);
                }
            }
        }
        frontier = next;
    }
    return { distances: distances, edges: used };
}
