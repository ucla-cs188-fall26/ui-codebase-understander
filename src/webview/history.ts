import { VisibleEdge, nodeOfEnd } from '../layout/place';
import { showNode } from '../layout/state';
import { redraw, view } from './view';
import { centerOn } from './viewport';

// going back and forward through what's been selected, like a browser's back and forward: every box or arrow the
// selection moves to is noted, and back returns to the one before, opening the boxes around it so it can be seen.
// It lasts while the panel is open, and isn't saved

// how many selections are kept, like VS Code's own Go Back; past that, the oldest drops off
const HISTORY_LIMIT = 50;

// one selection: a box by its id, or an arrow by its ends and kind
type Entry = { kind: 'box'; id: string } | { kind: 'arrow'; edge: VisibleEdge };

const entries: Entry[] = [];
let index = -1;

/**
 * Notes the selection as it is now, if it's something new, so back can return to what came before. Called on every
 * redraw, so every way of selecting is noted in one place: clicking a box, an arrow, or a row in the sidebar. Nothing
 * selected, or the same as last time, notes nothing; and going back or forward doesn't note itself either, since the
 * selection is then already the entry it went to.
 */
export function noteSelection(): void {
    const entry = currentEntry();
    if (entry === undefined || (index >= 0 && sameEntry(entries[index], entry))) {
        showHistoryButtons();
        return;
    }

    // a new selection after going back drops what was ahead, like a browser
    entries.splice(index + 1);
    entries.push(entry);
    if (entries.length > HISTORY_LIMIT) {
        entries.shift();
    }
    index = entries.length - 1;
    showHistoryButtons();
}

/**
 * Greys out the back and forward buttons when there's nowhere to go. Called on every redraw, after the selection is
 * noted; the buttons aren't there in a flow's panel, which has a toolbar of its own.
 */
export function showHistoryButtons(): void {
    const back = document.getElementById('history-back') as HTMLButtonElement | null;
    const forward = document.getElementById('history-forward') as HTMLButtonElement | null;
    if (back !== null) {
        back.disabled = !canGoBack();
    }
    if (forward !== null) {
        forward.disabled = !canGoForward();
    }
}

/**
 * Goes back to the selection before this one, skipping any that no longer exist, like a box gone since the graph was
 * built again.
 */
export function goBack(): void {
    for (let i = index - 1; i >= 0; i--) {
        if (exists(entries[i])) {
            index = i;
            select(entries[i]);
            return;
        }
    }
}

/**
 * Goes forward again, after going back.
 */
export function goForward(): void {
    for (let i = index + 1; i < entries.length; i++) {
        if (exists(entries[i])) {
            index = i;
            select(entries[i]);
            return;
        }
    }
}

/**
 * Checks whether there's a selection to go back to.
 * @returns True if back would go somewhere.
 */
export function canGoBack(): boolean {
    return entries.slice(0, Math.max(index, 0)).some(exists);
}

/**
 * Checks whether there's a selection to go forward to.
 * @returns True if forward would go somewhere.
 */
export function canGoForward(): boolean {
    return entries.slice(index + 1).some(exists);
}

/**
 * Goes back or forward on Alt+Left and Alt+Right, the keys VS Code uses for the same thing in the editor.
 * @param event The browser's keyboard event.
 */
export function handleHistoryKeys(event: KeyboardEvent): void {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
    }
    if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goBack();
    } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        goForward();
    }
}

/**
 * Goes back or forward on the mouse's side buttons.
 * @param event The browser's mouse event.
 */
export function handleHistoryButtons(event: MouseEvent): void {
    // buttons 3 and 4 are the side buttons, back and forward
    if (event.button === 3) {
        event.preventDefault();
        goBack();
    } else if (event.button === 4) {
        event.preventDefault();
        goForward();
    }
}

/**
 * Reads the selection as an entry.
 * @returns The selected box or arrow, or undefined when nothing is selected.
 */
function currentEntry(): Entry | undefined {
    if (view.selectedEdge !== undefined) {
        return { kind: 'arrow', edge: view.selectedEdge };
    }
    if (view.selectedId !== undefined) {
        return { kind: 'box', id: view.selectedId };
    }
    return undefined;
}

/**
 * Checks whether two entries are the same selection.
 * @param a One entry.
 * @param b The other.
 * @returns True for the same box, or an arrow with the same ends and kind.
 */
function sameEntry(a: Entry, b: Entry): boolean {
    if (a.kind === 'box' && b.kind === 'box') {
        return a.id === b.id;
    }
    if (a.kind === 'arrow' && b.kind === 'arrow') {
        return a.edge.from === b.edge.from && a.edge.to === b.edge.to && a.edge.kind === b.edge.kind;
    }
    return false;
}

/**
 * Checks whether an entry can still be selected.
 * @param entry The entry.
 * @returns True if its box, or both ends of its arrow, are still in the graph.
 */
function exists(entry: Entry): boolean {
    const nodes = view.info?.nodesById;
    if (nodes === undefined) {
        return false;
    }
    if (entry.kind === 'box') {
        return nodes.has(entry.id);
    }
    return nodes.has(nodeOfEnd(entry.edge.from)) && nodes.has(nodeOfEnd(entry.edge.to));
}

/**
 * Selects an entry again: a box is shown, opening the boxes around it and turning to its page, then centered, the
 * same as jumping to it from the sidebar; an arrow is selected as it was.
 * @param entry The entry.
 */
function select(entry: Entry): void {
    if (entry.kind === 'box') {
        showNode(view.state, view.info!, entry.id);
        view.selectedId = entry.id;
        view.selectedEdge = undefined;
        redraw();
        centerOn(entry.id);
    } else {
        view.selectedEdge = entry.edge;
        view.selectedId = undefined;
        redraw();
    }
}
