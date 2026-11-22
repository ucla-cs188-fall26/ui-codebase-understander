import * as assert from 'assert';
import { buildTree } from '../graph/build';
import { buildExternalNodes, EXTERNAL_ID } from '../graph/external';
import { ROOT_ID } from '../graph/types';
import { DEFAULT_PLACEMENT, OUTSIDE_GAP, outsideRect, placementOf } from '../layout/outside';
import { placeBoxes } from '../layout/place';
import { buildGraphInfo, createLayoutState, moveOutside, openNode, resetLayout } from '../layout/state';

const repo = { x: 0, y: 0, width: 400, height: 300 };
const size = { width: 100, height: 50 };

// where External ends up when dropped with its top-left at a spot, and then drawn
function dropAt(x: number, y: number, around = repo) {
    const placement = placementOf({ x: x, y: y, width: size.width, height: size.height }, repo, true);
    return outsideRect(placement, around, size);
}

suite('the External box beside the repo\'s box', () => {
    test('starts right of the repo\'s box, level with its top', () => {
        assert.deepStrictEqual(outsideRect(undefined, repo, size), { x: 400 + OUTSIDE_GAP, y: 0, width: 100, height: 50 });
        assert.deepStrictEqual(outsideRect(DEFAULT_PLACEMENT, repo, size), outsideRect(undefined, repo, size));
    });

    test('stays exactly where it\'s dropped, on any side', () => {
        assert.deepStrictEqual(dropAt(450, 120), { x: 450, y: 120, width: 100, height: 50 });
        assert.deepStrictEqual(dropAt(-200, 20), { x: -200, y: 20, width: 100, height: 50 });
        assert.deepStrictEqual(dropAt(50, 380), { x: 50, y: 380, width: 100, height: 50 });
        assert.deepStrictEqual(dropAt(-150, -90), { x: -150, y: -90, width: 100, height: 50 });
    });

    test('keeps its gap as the repo\'s box grows, on whichever side it is', () => {
        const grown = { x: 0, y: 0, width: 600, height: 500 };

        // right of it, it moves right with its right edge; below, down with its bottom edge
        assert.deepStrictEqual(dropAt(450, 120, grown), { x: 650, y: 120, width: 100, height: 50 });
        assert.deepStrictEqual(dropAt(50, 380, grown), { x: 50, y: 580, width: 100, height: 50 });

        // left of it or above, the repo's box grows away from it, so it stays put
        assert.deepStrictEqual(dropAt(-200, 20, grown), { x: -200, y: 20, width: 100, height: 50 });
    });

    test('grows away from the repo\'s box when it\'s left of it or above, so neither runs into the other', () => {
        const placement = placementOf({ x: -200, y: -90, width: 100, height: 50 }, repo, true);
        const bigger = outsideRect(placement, repo, { width: 300, height: 200 });

        assert.strictEqual(bigger.x + bigger.width, -100);
        assert.strictEqual(bigger.y + bigger.height, -40);
    });

    test('is pushed off the repo\'s box to the nearest side when dropped on it', () => {
        // nearest the right edge
        assert.deepStrictEqual(dropAt(350, 100), { x: 400 + OUTSIDE_GAP, y: 100, width: 100, height: 50 });
        // nearest the top edge
        assert.deepStrictEqual(dropAt(150, 10), { x: 150, y: -50 - OUTSIDE_GAP, width: 100, height: 50 });
    });

    test('follows the mouse onto the repo\'s box while dragging, without being pushed', () => {
        const placement = placementOf({ x: 150, y: 100, width: 100, height: 50 }, repo, false);

        assert.deepStrictEqual(outsideRect(placement, repo, size), { x: 150, y: 100, width: 100, height: 50 });
    });
});

suite('the External box in the view', () => {
    // a repo with one file, which makes a request nothing in it handles
    function makeView() {
        const external = buildExternalNodes([{ file: 'a.ts', method: 'get', url: 'https://api.example.com/users', lines: { start: 1, end: 1 } }]);
        const info = buildGraphInfo({ nodes: buildTree('repo', ['a.ts']).concat(external.nodes), edges: external.edges });
        const state = createLayoutState();
        openNode(state, info, ROOT_ID);
        return { info: info, state: state };
    }

    test('is drawn beside the repo\'s box, not inside it', () => {
        const { info, state } = makeView();

        const rects = placeBoxes(state, info, { x: 0, y: 0 });
        const root = rects.get(ROOT_ID)!;
        const box = rects.get(EXTERNAL_ID)!;

        assert.strictEqual(box.x, root.x + root.width + OUTSIDE_GAP);
        assert.strictEqual(box.y, root.y);
        assert.ok(!info.childrenById.get(ROOT_ID)!.includes(EXTERNAL_ID));
    });

    test('opens inside its own box, and keeps where it was moved to', () => {
        const { info, state } = makeView();
        const before = placeBoxes(state, info, { x: 0, y: 0 });
        moveOutside(state, info, before.get(ROOT_ID)!, { x: 0, y: before.get(ROOT_ID)!.height + 60 }, true);
        openNode(state, info, EXTERNAL_ID);

        const rects = placeBoxes(state, info, { x: 0, y: 0 });
        const box = rects.get(EXTERNAL_ID)!;
        const inside = rects.get(EXTERNAL_ID + '/api.example.com/users')!;

        assert.strictEqual(box.y, rects.get(ROOT_ID)!.height + 60);
        assert.ok(inside.x > box.x && inside.y > box.y && inside.x + inside.width < box.x + box.width);
    });

    test('goes back beside the repo\'s box, closed, on Reset Layout', () => {
        const { info, state } = makeView();
        const root = placeBoxes(state, info, { x: 0, y: 0 }).get(ROOT_ID)!;
        moveOutside(state, info, root, { x: -300, y: 0 }, true);
        openNode(state, info, EXTERNAL_ID);

        resetLayout(state, info);

        assert.strictEqual(state.outside, undefined);
        assert.ok(!state.expanded.has(EXTERNAL_ID));
    });
});
