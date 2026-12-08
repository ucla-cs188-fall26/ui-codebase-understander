import { findPaths, findReach, FlowPath } from '../analysis/traverse';
import { Edge, ROOT_ID } from '../graph/types';
import { showNodes } from '../layout/state';
import { SavedEdge, SavedFlow } from '../messages';
import { makeElement, makeIconButton, makePopupHeading } from './dom';
import { makeCloseIcon, makeSwapIcon } from './icons';
import { handleConnectionClick } from './jump';
import { redraw, shownKinds, view, vscode } from './view';
import { fitBoxes } from './viewport';

// the flow tool in the toolbar: find the paths between two boxes, or everything one box reaches, and show one on the
// graph

// the step limit's default and its highest
const DEFAULT_STEPS = 4;
const MAX_STEPS = 10;

// the paths the last Between search found, listed in the popup
let foundPaths: FlowPath[] = [];

// the flows the user saved, oldest first, stored by the extension for this workspace
let savedFlows: SavedFlow[] = [];

// a name for the flow shown now, used when it's saved
let shownName = '';

// whether Results lists something from a search, rather than the hint
let hasResults = false;

/**
 * Fills the Flows popup: a header with the mode, the start and end with a swap button between them, the step limit
 * and Find, then the Results and Saved sections.
 * @param popup The popup, from drawToolbar.
 */
export function fillFlowsPopup(popup: HTMLElement): void {
    popup.classList.add('flows-popup');

    // the title, with the mode beside it
    const header = makeElement('div', 'flow-header');
    header.appendChild(makePopupHeading('Flows'));
    const modes = makeElement('div', 'segmented');
    for (const option of [{ mode: 'between', name: 'Between' }, { mode: 'reach', name: 'Reaches' }]) {
        const button = makeElement('button', 'segment flow-mode', option.name);
        button.dataset.mode = option.mode;
        button.addEventListener('click', handleModeClick);
        modes.appendChild(button);
    }
    header.appendChild(modes);
    popup.appendChild(header);

    // the start and end with a swap between them, then the step limit with Find
    const form = makeElement('div', 'flow-form');
    form.appendChild(makeEndRow('start', 'From'));
    const swapRow = makeElement('div', 'flow-swap-row');
    swapRow.id = 'flow-swap-row';
    const swap = makeIconButton(makeSwapIcon(), 'Swap From and To', handleSwapClick);
    swap.id = 'flow-swap';
    swapRow.appendChild(swap);
    form.appendChild(swapRow);
    form.appendChild(makeEndRow('end', 'To'));

    const stepsRow = makeElement('div', 'flow-row');
    stepsRow.appendChild(makeElement('span', 'flow-label', 'Steps'));
    const stepsControl = makeElement('div', 'flow-steps-control');
    const stepsInput = document.createElement('input');
    stepsInput.id = 'flow-steps';
    stepsInput.type = 'number';
    stepsInput.min = '1';
    stepsInput.max = String(MAX_STEPS);
    stepsInput.value = String(DEFAULT_STEPS);
    stepsInput.title = 'Max arrows per flow';
    stepsInput.addEventListener('keydown', handleStepsKeydown);
    stepsControl.appendChild(stepsInput);
    const find = makeElement('button', 'text-button primary-button', 'Find');
    find.id = 'flow-find';
    find.addEventListener('click', handleFindClick);
    stepsControl.appendChild(find);
    stepsRow.appendChild(stepsControl);
    form.appendChild(stepsRow);
    popup.appendChild(form);

    // what the last search found, with Save and Clear acting on it
    const save = makeElement('button', 'link-button', 'Save');
    save.id = 'flow-save';
    save.title = 'Save this flow';
    save.addEventListener('click', handleSaveClick);
    const clear = makeElement('button', 'link-button', 'Clear');
    clear.id = 'flow-clear';
    clear.title = 'Clear the results and highlight';
    clear.addEventListener('click', handleClearClick);
    const results = makeSection('Results', [save, clear]);
    results.list.id = 'flow-found';
    popup.appendChild(results.section);

    const saved = makeSection('Saved', []);
    saved.list.id = 'flow-saved';
    popup.appendChild(saved.section);

    showFlowControls();
    showResultsHint();
    showSavedFlows();
}

/**
 * Makes the row for a flow's start or end: its label, then a field showing the picked box. Clicking the field picks
 * a box; its x clears it.
 * @param end Which end: 'start' or 'end'.
 * @param label The label.
 * @returns The row.
 */
function makeEndRow(end: string, label: string): HTMLElement {
    const row = makeElement('div', 'flow-row');
    row.id = 'flow-' + end + '-row';
    row.appendChild(makeElement('span', 'flow-label', label));
    const field = makeElement('div', 'flow-field');
    const pick = makeElement('button', 'flow-field-pick');
    pick.id = 'flow-' + end + '-pick';
    pick.dataset.end = end;
    pick.addEventListener('click', handlePickClick);
    field.appendChild(pick);
    const clear = makeIconButton(makeCloseIcon(), 'Clear ' + label, handleEndClearClick);
    clear.id = 'flow-' + end + '-clear';
    clear.dataset.end = end;
    field.appendChild(clear);
    row.appendChild(field);
    return row;
}

/**
 * Makes a section of the popup below a thin line: a small uppercase title with any actions beside it, then a list.
 * @param title The title.
 * @param actions Buttons for the title's right end.
 * @returns The section, and the list to fill.
 */
function makeSection(title: string, actions: HTMLElement[]): { section: HTMLElement; list: HTMLElement } {
    const section = makeElement('div', 'flow-section');
    const head = makeElement('div', 'flow-section-head');
    head.appendChild(makeElement('span', 'flow-section-title', title));
    for (const action of actions) {
        head.appendChild(action);
    }
    section.appendChild(head);
    const list = makeElement('div', 'flow-results');
    section.appendChild(list);
    return { section: section, list: list };
}

/**
 * Shows the popup's current settings: the pressed mode, the picked boxes, which end is being picked, and which
 * buttons can be used.
 */
function showFlowControls(): void {
    for (const button of document.querySelectorAll<HTMLElement>('.flow-mode')) {
        button.setAttribute('aria-pressed', String(button.dataset.mode === view.flowMode));
    }
    const between = view.flowMode === 'between';
    document.getElementById('flow-end-row')!.style.display = between ? '' : 'none';
    document.getElementById('flow-swap-row')!.style.display = between ? '' : 'none';
    showEndField('start', view.flowStart);
    showEndField('end', view.flowEnd);
    const ready = view.flowStart !== undefined && (!between || view.flowEnd !== undefined);
    (document.getElementById('flow-find') as HTMLButtonElement).disabled = !ready;
    const save = document.getElementById('flow-save') as HTMLButtonElement;
    const alreadySaved = isShownFlowSaved();
    save.disabled = view.shownFlow === undefined || alreadySaved;
    save.title = alreadySaved ? 'Already saved' : 'Save this flow';
    (document.getElementById('flow-clear') as HTMLButtonElement).disabled = !hasResults && view.shownFlow === undefined;
    (document.getElementById('flow-swap') as HTMLButtonElement).disabled = view.flowStart === undefined && view.flowEnd === undefined;

    // a saved flow stays marked while it's the one on the graph
    const shownKey = view.shownFlow === undefined ? undefined : flowKey(Array.from(view.shownFlow.badges.entries()), view.shownFlow.edges);
    for (const button of document.querySelectorAll<HTMLElement>('#flow-saved .flow-result')) {
        const saved = savedFlows[Number(button.dataset.index)];
        button.setAttribute('aria-pressed', String(shownKey !== undefined && flowKey(saved.badges, saved.edges) === shownKey));
    }
}

/**
 * Shows a start or end field: the picked box's name, a prompt while picking, or a placeholder.
 * @param end Which end: 'start' or 'end'.
 * @param id The picked box, if any.
 */
function showEndField(end: string, id: string | undefined): void {
    const pick = document.getElementById('flow-' + end + '-pick')!;
    const node = id === undefined ? undefined : view.info?.nodesById.get(id);
    const isPicking = view.flowPicking === end;
    if (isPicking) {
        pick.textContent = 'Click a box on the graph…';
    } else if (node === undefined) {
        pick.textContent = 'Click to pick a box';
    } else {
        pick.textContent = node.name;
    }
    pick.title = node === undefined ? '' : node.path;
    pick.classList.toggle('empty', isPicking || node === undefined);
    pick.parentElement!.classList.toggle('picking', isPicking);
    document.getElementById('flow-' + end + '-clear')!.style.display = node !== undefined && !isPicking ? '' : 'none';
}

/**
 * Clears a flow's start or end.
 * @param event The browser's mouse event, on a field's x.
 */
function handleEndClearClick(event: MouseEvent): void {
    if ((event.currentTarget as HTMLElement).dataset.end === 'start') {
        view.flowStart = undefined;
    } else {
        view.flowEnd = undefined;
    }
    showFlowControls();
}

/**
 * Empties Results, showing the gray hint in place of a search's flows.
 */
function showResultsHint(): void {
    foundPaths = [];
    hasResults = false;
    document.getElementById('flow-found')!.replaceChildren(makeElement('div', 'flow-hint', 'No flow generated'));
}

/**
 * Switches between finding paths between two boxes and finding what one box reaches.
 * @param event The browser's mouse event, on a mode button.
 */
function handleModeClick(event: MouseEvent): void {
    const mode = (event.currentTarget as HTMLElement).dataset.mode as 'between' | 'reach';
    if (mode === view.flowMode) {
        return;
    }
    view.flowMode = mode;

    // the results came from the other mode, so they go, the same as Clear
    if (hasResults || view.shownFlow !== undefined) {
        handleClearClick();
    } else {
        showFlowControls();
    }
}

/**
 * Starts picking a flow's start or end, so the next box clicked is picked instead of selected; clicking the same
 * field again stops.
 * @param event The browser's mouse event, on a start or end field.
 */
function handlePickClick(event: MouseEvent): void {
    const end = (event.currentTarget as HTMLElement).dataset.end as 'start' | 'end';
    view.flowPicking = view.flowPicking === end ? undefined : end;
    document.body.classList.toggle('picking', view.flowPicking !== undefined);
    showFlowControls();
}

/**
 * Picks the clicked box as the flow's start or end, whichever is being picked. Called by the click handler while
 * picking.
 * @param id The clicked box, or undefined for empty space, which just stops picking.
 */
export function pickFlowEnd(id: string | undefined): void {
    if (id !== undefined && id !== ROOT_ID) {
        if (view.flowPicking === 'start') {
            view.flowStart = id;
        } else {
            view.flowEnd = id;
        }
    }
    cancelFlowPick();
}

/**
 * Fills From with the selected box when the popup opens, so a flow can start from what's being looked at; not while
 * a flow is shown, since From then belongs to it.
 */
export function prefillFlowStart(): void {
    if (view.shownFlow === undefined && view.selectedId !== undefined && view.selectedId !== ROOT_ID) {
        view.flowStart = view.selectedId;
        showFlowControls();
    }
}

/**
 * Stops picking, if a start or end was being picked.
 */
export function cancelFlowPick(): void {
    if (view.flowPicking === undefined) {
        return;
    }
    view.flowPicking = undefined;
    document.body.classList.remove('picking');
    showFlowControls();
}

/**
 * Reads the step limit, rounded and kept between 1 and MAX_STEPS, and shows the corrected value.
 * @returns The limit.
 */
function readSteps(): number {
    const input = document.getElementById('flow-steps') as HTMLInputElement;
    let steps = Math.round(Number(input.value));
    if (!Number.isFinite(steps) || steps < 1) {
        steps = 1;
    }
    steps = Math.min(steps, MAX_STEPS);
    input.value = String(steps);
    return steps;
}

/**
 * Runs Find when Enter is pressed in the step limit, if Find can run.
 * @param event The browser's keyboard event.
 */
function handleStepsKeydown(event: KeyboardEvent): void {
    const find = document.getElementById('flow-find') as HTMLButtonElement;
    if (event.key === 'Enter' && !find.disabled) {
        handleFindClick();
    }
}

/**
 * Runs the search with the popup's settings, along the kinds of arrows shown, and lists what it finds. The first
 * result shows on the graph right away.
 */
function handleFindClick(): void {
    const info = view.info;
    if (info === undefined || view.flowStart === undefined) {
        return;
    }
    const steps = readSteps();
    const kinds = shownKinds();
    const edges = info.edges.filter(function isShown(edge: Edge): boolean {
        return kinds.has(edge.kind);
    });
    const results = document.getElementById('flow-found')!;
    results.replaceChildren();
    hasResults = true;

    if (view.flowMode === 'reach') {
        showReachResults(results, edges, steps);
        return;
    }
    foundPaths = findPaths(view.flowStart, view.flowEnd!, edges, info.nodesById, steps);
    if (foundPaths.length === 0) {
        showNoFlow(results, edges, steps);
    } else {
        showFoundFlows(results);
    }
}

/**
 * Shows what a Reaches search found: a summary, the boxes reached at each step, and all of them on the graph.
 * @param results The Results list, empty.
 * @param edges The edges searched along.
 * @param steps The step limit.
 */
function showReachResults(results: HTMLElement, edges: Edge[], steps: number): void {
    const start = view.flowStart!;
    const reach = findReach(start, edges, view.info!.nodesById, steps);
    results.appendChild(makeElement('div', 'flow-summary', 'Reaches ' + reach.distances.size + ' boxes within ' + stepsText(steps)));
    showReachedSteps(results, reach.distances);
    const badges = new Map<string, number>([[start, 0]]);
    for (const [id, distance] of reach.distances) {
        badges.set(id, distance);
    }
    showFlow(badges, reach.edges, 'From ' + nameOf(start) + ', ' + stepsText(steps));
}

/**
 * Says a Between search found nothing, and how to find something: swap the ends if flows go the other way, or else
 * search further.
 * @param results The Results list, empty.
 * @param edges The edges searched along.
 * @param steps The step limit.
 */
function showNoFlow(results: HTMLElement, edges: Edge[], steps: number): void {
    const start = view.flowStart!;
    const end = view.flowEnd!;
    results.appendChild(makeElement('div', 'flow-none', 'No flow from ' + nameOf(start) + ' to ' + nameOf(end) + ' within ' + stepsText(steps) + '.'));

    // arrows only go one way (an import points from the importing file), so the other way round may have paths
    const reversed = findPaths(end, start, edges, view.info!.nodesById, steps, 1);
    if (reversed.length > 0) {
        const hint = makeElement('div', 'flow-hint', 'Flows found the other way. ');
        const swap = makeElement('button', 'link-button', 'Swap');
        swap.addEventListener('click', handleSwapAndFindClick);
        hint.appendChild(swap);
        results.appendChild(hint);
    } else {
        results.appendChild(makeElement('div', 'flow-hint', 'Try more steps or more arrow types.'));
    }
    view.shownFlow = undefined;
    redraw();
    showFlowControls();
}

/**
 * Lists the flows a Between search found, one per line, and shows the first on the graph.
 * @param results The Results list, empty.
 */
function showFoundFlows(results: HTMLElement): void {
    for (let i = 0; i < foundPaths.length; i++) {
        const button = makeElement('button', 'flow-result');
        button.appendChild(makeElement('span', 'flow-result-number', String(i + 1)));
        button.appendChild(makeElement('span', 'flow-result-text', foundPaths[i].nodes.map(nameOf).join(' → ')));
        button.title = foundPaths[i].nodes.join('\n');
        button.dataset.index = String(i);
        button.addEventListener('click', handleResultClick);
        results.appendChild(button);
    }
    showPath(0);
}

/**
 * Lists the boxes a Reaches search found, one row per step: the step's number, then each box first reached at that
 * step. Clicking a box selects it and brings it into view.
 * @param results The Results list.
 * @param distances Each reached box and its fewest steps, from findReach, nearest first.
 */
function showReachedSteps(results: HTMLElement, distances: Map<string, number>): void {
    const byStep = new Map<number, string[]>();
    for (const [id, step] of distances) {
        const ids = byStep.get(step) ?? [];
        ids.push(id);
        byStep.set(step, ids);
    }
    for (const [step, ids] of byStep) {
        const row = makeElement('div', 'flow-step-row');
        row.appendChild(makeElement('span', 'flow-result-number', String(step)));
        const boxes = makeElement('div', 'flow-step-boxes');
        for (const id of ids) {
            const box = makeElement('button', 'flow-box-link', nameOf(id));
            box.dataset.id = id;
            box.title = view.info?.nodesById.get(id)?.path ?? id;
            box.addEventListener('click', handleConnectionClick);
            boxes.appendChild(box);
        }
        row.appendChild(boxes);
        results.appendChild(row);
    }
}

/**
 * Shows the clicked path on the graph.
 * @param event The browser's mouse event, on a result.
 */
function handleResultClick(event: MouseEvent): void {
    showPath(Number((event.currentTarget as HTMLElement).dataset.index));
}

/**
 * Swaps the flow's start and end.
 */
function handleSwapClick(): void {
    const start = view.flowStart;
    view.flowStart = view.flowEnd;
    view.flowEnd = start;
    showFlowControls();
}

/**
 * Swaps the flow's start and end, then searches again, for the Swap link after a search found nothing.
 */
function handleSwapAndFindClick(): void {
    handleSwapClick();
    handleFindClick();
}

/**
 * Shows one found path on the graph, numbering its nodes from 1, and marks it in the list.
 * @param index Its place in foundPaths.
 */
function showPath(index: number): void {
    const path = foundPaths[index];
    const badges = new Map<string, number>();
    for (let i = 0; i < path.nodes.length; i++) {
        badges.set(path.nodes[i], i + 1);
    }
    for (const button of document.querySelectorAll<HTMLElement>('#flow-found .flow-result')) {
        button.setAttribute('aria-pressed', String(button.dataset.index === String(index)));
    }
    showFlow(badges, path.edges, nameOf(view.flowStart!) + ' → ' + nameOf(view.flowEnd!) + ', flow ' + (index + 1));
}

/**
 * Finds a node's name, for the popup's lists.
 * @param id The node.
 * @returns Its name, or its id if the graph no longer has it.
 */
function nameOf(id: string): string {
    return view.info?.nodesById.get(id)?.name ?? id;
}

/**
 * Writes a step count, like "1 step" or "4 steps".
 * @param steps The count.
 * @returns The words.
 */
function stepsText(steps: number): string {
    return steps === 1 ? '1 step' : steps + ' steps';
}

/**
 * Highlights a flow on the graph, opening the boxes around each of its nodes so each has a box.
 * @param badges Each node in the flow, with the number its badge shows.
 * @param edges The flow's edges.
 * @param name What to call it if it's saved.
 */
function showFlow(badges: Map<string, number>, edges: Edge[], name: string): void {
    view.shownFlow = { badges: badges, edges: edges };
    shownName = name;
    showNodes(view.state, view.info!, Array.from(badges.keys()));
    redraw();
    fitBoxes(Array.from(badges.keys()));
    showFlowControls();
}

/**
 * Takes the flow off the graph and empties the results.
 */
function handleClearClick(): void {
    view.shownFlow = undefined;
    showResultsHint();

    // close the folders the flow opened, the same way a jump closes the last jump's, keeping the selected box in view
    if (view.info !== undefined) {
        showNodes(view.state, view.info, view.selectedId === undefined ? [] : [view.selectedId]);
    }
    redraw();
    showFlowControls();
}

/**
 * Saves the flow shown now, at the end of the saved list.
 */
function handleSaveClick(): void {
    if (view.shownFlow === undefined) {
        return;
    }
    const edges = view.shownFlow.edges.map(function toSaved(edge: Edge): SavedEdge {
        return { from: edge.from, to: edge.to, kind: edge.kind };
    });
    savedFlows.push({ name: shownName, badges: Array.from(view.shownFlow.badges.entries()), edges: edges });
    storeSavedFlows();
}

/**
 * Takes in the flows saved for this workspace, when the graph arrives.
 * @param flows The saved flows.
 */
export function setSavedFlows(flows: SavedFlow[]): void {
    savedFlows = flows;
    showSavedFlows();
}

/**
 * Sends the saved flows to the extension to store, and lists them again.
 */
function storeSavedFlows(): void {
    vscode.postMessage({ type: 'saveFlows', flows: savedFlows });
    showSavedFlows();
}

/**
 * Checks whether the flow shown now is already in the saved list, with the same steps and edges.
 * @returns True if it is; false if it isn't or nothing is shown.
 */
function isShownFlowSaved(): boolean {
    if (view.shownFlow === undefined) {
        return false;
    }
    const key = flowKey(Array.from(view.shownFlow.badges.entries()), view.shownFlow.edges);
    return savedFlows.some(function isSame(saved: SavedFlow): boolean {
        return flowKey(saved.badges, saved.edges) === key;
    });
}

/**
 * Writes a flow's steps and edges as text that's the same whatever order they're in, so two flows can be compared.
 * @param badges Each step and its badge number.
 * @param edges The edges.
 * @returns The text.
 */
function flowKey(badges: [string, number][], edges: SavedEdge[]): string {
    const steps = badges.map(function stepText(badge: [string, number]): string {
        return badge[0] + ' ' + badge[1];
    });
    const links = edges.map(function edgeText(edge: SavedEdge): string {
        return edge.from + ' ' + edge.to + ' ' + edge.kind;
    });
    return steps.sort().join('\n') + '\n\n' + links.sort().join('\n');
}

/**
 * Lists the saved flows in the popup, each with a button to delete it.
 */
function showSavedFlows(): void {
    const list = document.getElementById('flow-saved');
    if (list === null) {
        return;
    }
    list.replaceChildren();
    if (savedFlows.length === 0) {
        list.appendChild(makeElement('div', 'flow-hint', 'No flows saved'));
    }
    for (let i = 0; i < savedFlows.length; i++) {
        const row = makeElement('div', 'flow-saved-row');
        const open = makeElement('button', 'flow-result', savedFlows[i].name);
        open.dataset.index = String(i);
        open.addEventListener('click', handleSavedClick);
        row.appendChild(open);
        const remove = makeIconButton(makeCloseIcon(), 'Delete', handleDeleteClick);
        remove.classList.add('flow-delete');
        remove.dataset.index = String(i);
        row.appendChild(remove);
        list.appendChild(row);
    }
    if (document.getElementById('flow-find') !== null) {
        showFlowControls();
    }
}

/**
 * Shows a saved flow on the graph, matched to the graph as it is now: steps and edges that no longer exist are left
 * out.
 * @param event The browser's mouse event, on a saved flow.
 */
function handleSavedClick(event: MouseEvent): void {
    const info = view.info;
    if (info === undefined) {
        return;
    }
    const saved = savedFlows[Number((event.currentTarget as HTMLElement).dataset.index)];
    const badges = new Map<string, number>();
    for (const [id, step] of saved.badges) {
        if (info.nodesById.has(id)) {
            badges.set(id, step);
        }
    }
    if (badges.size === 0) {
        return;
    }
    const edges: Edge[] = [];
    for (const wanted of saved.edges) {
        const found = info.edges.find(function matches(edge: Edge): boolean {
            return edge.from === wanted.from && edge.to === wanted.to && edge.kind === wanted.kind;
        });
        if (found !== undefined) {
            edges.push(found);
        }
    }

    // the last search's results don't belong to this flow, so Results goes back to empty
    showResultsHint();
    showFlow(badges, edges, saved.name);
}

/**
 * Deletes a saved flow.
 * @param event The browser's mouse event, on a delete button.
 */
function handleDeleteClick(event: MouseEvent): void {
    savedFlows.splice(Number((event.currentTarget as HTMLElement).dataset.index), 1);
    storeSavedFlows();
}
