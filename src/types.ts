export type ScratchpadTab = "scratchpad" | "sorting";

export type NoteColor = "default" | "yellow" | "blue" | "green" | "pink";

export type ScratchNoteKind =
  | "note"
  | "todo"
  | "codex"
  | "gemini"
  | "agent"
  | "file"
  | "folder";

export interface ScratchNote {
  id: string;
  kind?: ScratchNoteKind;
  agentLabel?: string;
  refPath?: string;
  text: string;
  x: number;
  y: number;
  w?: number;
  color: NoteColor;
  updatedAt: string;
}

export interface ScratchLink {
  id: string;
  fromId: string;
  toId: string;
}

export interface DrawStroke {
  id: string;
  color: string;
  width: number;
  points: Array<[number, number]>;
}

export interface ScratchpadState {
  boardId: string;
  title: string;
  updatedAt: string | null;
  notes: ScratchNote[];
  links: ScratchLink[];
  strokes: DrawStroke[];
}

export type SortingCardKind =
  | "todo"
  | "codex"
  | "gemini"
  | "agent"
  | "file"
  | "folder"
  | "misc";

export type ZoneTint = "default" | "orange" | "blue" | "green" | "purple" | "gray";

export interface SortingZone {
  id: string;
  title: string;
  subtitle: string;
  tint: ZoneTint;
}

export interface SortingCard {
  id: string;
  kind: SortingCardKind;
  agentLabel?: string;
  title: string;
  note: string;
  refPath?: string;
  zoneId: string | null;
  createdAt: string;
}

export interface SortingBoardState {
  zones: SortingZone[];
  cards: SortingCard[];
  updatedAt: string | null;
}

export interface ScratchpadSettings {
  scratchpadSaveDir: string;
  storageConfigured?: boolean;
  todoFolder: string;
  includeAgentSurplusPool: boolean;
}

export interface ScratchpadPluginData {
  settings: ScratchpadSettings;
  activeTab: ScratchpadTab;
  scratchpad: ScratchpadState;
  sortingBoard: SortingBoardState;
}

export interface NormalizedScratchNote {
  id: string;
  kind?: ScratchNoteKind;
  agentLabel?: string;
  text: string;
  nx: number;
  ny: number;
  regionHint: string;
  color: NoteColor;
  updatedAt: string;
}

export interface NormalizedScratchpad {
  boardId: string;
  updatedAt: string | null;
  notes: NormalizedScratchNote[];
  links: Array<{ fromId: string; toId: string; fromText: string; toText: string }>;
  hasDrawing: boolean;
  strokeCount: number;
}

export interface TodoCandidate {
  folder: string;
  title: string;
  path: string;
  mtime: string;
  summary: string;
}
