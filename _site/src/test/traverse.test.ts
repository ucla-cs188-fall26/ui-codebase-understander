import * as assert from 'assert';
import { buildTree } from '../graph/build';
import { indexNodes } from '../analysis/lookups';
import { findPaths, findReach } from '../analysis/traverse';
import { edge } from './helpers';

// a.ts -> b.ts -> d.ts, a.ts -> c.ts -> d.ts, a.ts -> d.ts
function diamond(): { nodesById: ReturnType<typeof indexNodes>; edges: ReturnType<typeof edge>[] } {
    const nodes = buildTree('repo', ['a.ts', 'b.ts', 'c.ts', 'd.ts']);
    const edges = [edge('a.ts', 'b.ts'), edge('a.ts', 'c.ts'), edge('a.ts', 'd.ts'), edge('b.ts', 'd.ts'), edge('c.ts', 'd.ts')];
    return { nodesById: indexNodes(nodes), edges: edges };
}

function nodeLists(paths: { nodes: string[] }[]): string[][] {
    return paths.map(function nodesOf(path: { nodes: string[] }): string[] {
        return path.nodes;
    });
}

suite('findPaths', () => {
    test('finds every path, fewest steps first', () => {
        const { nodesById, edges } = diamond();

        const paths = findPaths('a.ts', 'd.ts', edges, nodesById, 3);

        assert.deepStrictEqual(nodeLists(paths), [['a.ts', 'd.ts'], ['a.ts', 'b.ts', 'd.ts'], ['a.ts', 'c.ts', 'd.ts']]);
        assert.strictEqual(paths[1].edges[0].to, 'b.ts');
    });

    test('keeps to the step limit and the path limit', () => {
        const { nodesById, edges } = diamond();

        assert.deepStrictEqual(nodeLists(findPaths('a.ts', 'd.ts', edges, nodesById, 1)), [['a.ts', 'd.ts']]);
        assert.strictEqual(findPaths('a.ts', 'd.ts', edges, nodesById, 3, 2).length, 2);
    });

    test('never repeats a node', () => {
        const nodesById = indexNodes(buildTree('repo', ['a.ts', 'b.ts', 'c.ts']));
        const edges = [edge('a.ts', 'b.ts'), edge('b.ts', 'a.ts'), edge('b.ts', 'c.ts')];

        assert.deepStrictEqual(nodeLists(findPaths('a.ts', 'c.ts', edges, nodesById, 5)), [['a.ts', 'b.ts', 'c.ts']]);
    });

    test('a directory start begins where it is last left, and a directory end stops on entering it', () => {
        const nodesById = indexNodes(buildTree('repo', ['ui/x.ts', 'ui/y.ts', 'host/z.ts', 'host/w.ts']));
        const edges = [edge('ui/x.ts', 'ui/y.ts'), edge('ui/y.ts', 'host/z.ts'), edge('host/z.ts', 'host/w.ts')];

        assert.deepStrictEqual(nodeLists(findPaths('ui', 'host', edges, nodesById, 5)), [['ui/y.ts', 'host/z.ts']]);
    });

    test('finds nothing past the step limit', () => {
        const nodesById = indexNodes(buildTree('repo', ['a.ts', 'b.ts', 'c.ts']));
        const edges = [edge('a.ts', 'b.ts'), edge('b.ts', 'c.ts')];

        assert.deepStrictEqual(findPaths('a.ts', 'c.ts', edges, nodesById, 1), []);
    });
});

suite('findReach', () => {
    test('gives each reached node its fewest steps, and the edges that get there that fast', () => {
        const { nodesById, edges } = diamond();

        const reach = findReach('a.ts', edges, nodesById, 3);

        assert.deepStrictEqual(Array.from(reach.distances.entries()), [['b.ts', 1], ['c.ts', 1], ['d.ts', 1]]);
        assert.deepStrictEqual(reach.edges.map(function toOf(e) { return e.to; }), ['b.ts', 'c.ts', 'd.ts']);
    });

    test('stops at the step limit and leaves out the start\'s own files', () => {
        const nodesById = indexNodes(buildTree('repo', ['ui/x.ts', 'ui/y.ts', 'host/z.ts', 'host/w.ts']));
        const edges = [edge('ui/x.ts', 'ui/y.ts'), edge('ui/y.ts', 'host/z.ts'), edge('host/z.ts', 'host/w.ts')];

        const reach = findReach('ui', edges, nodesById, 1);

        assert.deepStrictEqual(Array.from(reach.distances.entries()), [['host/z.ts', 1]]);
    });
});
