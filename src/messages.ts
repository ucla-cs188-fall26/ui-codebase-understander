import { Edge, Graph, LineRange, NodeKind } from './graph/types';
import { SavedLayout } from './layout/saved';

// sent by the webview once its script has loaded and can receive messages
export interface ReadyMessage {
    type: 'ready';
}

// sent by the webview to open a file in the editor, or show a directory in the Explorer
export interface OpenMessage {
    type: 'open';
    path: string; // repo-relative, like the node's path
    kind: NodeKind; // so the extension knows whether to open or reveal without checking the disk
}

// one place in a file, for the extension to open or list
export interface Place {
    path: string; // repo-relative
    lines: LineRange;
}

// sent by the webview to go to where a link is written: the place itself, or for several, the first, with VS Code's
// peek view listing them all
export interface OpenPlacesMessage {
    type: 'openPlaces';
    places: Place[];
}

// sent by the webview after the layout or camera changes, to be stored for next time
export interface SaveLayoutMessage {
    type: 'saveLayout';
    layout: SavedLayout;
}

// sent by the extension with the graph to draw
export interface GraphMessage {
    type: 'graph';
    graph: Graph;
    layout: SavedLayout | undefined; // undefined until something has been saved for this workspace
    selectedModel: ModelOption | undefined;
    flows: SavedFlow[]; // the flows saved for this workspace; empty until one is
    edgeDescriptions: Record<string, string>;
    previousEdgeDescriptions: Record<string, string>;
}

export interface GenerateDescriptionsMessage { type: 'generateDescriptions'; model: ModelOption | undefined; }
export interface SaveDescriptionsMessage { type: 'saveDescriptions'; descriptions: Record<string, string>; previous: Record<string, string>; }
export interface EdgeDescriptionsMessage { type: 'edgeDescriptions'; descriptions: Record<string, string>; previous: Record<string, string>; status: string; }
export interface ResetDescriptionsMessage { type: 'resetDescriptions'; }

export function edgeDescriptionKey(edge: Pick<Edge, 'from' | 'to' | 'kind' | 'name' | 'lines'>): string {
    return JSON.stringify([edge.from, edge.to, edge.kind, edge.name ?? '', edge.lines?.start ?? 0, edge.lines?.end ?? 0]);
}

// an edge as a saved flow keeps it: just enough to find it in the graph again
export type SavedEdge = Pick<Edge, 'from' | 'to' | 'kind'>;

// a flow the user saved: its name, each node's badge number, and the edges it follows, matched to the graph again
// when it's opened
export interface SavedFlow {
    name: string;
    badges: [string, number][];
    edges: SavedEdge[];
}

// sent by the webview when its saved flows change, to be stored for this workspace
export interface SaveFlowsMessage {
    type: 'saveFlows';
    flows: SavedFlow[];
}

// sent by the extension when the user runs Reset Layout, to put the whole graph back to the default
export interface ResetLayoutMessage {
    type: 'resetLayout';
}

// sent by the webview's toolbar; the extension asks to confirm, since only it can show VS Code's dialogs
export interface RequestResetMessage {
    type: 'requestReset';
}

export interface ModelOption {
    id: string;
    vendor: string;
    name: string;
    family: string;
}

/**
 * Names a language model uniquely, since two vendors can use the same id.
 * @param model The model.
 * @returns Its vendor and id, joined.
 */
export function modelKey(model: Pick<ModelOption, 'vendor' | 'id'>): string {
    return model.vendor + '\u0000' + model.id;
}

export interface DiscoverModelsMessage {
    type: 'discoverModels';
}

export interface SelectModelMessage {
    type: 'selectModel';
    model: ModelOption | undefined;
}

export interface ModelsMessage {
    type: 'models';
    models: ModelOption[];
    selected: ModelOption | undefined;
    status?: string;
}

export interface GenerateFlowsMessage {
    type: 'generateFlows';
    model: ModelOption | undefined;
}

export interface FlowStep {
    nodeId: string;
    action: string;
}

export interface FlowScenario {
    title: string;
    summary: string;
    entryNodeId: string;
    steps: FlowStep[];
}

export interface FlowResultsMessage {
    type: 'flowResults';
    flows: FlowScenario[];
    status?: string;
}

export interface OpenFlowMessage {
    type: 'openFlow';
    flow: FlowScenario;
}

export interface FlowGraphMessage {
    type: 'flowGraph';
    graph: Graph;
    flow: FlowScenario;
}

// the user's color settings; an empty one means follow the theme
export interface StyleColors {
    folder: string;
    file: string;
    arrow: string;
    highlight: string;
}

// sent when the graph opens and whenever a codeflow.* setting changes
export interface StyleMessage {
    type: 'style';
    colors: StyleColors;
}

export type WebviewToExtension = ReadyMessage | OpenMessage | OpenPlacesMessage | OpenFlowMessage | SaveLayoutMessage | SaveFlowsMessage | RequestResetMessage | DiscoverModelsMessage | SelectModelMessage | GenerateFlowsMessage | GenerateDescriptionsMessage | SaveDescriptionsMessage | ResetDescriptionsMessage;
export type ExtensionToWebview = GraphMessage | FlowGraphMessage | ResetLayoutMessage | ModelsMessage | FlowResultsMessage | StyleMessage | EdgeDescriptionsMessage;
