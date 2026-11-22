import { connections, isInside } from '../analysis/edges';
import { getLineage } from '../analysis/lookups';
import { EXTERNAL_ID } from '../graph/external';
import { Edge, EdgeKind, NodeKind, ROOT_ID } from '../graph/types';
import { Place } from '../messages';
import { groupInside, groupLinks, LinkGroup, nodeOfEnd } from '../layout/place';
import { resetNode, showNode } from '../layout/state';
import { kindWords } from './arrowElements';
import { makeElement, makeTextButton } from './dom';
import { makeCloseIcon, makeFileIcon, makeFolderIcon, makeOpenIcon, makeResetIcon } from './icons';
import { redraw, shownKinds, view, vscode } from './view';
import { centerOn } from './viewport';

// the sidebar: the selected box's or arrow's details, and the lists of what it connects to

// how the sidebar talks about each kind of link: a box's two lists of what it links to, what each list means, and
// what the files at an arrow's two ends are doing
interface KindSidebar {
    outgoing: string;
    outgoingHint: string;
    incoming: string;
    incomingHint: string;
    fromHint: string;
    toHint: string;
}
const KIND_SIDEBAR: Record<EdgeKind, KindSidebar> = {
    import: {
        outgoing: 'Imports',
        outgoingHint: 'What this depends on, by importing it',
        incoming: 'Imported by',
        incomingHint: 'What depends on this, by importing it',
        fromHint: 'Where the arrow starts: what does the importing',
        toHint: 'What the arrow points at: what gets imported',
    },
    event: {
        outgoing: 'Sends events to',
        outgoingHint: 'What listens for the events this emits',
        incoming: 'Gets events from',
        incomingHint: 'What emits the events this listens for',
        fromHint: 'Where the arrow starts: what emits',
        toHint: 'What the arrow points at: what listens',
    },
    message: {
        outgoing: 'Sends messages to',
        outgoingHint: 'What handles the messages this posts',
        incoming: 'Gets messages from',
        incomingHint: 'What posts the messages this handles',
        fromHint: 'Where the arrow starts: what posts',
        toHint: 'What the arrow points at: what handles it',
    },
    request: {
        outgoing: 'Sends requests to',
        outgoingHint: 'What handles the web requests this makes',
        incoming: 'Gets requests from',
        incomingHint: 'What makes the web requests this handles',
        fromHint: 'Where the arrow starts: what makes the request',
        toHint: 'What the arrow points at: what handles it',
    },
    flow: {
        outgoing: 'Leads to',
        outgoingHint: 'The steps after this one',
        incoming: 'Comes from',
        incomingHint: 'The steps before this one',
        fromHint: 'Where the arrow starts',
        toHint: 'What the arrow points at',
    },
};

/**
 * Shows the selected node's details in the sidebar, or hides the sidebar when nothing is selected.
 */
export function drawSidebar(): void {
    const sidebar = document.getElementById('sidebar')!;
    if (view.info === undefined || (view.selectedId === undefined && view.selectedEdge === undefined)) {
        sidebar.classList.remove('visible');
        return;
    }
    if (view.selectedEdge !== undefined) {
        drawEdgeSidebar(sidebar, view.selectedEdge);
        return;
    }

    const node = view.info.nodesById.get(view.selectedId!)!;
    sidebar.replaceChildren();

    // rows opened in the lists belong to the box they were opened for
    if (openLinkRowsFor !== view.selectedId) {
        openLinkRows.clear();
        openLinkRowsFor = view.selectedId;
    }

    addSidebarHeader(sidebar, document.createTextNode(node.name));

    // what you can do with this node, before the details you read
    const actions = makeElement('div', 'sidebar-actions');

    // short labels so both buttons fit on one line; the tooltip says it in full. What's outside the folder can't be
    // opened in the editor or shown in the Explorer
    const isOutside = node.kind === 'external';
    if (!isOutside) {
        const open = makeOpenButton(node.path, node.kind, node.kind === 'file' ? 'Open' : 'Show');
        actions.appendChild(open);
    }

    // a directory resets everything inside it; a box with nothing inside, like a file, only has its size to reset
    const isLeaf = node.childCount === 0;
    const reset = makeTextButton(makeResetIcon(), isLeaf ? 'Reset size' : 'Reset layout');
    reset.title = isLeaf ? 'Put this box back to its default size' : 'Reset everything inside this box';
    reset.addEventListener('click', handleResetClick);
    actions.appendChild(reset);

    sidebar.appendChild(actions);

    // where it is: its path in the folder, or for what's outside, the URL it stands for
    const pathRow = addDetail(sidebar, isOutside ? 'Where' : 'Path', node.path);
    pathRow.querySelector('.sidebar-value')!.replaceChildren(pathWithBreaks(node.path));

    // the same small arrow as the import lists, as a second way to open it right where you're reading
    if (!isOutside) {
        pathRow.appendChild(makeOpenButton(node.path, node.kind));
    }
    addDetail(sidebar, 'Kind', node.kind);
    if (node.childCount > 0) {
        addDetail(sidebar, 'Children', String(node.childCount));
    }
    if (!isOutside) {
        const imported = addDetail(sidebar, 'Times imported', String(view.info.indegrees.get(view.selectedId!)));

        // its proof: every line outside this box that imports something in it
        const importLines = importPlacesInto(view.selectedId!);
        if (importLines.length > 0) {
            imported.appendChild(makePlacesButton(importLines, 'import'));
        }
    }

    // a pair of lists for each kind that shows as arrows, for every box, with "None" where a box has none, so the lists
    // stay in the same places from box to box. Kinds the repo lacks, or the user turned off, aren't listed
    for (const kind of shownKinds()) {
        addKindLists(sidebar, view.selectedId!, kind);
    }

    sidebar.classList.add('visible');
}

/**
 * Adds a box's two lists for one kind of link: what it links to, and what links to it, like "Imports" and "Imported
 * by".
 * @param sidebar The sidebar element.
 * @param boxId The selected box.
 * @param kind The kind of link.
 */
function addKindLists(sidebar: HTMLElement, boxId: string, kind: EdgeKind): void {
    const info = view.info!;
    const edges: Edge[] = [];
    for (const edge of info.edges) {
        if (edge.kind === kind) {
            edges.push(edge);
        }
    }

    const linked = connections(boxId, edges, info.nodesById);

    // a row's button shows the proof of what the row says: the lines its links are written on, in whichever file they
    // are. Under the first list, like "Imports", that's in this box; under the second, like "Imported by", in the row's
    // file or folder
    const outgoingPlaces = new Map<string, Place[]>();
    const incomingPlaces = new Map<string, Place[]>();
    for (const edge of edges) {
        if (edge.lines === undefined) {
            continue;
        }
        const fromInside = isInside(edge.from, boxId, info.nodesById);
        const toInside = isInside(edge.to, boxId, info.nodesById);
        const place = { path: edge.from, lines: edge.lines };
        if (fromInside && !toInside) {
            addPlaceUpTo(outgoingPlaces, edge.to, ROOT_ID, place);
        }
        if (toInside && !fromInside) {
            addPlaceUpTo(incomingPlaces, edge.from, ROOT_ID, place);
        }
    }

    const words = KIND_SIDEBAR[kind];
    addConnectionList(sidebar, words.outgoing, groupLinks(boxId, linked.outgoing, info, view.arrowDepth), {
        hint: words.outgoingHint,
        places: outgoingPlaces,
        kind: kind,
    });
    addConnectionList(sidebar, words.incoming, groupLinks(boxId, linked.incoming, info, view.arrowDepth), {
        hint: words.incomingHint,
        places: incomingPlaces,
        kind: kind,
    });
}

/**
 * Shows the selected arrow in the sidebar: its two ends, its kind and how many links it stands for, then the files at
 * each end, grouped by the folders inside each end's box and opening like the box sidebar's lists.
 * @param sidebar The sidebar element.
 * @param selected The arrow's edge.
 */
function drawEdgeSidebar(sidebar: HTMLElement, selected: Edge): void {
    sidebar.replaceChildren();

    // rows opened in the lists stay open while this arrow is selected
    const arrowKey = selected.from + '\n\n' + selected.to + '\n\n' + selected.kind;
    if (openLinkRowsFor !== arrowKey) {
        openLinkRows.clear();
        openLinkRowsFor = arrowKey;
    }

    // the arrow as last drawn carries every link it stands for, grouped the same way
    let represented: Edge[] = [];
    for (const arrow of view.lastEdges) {
        if (arrow.from === selected.from && arrow.to === selected.to && arrow.kind === selected.kind) {
            represented = arrow.edges;
        }
    }

    // how many links come from each file on one end, and go to each file on the other
    const fromCounts = new Map<string, number>();
    const toCounts = new Map<string, number>();
    for (const edge of represented) {
        fromCounts.set(edge.from, (fromCounts.get(edge.from) ?? 0) + 1);
        toCounts.set(edge.to, (toCounts.get(edge.to) ?? 0) + 1);
    }

    // the code that makes the arrow is the lines its links are written on, so every row's button shows the lines
    // behind that part of it: under From, the lines in that file or folder; under To, the lines that reach it
    const fromBox = nodeOfEnd(selected.from);
    const toBox = nodeOfEnd(selected.to);
    const fromPlaces = new Map<string, Place[]>();
    const toPlaces = new Map<string, Place[]>();
    for (const edge of represented) {
        if (edge.lines !== undefined) {
            const place = { path: edge.from, lines: edge.lines };
            addPlaceUpTo(fromPlaces, edge.from, fromBox, place);
            addPlaceUpTo(toPlaces, edge.to, toBox, place);
        }
    }

    // the header: the two ends
    const title = document.createDocumentFragment();
    title.appendChild(makeEndLabel(selected.from, endName(selected.from)));
    title.appendChild(document.createTextNode(' → '));
    title.appendChild(makeEndLabel(selected.to, endName(selected.to)));
    addSidebarHeader(sidebar, title);

    // the same label and value rows as a box's sidebar; the ends' values are filled in after, since a hidden end is
    // styled
    addDetail(sidebar, 'From', '').querySelector('.sidebar-value')!.appendChild(makeEndLabel(selected.from, endPath(selected.from)));
    addDetail(sidebar, 'To', '').querySelector('.sidebar-value')!.appendChild(makeEndLabel(selected.to, endPath(selected.to)));
    addDetail(sidebar, 'Kind', selected.kind);
    addDetail(sidebar, kindWords(selected.kind).heading, String(represented.length));

    // section headings are plain, so a hidden end just says so in words
    addConnectionList(sidebar, 'From', groupInside(fromBox, fromCounts, view.info!), {
        name: hiddenPrefix(selected.from) + endName(selected.from),
        hint: KIND_SIDEBAR[selected.kind].fromHint,
        relativeTo: fromBox,
        places: fromPlaces,
        kind: selected.kind,
    });
    addConnectionList(sidebar, 'To', groupInside(toBox, toCounts, view.info!), {
        name: hiddenPrefix(selected.to) + endName(selected.to),
        hint: KIND_SIDEBAR[selected.kind].toHint,
        relativeTo: toBox,
        places: toPlaces,
        kind: selected.kind,
    });
    sidebar.classList.add('visible');
}

/**
 * Finds every line outside a box that imports something in it: the proof of how many times it's imported.
 * @param boxId The box.
 * @returns The places, in edge order.
 */
function importPlacesInto(boxId: string): Place[] {
    const info = view.info!;
    const places: Place[] = [];
    for (const edge of info.importEdges) {
        if (edge.lines !== undefined && isInside(edge.to, boxId, info.nodesById) && !isInside(edge.from, boxId, info.nodesById)) {
            places.push({ path: edge.from, lines: edge.lines });
        }
    }
    return places;
}

/**
 * Adds a place to the node it's about and every node above it, up to and including a box, so a row for any of them
 * can show it.
 * @param byRow Each row's places, by the row's id.
 * @param id The node the place is about, like the file a link is written in or reaches.
 * @param top The box to stop at.
 * @param place The place.
 */
function addPlaceUpTo(byRow: Map<string, Place[]>, id: string, top: string, place: Place): void {
    for (const nodeId of getLineage(id, view.info!.nodesById)) {
        const places = byRow.get(nodeId) ?? [];
        places.push(place);
        byRow.set(nodeId, places);
        if (nodeId === top) {
            return;
        }
    }
}

/**
 * Adds the sidebar's header: a title, then a button that closes the sidebar.
 * @param sidebar The sidebar element.
 * @param title What goes in the title: the box's name, or the arrow's two ends.
 */
function addSidebarHeader(sidebar: HTMLElement, title: HTMLElement | DocumentFragment | Text): void {
    const header = makeElement('div', 'sidebar-header');

    const titleElement = document.createElement('span');
    titleElement.appendChild(title);
    header.appendChild(titleElement);

    const close = makeElement('button', 'icon-button sidebar-close');
    close.title = 'Close';
    close.appendChild(makeCloseIcon());
    close.addEventListener('click', handleSidebarClose);
    header.appendChild(close);

    sidebar.appendChild(header);
}

/**
 * Names an arrow's end for the sidebar: its box's name, or for a strip, the folder it's hidden in.
 * @param end A box's or strip's id.
 * @returns The name.
 */
function endName(end: string): string {
    return view.info!.nodesById.get(nodeOfEnd(end))!.name;
}

/**
 * Writes where an arrow's end is, for the sidebar: its box's path, or for a strip, the folder it's hidden in.
 * @param end A box's or strip's id.
 * @returns The path.
 */
function endPath(end: string): string {
    return view.info!.nodesById.get(nodeOfEnd(end))!.path;
}

/**
 * Words to put before a hidden end's name, in plain text like section headings.
 * @param end A box's or strip's id.
 * @returns "hidden in " for a strip, nothing for a box.
 */
function hiddenPrefix(end: string): string {
    return end === nodeOfEnd(end) ? '' : 'hidden in ';
}

/**
 * Makes an arrow's end as the sidebar shows it: the name or path, after a dim, italic "hidden in" when the end is a
 * strip, so it's clear the arrow goes to boxes hidden there.
 * @param end A box's or strip's id.
 * @param text Its name or path, from endName or endPath.
 * @returns The element.
 */
function makeEndLabel(end: string, text: string): HTMLElement {
    const label = document.createElement('span');
    if (end !== nodeOfEnd(end)) {
        const hidden = makeElement('em', 'sidebar-hidden', 'hidden in ');
        label.appendChild(hidden);
    }
    label.appendChild(document.createTextNode(text));
    return label;
}

/**
 * Adds one "label: value" row to the sidebar.
 * @param sidebar The sidebar element.
 * @param label What the value is.
 * @param value The value.
 * @returns The row, so more can be added to it.
 */
function addDetail(sidebar: HTMLElement, label: string, value: string): HTMLElement {
    const row = makeElement('div', 'sidebar-row');

    const labelElement = makeElement('span', 'sidebar-label', label);
    row.appendChild(labelElement);

    const valueElement = makeElement('span', 'sidebar-value', value);
    row.appendChild(valueElement);

    sidebar.appendChild(row);
    return row;
}

/**
 * Clears the selection if something above the selected node has just closed, so the sidebar doesn't keep describing
 * a node you can no longer see. A node merely behind "+N more" stays selected, since its directories are open.
 */
export function clearSelectionIfClosedAway(): void {
    if (view.info === undefined || view.selectedId === undefined) {
        return;
    }

    // the lineage starts with the node itself, which may be closed; only the nodes above it matter
    const ancestors = getLineage(view.selectedId, view.info.nodesById).slice(1);
    for (const ancestorId of ancestors) {
        if (!view.state.expanded.has(ancestorId)) {
            view.selectedId = undefined;
            return;
        }
    }
}

/**
 * Resets the selected node and everything inside it to the default layout.
 */
function handleResetClick(): void {
    if (view.info === undefined || view.selectedId === undefined) {
        return;
    }
    resetNode(view.state, view.info, view.selectedId);
    redraw();
}

/**
 * Writes a path so that, when it has to wrap, it wraps after a slash rather than mid-name.
 * @param path A path like tests/integration/admin.test.js.
 * @returns The path's text with a line-break opportunity (a wbr element) after each slash.
 */
function pathWithBreaks(path: string): DocumentFragment {
    const fragment = document.createDocumentFragment();
    const parts = path.split('/');
    for (let i = 0; i < parts.length; i++) {
        const isLast = i === parts.length - 1;
        fragment.append(isLast ? parts[i] : parts[i] + '/');
        if (!isLast) {
            fragment.append(document.createElement('wbr'));
        }
    }
    return fragment;
}

/**
 * Writes where a node is, in full: its path in the folder, or for what's outside it, what it stands for, since the
 * External box's ids aren't paths.
 * @param id The node.
 * @returns Like src/app.ts; for an endpoint in External, its method and URL, like POST /api/v1/auth/login; or External
 *   for the box itself.
 */
function fullPath(id: string): string {
    const node = view.info!.nodesById.get(id)!;
    if (node.kind !== 'external') {
        return id;
    }
    return id === EXTERNAL_ID ? node.name : node.path;
}

/**
 * Writes a node's path from a box it's inside: "v1/events.js" from app/api.
 * @param boxId The box.
 * @param id The node.
 * @returns The path from the box, or undefined if the node isn't inside it (or is the box itself).
 */
function pathInside(boxId: string, id: string): string | undefined {
    if (id.startsWith(boxId + '/')) {
        return id.slice(boxId.length + 1);
    }
    return undefined;
}

// the optional parts of a list in the sidebar
interface ListOptions {
    name?: string; // a box's name after the title, kept in its own case
    hint?: string; // what the list means, shown on hovering its title
    relativeTo?: string; // a box whose rows these are inside, so top rows show their path from it
    places?: Map<string, Place[]>; // the lines that prove each row, for its button to show
    kind?: EdgeKind; // the kind of link the rows count; imports if left out
}

/**
 * Makes a button that opens a file in the editor, or shows a directory in the Explorer.
 * @param path The node's repo-relative path.
 * @param kind The node's kind, which decides what opening means.
 * @param label Words for a gray text button, like the sidebar's actions; empty for just the icon.
 * @returns The button.
 */
function makeOpenButton(path: string, kind: NodeKind, label = ''): HTMLButtonElement {
    let button: HTMLButtonElement;
    // a file or folder icon, since the arrow icon means proof
    const icon = kind === 'file' ? makeFileIcon() : makeFolderIcon();
    if (label !== '') {
        button = makeTextButton(icon, label);
    } else {
        button = makeElement('button', 'icon-button');
        button.appendChild(icon);
    }
    button.title = kind === 'file' ? 'Open in editor' : 'Show in Explorer';
    button.dataset.path = path;
    button.dataset.kind = kind;
    button.addEventListener('click', handleOpenClick);
    return button;
}

/**
 * Makes a button that goes to where the selected box writes a link. With one place, it opens the file there; with
 * several, it opens the first, and VS Code's peek view lists them all, with each one's code.
 * @param places Where the link is written.
 * @param kind The kind of link, for its hover text, like "See 3 import lines".
 * @returns The button.
 */
function makePlacesButton(places: Place[], kind: EdgeKind): HTMLButtonElement {
    const button = makeElement('button', 'icon-button');
    button.appendChild(makeOpenIcon());
    button.title = 'See ' + places.length + ' ' + kindWords(kind).one + (places.length === 1 ? ' line' : ' lines');

    function goThere(event: MouseEvent): void {
        // only go there: don't also select the row it sits in
        event.stopPropagation();
        vscode.postMessage({ type: 'openPlaces', places: places });
    }
    button.addEventListener('click', goThere);
    return button;
}

/**
 * Asks the extension to open what an open button stands for.
 * @param event The browser's mouse event. Its currentTarget is the button, which carries the path and kind.
 */
function handleOpenClick(event: MouseEvent): void {
    // only open: don't also select the row it sits in
    event.stopPropagation();

    const button = event.currentTarget as HTMLElement;
    vscode.postMessage({ type: 'open', path: button.dataset.path!, kind: button.dataset.kind as NodeKind });
}

// which rows in the sidebar's lists are open, as the list's title and the row's id; forgotten when the selection
// changes
const openLinkRows = new Set<string>();

// the box the open rows belong to
let openLinkRowsFor: string | undefined = undefined;

/**
 * Adds a titled list of what the selected box connects to, grouped the way its arrows are, most links first; a
 * folder row opens to what's inside it, and clicking a row jumps to it.
 * @param sidebar The sidebar element.
 * @param title The section title.
 * @param groups The rows, from groupLinks or groupInside.
 * @param options A box name for the title, a hint for it, a box to show paths from, and import lines; all optional.
 */
function addConnectionList(sidebar: HTMLElement, title: string, groups: LinkGroup[], options: ListOptions = {}): void {
    const relativeTo = options.relativeTo;

    const heading = makeElement('div', 'sidebar-section', title);
    if (options.name !== undefined) {
        const name = makeElement('span', 'sidebar-section-name', ' ' + options.name);
        heading.appendChild(name);
    }
    if (options.hint !== undefined) {
        heading.title = options.hint;
    }
    sidebar.appendChild(heading);

    if (groups.length === 0) {
        const empty = makeElement('div', 'sidebar-empty', 'None');
        sidebar.appendChild(empty);
        return;
    }

    // top rows by their path (from the box they're inside, if any), so it's clear where they are; rows inside them by
    // name, indented under them
    function topRowText(id: string): string {
        if (relativeTo === undefined) {
            return fullPath(id);
        }
        return pathInside(relativeTo, id) ?? fullPath(id);
    }
    function addRows(rows: LinkGroup[], level: number): void {
        for (const row of rows) {
            const key = title + ' ' + (options.name ?? '') + '\n' + row.id;
            const text = level === 0 ? topRowText(row.id) : view.info!.nodesById.get(row.id)!.name;
            const canOpen = row.children.length > 0;
            sidebar.appendChild(makeLinkRow(row, text, level, key, canOpen, options.kind ?? 'import', options.places?.get(row.id)));
            if (openLinkRows.has(key)) {
                addRows(row.children, level + 1);
            }
        }
    }

    addRows(groups, 0);
}

/**
 * Makes one sidebar row: a toggle if it has rows inside it, its name, how many links go through it, and a button to
 * open it. Clicking the row jumps to it; clicking the toggle opens or closes it without jumping.
 * @param row The row, from groupLinks.
 * @param text What the row says.
 * @param level How deep it sits in the list, for its indent.
 * @param key Which row it is, for remembering whether it's open.
 * @param canOpen Whether it has anything under it to open: rows inside it, or places its link is written.
 * @param kind The kind of link it counts.
 * @param places The lines that prove the row, which its button shows; undefined for a row without a button.
 * @returns The row.
 */
function makeLinkRow(row: LinkGroup, text: string, level: number, key: string, canOpen: boolean, kind: EdgeKind,
    places: Place[] | undefined): HTMLElement {
    const link = makeElement('div', 'sidebar-link');
    link.title = fullPath(row.id); // the full path on hover
    link.dataset.id = row.id;
    link.addEventListener('click', handleConnectionClick);

    // an empty spot for rows with nothing inside, so names line up
    const toggle = makeRowToggle(level);
    if (canOpen) {
        toggle.textContent = openLinkRows.has(key) ? '▾' : '▸';
        function flip(event: MouseEvent): void {
            event.stopPropagation();
            if (openLinkRows.has(key)) {
                openLinkRows.delete(key);
            } else {
                openLinkRows.add(key);
            }
            drawSidebar();
        }
        toggle.addEventListener('click', flip);
    }
    link.appendChild(toggle);

    const textElement = makeElement('span', 'sidebar-link-text', text);
    link.appendChild(textElement);

    const count = makeElement('span', 'sidebar-count', String(row.count));
    const words = kindWords(kind);
    count.title = row.count + ' ' + (row.count === 1 ? words.one : words.many);
    link.appendChild(count);

    // the button shows the proof of what the row says: the lines its links are written on
    if (places !== undefined && places.length > 0) {
        link.appendChild(makePlacesButton(places, kind));
    } else {
        // the same room as a button, so every row's count lines up
        link.appendChild(makeElement('span', 'sidebar-button-space'));
    }

    return link;
}

/**
 * Makes the spot at the start of a sidebar row where its open arrow goes. The indent is part of it, so clicking left
 * of the arrow opens the row instead of jumping.
 * @param level How deep the row sits in the list.
 * @returns The element, empty.
 */
function makeRowToggle(level: number): HTMLElement {
    const toggle = makeElement('span', 'sidebar-toggle');
    toggle.style.paddingLeft = (level * 16) + 'px';
    return toggle;
}

/**
 * Selects the node a sidebar row names, opening the boxes around it and turning each to the right page, so it can be
 * seen.
 * @param event The browser's mouse event. Its currentTarget is the row, which carries the node's id.
 */
function handleConnectionClick(event: MouseEvent): void {
    const id = (event.currentTarget as HTMLElement).dataset.id!;
    showNode(view.state, view.info!, id);
    view.selectedId = id;
    view.selectedEdge = undefined;
    redraw();
    centerOn(id);
}

/**
 * Clears the selection, which hides the sidebar.
 */
function handleSidebarClose(): void {
    view.selectedId = undefined;
    view.selectedEdge = undefined;
    redraw();
}
