import { showNodes } from '../layout/state';
import { redraw, view } from './view';
import { centerOn } from './viewport';

// jumping to a node: opening the folders around it and bringing it into view, from the sidebar's lists, back and
// forward, and the Flows popup

/**
 * Brings a node into view the way a jump does, closing what earlier jumps opened, but keeping a shown flow's
 * folders open, since they belong to the flow until it's cleared.
 * @param id The node to show.
 */
export function jumpTo(id: string): void {
    const ids: string[] = [];
    if (view.shownFlow !== undefined) {
        for (const stepId of view.shownFlow.badges.keys()) {
            if (view.info!.nodesById.has(stepId)) {
                ids.push(stepId);
            }
        }
    }

    // the node goes last, so if it shares a folder with a step on another page, the folder turns to the node's
    ids.push(id);
    showNodes(view.state, view.info!, ids);
}

/**
 * Selects the node a sidebar row (or a reached box in the Flows popup) names, opening the boxes around it and
 * turning each to the right page, so it can be seen.
 * @param event The browser's mouse event. Its currentTarget carries the node's id.
 */
export function handleConnectionClick(event: MouseEvent): void {
    const id = (event.currentTarget as HTMLElement).dataset.id!;
    jumpTo(id);
    view.selectedId = id;
    view.selectedEdge = undefined;
    redraw();
    centerOn(id);
}
