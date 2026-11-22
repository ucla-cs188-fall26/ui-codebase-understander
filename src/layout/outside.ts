import { Rect, Size } from './geometry';

// where the External box sits: outside the repo's box, on any side of it, at a gap the user chooses by dragging it.
// The repo's box only grows right and down, and External grows right and down too, so each direction is kept by the
// edges that face each other: right of the repo, External's left edge stays a gap past the repo's right edge; left of
// it, External's right edge stays a gap before the repo's left edge; and so on. However either box grows, they keep
// their gap and never run into each other

// which side of the repo's box External is on, in one direction: before it (left or above), after it (right or below),
// or alongside it, overlapping its span in that direction
export type Side = 'before' | 'after' | 'alongside';

// External's place, in each direction
export interface OutsidePlacement {
    horizontal: Side;
    x: number; // before or after: the gap between the facing edges; alongside: how far right of the repo's left edge
    vertical: Side;
    y: number; // before or after: the gap between the facing edges; alongside: how far below the repo's top edge
}

// the gap External keeps from the repo's box when it's pushed off it, and where it starts: right of it, level with its
// top
export const OUTSIDE_GAP = 40;
export const DEFAULT_PLACEMENT: OutsidePlacement = { horizontal: 'after', x: OUTSIDE_GAP, vertical: 'alongside', y: 0 };

/**
 * Works out where External is drawn.
 * @param placement Its place, or undefined for the default.
 * @param repo The repo's box, as drawn.
 * @param size External's size.
 * @returns External's rect, in the same coordinates as the repo's box.
 */
export function outsideRect(placement: OutsidePlacement | undefined, repo: Rect, size: Size): Rect {
    const place = placement ?? DEFAULT_PLACEMENT;
    return {
        x: along(place.horizontal, place.x, repo.x, repo.width, size.width),
        y: along(place.vertical, place.y, repo.y, repo.height, size.height),
        width: size.width,
        height: size.height,
    };
}

/**
 * Works out where External starts in one direction.
 * @param side Which side of the repo it's on.
 * @param amount The gap, or the offset alongside.
 * @param start Where the repo's box starts.
 * @param length How long the repo's box is.
 * @param ownLength How long External is.
 * @returns Where External starts.
 */
function along(side: Side, amount: number, start: number, length: number, ownLength: number): number {
    if (side === 'after') {
        return start + length + amount;
    }
    if (side === 'before') {
        return start - amount - ownLength;
    }
    return start + amount;
}

/**
 * Works out External's place from where it's drawn, as after a drag. Dropped on the repo's box, it's first pushed off
 * whichever side is nearest, to a gap from it, the way a dropped box pushes what it lands on.
 * @param rect Where External is drawn.
 * @param repo The repo's box, as drawn.
 * @param pushOff True to push it off the repo's box when they overlap, as on a drop; false while dragging, so it
 *   follows the mouse.
 * @returns Its place.
 */
export function placementOf(rect: Rect, repo: Rect, pushOff: boolean): OutsidePlacement {
    let x = rect.x;
    let y = rect.y;
    const overlaps = x < repo.x + repo.width && repo.x < x + rect.width && y < repo.y + repo.height && repo.y < y + rect.height;
    if (pushOff && overlaps) {
        // the nearest way out, of right, left, down and up
        const ways = [
            { dx: repo.x + repo.width + OUTSIDE_GAP - x, dy: 0 },
            { dx: repo.x - OUTSIDE_GAP - rect.width - x, dy: 0 },
            { dx: 0, dy: repo.y + repo.height + OUTSIDE_GAP - y },
            { dx: 0, dy: repo.y - OUTSIDE_GAP - rect.height - y },
        ];
        let best = ways[0];
        for (const way of ways) {
            if (Math.abs(way.dx) + Math.abs(way.dy) < Math.abs(best.dx) + Math.abs(best.dy)) {
                best = way;
            }
        }
        x += best.dx;
        y += best.dy;
    }

    const horizontal = sideOf(x, rect.width, repo.x, repo.width);
    const vertical = sideOf(y, rect.height, repo.y, repo.height);
    return {
        horizontal: horizontal,
        x: amountFor(horizontal, x, rect.width, repo.x, repo.width),
        vertical: vertical,
        y: amountFor(vertical, y, rect.height, repo.y, repo.height),
    };
}

/**
 * Finds which side of the repo's box External is on, in one direction.
 * @param start Where External starts.
 * @param length How long External is.
 * @param repoStart Where the repo's box starts.
 * @param repoLength How long the repo's box is.
 * @returns after if it starts past the repo's far edge, before if it ends before its near edge, otherwise alongside.
 */
function sideOf(start: number, length: number, repoStart: number, repoLength: number): Side {
    if (start >= repoStart + repoLength) {
        return 'after';
    }
    if (start + length <= repoStart) {
        return 'before';
    }
    return 'alongside';
}

/**
 * Finds the gap between facing edges, or the offset alongside, in one direction.
 * @param side Which side External is on.
 * @param start Where External starts.
 * @param length How long External is.
 * @param repoStart Where the repo's box starts.
 * @param repoLength How long the repo's box is.
 * @returns The amount outsideRect reads back.
 */
function amountFor(side: Side, start: number, length: number, repoStart: number, repoLength: number): number {
    if (side === 'after') {
        return start - (repoStart + repoLength);
    }
    if (side === 'before') {
        return repoStart - (start + length);
    }
    return start - repoStart;
}
