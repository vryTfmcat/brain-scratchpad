import {
  FuzzySuggestModal,
  ItemView,
  Modal,
  Notice,
  TFile,
  TFolder,
  normalizePath,
  type App,
  type WorkspaceLeaf,
} from "obsidian";
import {
  CARD_KIND_META,
  createEmptyScratchpad,
  deduplicateBatchCards,
  formatLocalIso,
  formatSortingSnapshotMarkdown,
  parseTodoCandidate,
} from "./scratchpad-formatter.ts";
import type BrainScratchpadPlugin from "./main.ts";
import type {
  DrawStroke,
  NoteColor,
  ScratchNote,
  ScratchNoteKind,
  ScratchpadState,
  ScratchpadTab,
  SortingCard,
  SortingCardKind,
  SortingZone,
  TodoCandidate,
  ZoneTint,
} from "./types.ts";

export const BRAIN_SCRATCHPAD_VIEW_TYPE = "brain-scratchpad-view";

type PadMode = "select" | "link" | "draw" | "erase";
type TodoBatchSource = "待办列表" | "缓存列表" | "收集箱" | "Agent余量任务" | "全部活跃待办";

const NOTE_COLORS: Array<{ id: NoteColor; label: string; swatch: string }> = [
  { id: "default", label: "素白", swatch: "var(--background-primary)" },
  { id: "yellow", label: "淡黄", swatch: "#fef3c7" },
  { id: "blue", label: "淡蓝", swatch: "#dbeafe" },
  { id: "green", label: "淡绿", swatch: "#dcfce7" },
  { id: "pink", label: "淡粉", swatch: "#fce7f3" },
];

const INK_COLORS = [
  { label: "墨色", value: "#374151" },
  { label: "朱红", value: "#dc2626" },
  { label: "群青", value: "#2563eb" },
  { label: "琥珀", value: "#d97706" },
];

const ZONE_TINTS: Array<{ id: ZoneTint; label: string }> = [
  { id: "orange", label: "暖橙" },
  { id: "green", label: "青绿" },
  { id: "blue", label: "海蓝" },
  { id: "purple", label: "淡紫" },
  { id: "gray", label: "中性灰" },
  { id: "default", label: "素白" },
];

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

class FilePickModal extends FuzzySuggestModal<TFile> {
  private files: TFile[];
  private onChoose: (file: TFile) => void;

  constructor(app: App, files: TFile[], onChoose: (file: TFile) => void) {
    super(app);
    this.files = files;
    this.onChoose = onChoose;
    this.setPlaceholder("选择一个笔记文件（仅作卡片，不建反向索引）…");
  }

  getItems(): TFile[] {
    return this.files;
  }

  getItemText(item: TFile): string {
    return item.path;
  }

  onChooseItem(item: TFile): void {
    this.onChoose(item);
  }
}

class FolderPickModal extends FuzzySuggestModal<TFolder> {
  private folders: TFolder[];
  private onChoose: (folder: TFolder) => void;

  constructor(app: App, folders: TFolder[], onChoose: (folder: TFolder) => void) {
    super(app);
    this.folders = folders;
    this.onChoose = onChoose;
    this.setPlaceholder("选择一个文件夹（仅作卡片，不建反向索引）…");
  }

  getItems(): TFolder[] {
    return this.folders;
  }

  getItemText(item: TFolder): string {
    return item.path || "/";
  }

  onChooseItem(item: TFolder): void {
    this.onChoose(item);
  }
}

class TodoBatchSourceModal extends FuzzySuggestModal<TodoBatchSource> {
  private sources: TodoBatchSource[] = [
    "待办列表",
    "缓存列表",
    "收集箱",
    "Agent余量任务",
    "全部活跃待办",
  ];
  private onChoose: (src: TodoBatchSource) => void;

  constructor(app: App, onChoose: (src: TodoBatchSource) => void) {
    super(app);
    this.onChoose = onChoose;
    this.setPlaceholder("选择要批量导入到杂物堆的待办目录…");
  }

  getItems(): TodoBatchSource[] {
    return this.sources;
  }

  getItemText(item: TodoBatchSource): string {
    return item;
  }

  onChooseItem(item: TodoBatchSource): void {
    this.onChoose(item);
  }
}

class TodoSinglePickModal extends FuzzySuggestModal<TodoCandidate> {
  private items: TodoCandidate[];
  private onChoose: (item: TodoCandidate) => void;

  constructor(app: App, items: TodoCandidate[], onChoose: (item: TodoCandidate) => void) {
    super(app);
    this.items = items;
    this.onChoose = onChoose;
    this.setPlaceholder("选择一个近期活跃待办放入当前草稿纸（纯单向便签，不建索引）…");
  }

  getItems(): TodoCandidate[] {
    return this.items;
  }

  getItemText(item: TodoCandidate): string {
    return `[${item.folder}] ${item.title}${item.summary ? ` - ${item.summary}` : ""}`;
  }

  onChooseItem(item: TodoCandidate): void {
    this.onChoose(item);
  }
}

class AddConversationModal extends Modal {
  private submitText: string;
  private onSubmit: (result: {
    kind: "codex" | "gemini" | "agent";
    agentLabel?: string;
    title: string;
    note: string;
  }) => void;

  constructor(
    app: App,
    onSubmit: (result: {
      kind: "codex" | "gemini" | "agent";
      agentLabel?: string;
      title: string;
      note: string;
    }) => void,
    submitText = "放到思绪浅滩",
  ) {
    super(app);
    this.onSubmit = onSubmit;
    this.submitText = submitText;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "添加 Agent 对话卡片" });

    const agents = ["Codex", "Gemini", "Claude", "Antigravity", "其他"] as const;
    let selectedAgent: (typeof agents)[number] = "Codex";

    const pillRow = contentEl.createDiv({ cls: "bsp-modal-pills" });
    const pillButtons = new Map<(typeof agents)[number], HTMLButtonElement>();
    const customInputWrap = contentEl.createDiv({ cls: "bsp-modal-row is-hidden" });
    const customAgentIn = customInputWrap.createEl("input", {
      type: "text",
      cls: "bsp-modal-input",
      attr: { placeholder: "输入 Agent 名称（如：Cursor / DeepSeek）" },
    });

    const selectAgent = (agent: (typeof agents)[number]) => {
      selectedAgent = agent;
      for (const [a, btn] of pillButtons) {
        btn.toggleClass("is-active", a === agent);
      }
      customInputWrap.toggleClass("is-hidden", agent !== "其他");
    };

    for (const a of agents) {
      const btn = pillRow.createEl("button", { cls: "bsp-tool-btn", text: a });
      btn.addEventListener("click", () => selectAgent(a));
      pillButtons.set(a, btn);
    }
    selectAgent("Codex");

    const titleRow = contentEl.createDiv({ cls: "bsp-modal-row" });
    const titleIn = titleRow.createEl("input", {
      type: "text",
      cls: "bsp-modal-input",
      attr: { placeholder: "对话主题 / 标题（如：排查旁路由 DNS 泄漏）" },
    });

    const noteRow = contentEl.createDiv({ cls: "bsp-modal-row" });
    const noteIn = noteRow.createEl("input", {
      type: "text",
      cls: "bsp-modal-input",
      attr: { placeholder: "可选短备注（如：卡在某一步 / 继续上次）" },
    });

    const btnRow = contentEl.createDiv({ cls: "bsp-modal-actions" });
    const submitBtn = btnRow.createEl("button", {
      cls: "bsp-tool-btn bsb-accent",
      text: this.submitText,
    });

    const doSubmit = () => {
      const title = titleIn.value.trim();
      if (!title) {
        new Notice("请填写对话标题");
        return;
      }
      let kind: "codex" | "gemini" | "agent" = "agent";
      let agentLabel: string | undefined;
      if (selectedAgent === "Codex") {
        kind = "codex";
      } else if (selectedAgent === "Gemini") {
        kind = "gemini";
      } else if (selectedAgent === "其他") {
        agentLabel = customAgentIn.value.trim() || "Agent";
      } else {
        agentLabel = selectedAgent;
      }

      this.onSubmit({
        kind,
        agentLabel,
        title,
        note: noteIn.value.trim(),
      });
      this.close();
    };

    submitBtn.addEventListener("click", doSubmit);
    titleIn.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) doSubmit();
    });
    window.requestAnimationFrame(() => titleIn.focus());
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class BrainScratchpadView extends ItemView {
  plugin: BrainScratchpadPlugin;

  private bodyEl: HTMLElement | null = null;
  private tabButtons = new Map<ScratchpadTab, HTMLButtonElement>();

  // Tab 1 (Scratchpad) state
  private padMode: PadMode = "select";
  private activeNoteColor: NoteColor = "yellow";
  private selectedNoteId: string | null = null;
  private linkFromId: string | null = null;
  private activeInkColor = INK_COLORS[0].value;
  private activeInkWidth = 3;

  private stageEl: HTMLElement | null = null;
  private boardTitleInputEl: HTMLInputElement | null = null;
  private svgLayerEl: SVGSVGElement | null = null;
  private notesLayerEl: HTMLElement | null = null;
  private canvasEl: HTMLCanvasElement | null = null;
  private drawToolbarGroupEl: HTMLElement | null = null;
  private undoClearBtnEl: HTMLButtonElement | null = null;

  private modeButtons = new Map<PadMode, HTMLButtonElement>();
  private noteDomMap = new Map<string, HTMLElement>();
  private resizeObserver: ResizeObserver | null = null;
  private stageWidth = 800;
  private stageHeight = 520;

  private drawingStroke: DrawStroke | null = null;
  private isErasing = false;
  private clearBackup: { scratchpad: ScratchpadState; timerId: number } | null = null;

  // Tab 2 (Sorting Board) state
  private sortingAreaEl: HTMLElement | null = null;
  private draggingCardId: string | null = null;
  private showNewCardForm = false;
  private showNewZoneForm = false;
  private sortingClearBackup: { cards: SortingCard[]; timerId: number } | null = null;
  private undoClearCardsBtnEl: HTMLButtonElement | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: BrainScratchpadPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return BRAIN_SCRATCHPAD_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "脑草稿";
  }

  getIcon(): string {
    return "pen-tool";
  }

  async onOpen(): Promise<void> {
    this.renderShell();
  }

  async onClose(): Promise<void> {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.clearBackup) {
      window.clearTimeout(this.clearBackup.timerId);
      this.clearBackup = null;
    }
    if (this.sortingClearBackup) {
      window.clearTimeout(this.sortingClearBackup.timerId);
      this.sortingClearBackup = null;
    }
  }

  public switchTab(tab: ScratchpadTab): void {
    this.plugin.data.activeTab = tab;
    void this.plugin.saveDataOnly();
    for (const [id, btn] of this.tabButtons) {
      btn.toggleClass("is-active", id === tab);
    }
    this.renderActiveTab();
  }

  private renderShell(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("bsp-root");

    const header = root.createDiv({ cls: "bsp-shell-header" });
    const left = header.createDiv({ cls: "bsp-shell-left" });
    left.createSpan({ cls: "bsp-shell-title", text: "脑草稿" });

    const tabBar = left.createDiv({ cls: "bsp-tabs" });
    this.tabButtons.clear();
    const tabs: Array<{ id: ScratchpadTab; label: string }> = [
      { id: "scratchpad", label: "📝 自由草稿纸" },
      { id: "sorting", label: "🗂️ 杂物分类板" },
    ];
    for (const t of tabs) {
      const btn = tabBar.createEl("button", { cls: "bsp-tab-btn", text: t.label });
      btn.toggleClass("is-active", this.plugin.data.activeTab === t.id);
      btn.addEventListener("click", () => this.switchTab(t.id));
      this.tabButtons.set(t.id, btn);
    }

    this.bodyEl = root.createDiv({ cls: "bsp-tab-body" });
    this.renderActiveTab();
  }

  private renderActiveTab(): void {
    const body = this.bodyEl;
    if (!body) return;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    body.empty();
    this.sortingAreaEl = null;

    if (this.plugin.data.activeTab === "sorting") {
      this.renderSortingTab(body);
    } else {
      this.renderScratchpadTab(body);
    }
  }

  // ==================== TAB 1: PURE FREEFORM SCRATCHPAD ====================

  private renderScratchpadTab(container: HTMLElement): void {
    const toolbar = container.createDiv({ cls: "bsp-pad-toolbar" });
    this.modeButtons.clear();

    const modeGroup = toolbar.createDiv({ cls: "bsp-tool-group" });
    const modes: Array<{ id: PadMode; label: string }> = [
      { id: "select", label: "选择/便签" },
      { id: "link", label: "连线" },
      { id: "draw", label: "画笔" },
      { id: "erase", label: "橡皮擦" },
    ];
    for (const m of modes) {
      const btn = modeGroup.createEl("button", { cls: "bsp-tool-btn", text: m.label });
      btn.addEventListener("click", () => this.setPadMode(m.id));
      this.modeButtons.set(m.id, btn);
    }

    const noteGroup = toolbar.createDiv({ cls: "bsp-tool-group" });
    const addNoteBtn = noteGroup.createEl("button", { cls: "bsp-tool-btn", text: "+ 添一句" });
    addNoteBtn.addEventListener("click", () => {
      this.setPadMode("select");
      const { x, y } = this.nextFreeSpot();
      this.createScratchNote(x, y, true);
    });

    const pickFilePadBtn = noteGroup.createEl("button", { cls: "bsp-tool-btn", text: "+ 选文件" });
    pickFilePadBtn.addEventListener("click", () => {
      this.setPadMode("select");
      const files = this.app.vault.getMarkdownFiles().sort((a, b) => b.stat.mtime - a.stat.mtime);
      new FilePickModal(this.app, files, (file) => {
        const { x, y } = this.nextFreeSpot();
        this.createScratchNote(x, y, false, file.basename, {
          kind: "file",
          refPath: file.path,
        });
      }).open();
    });

    const pickFolderPadBtn = noteGroup.createEl("button", { cls: "bsp-tool-btn", text: "+ 选文件夹" });
    pickFolderPadBtn.addEventListener("click", () => {
      this.setPadMode("select");
      const folders = this.collectAllFolders();
      new FolderPickModal(this.app, folders, (folder) => {
        const { x, y } = this.nextFreeSpot();
        this.createScratchNote(x, y, false, folder.name || folder.path, {
          kind: "folder",
          refPath: folder.path,
        });
      }).open();
    });

    const addConvPadBtn = noteGroup.createEl("button", { cls: "bsp-tool-btn", text: "+ 选对话" });
    addConvPadBtn.addEventListener("click", () => {
      this.setPadMode("select");
      new AddConversationModal(
        this.app,
        (res) => {
          const { x, y } = this.nextFreeSpot();
          const text = res.note ? `${res.title}\n${res.note}` : res.title;
          this.createScratchNote(x, y, false, text, {
            kind: res.kind,
            agentLabel: res.agentLabel,
          });
        },
        "放到草稿纸",
      ).open();
    });

    const fromTodoPadBtn = noteGroup.createEl("button", { cls: "bsp-tool-btn", text: "+ 从待办导入" });
    fromTodoPadBtn.addEventListener("click", () => {
      this.setPadMode("select");
      void this.openPadTodoPicker();
    });

    const colorGroup = noteGroup.createDiv({ cls: "bsp-swatches" });
    for (const c of NOTE_COLORS) {
      const dot = colorGroup.createEl("button", {
        cls: "bsp-swatch",
        attr: { title: `便签色：${c.label}` },
      });
      dot.style.backgroundColor = c.swatch;
      dot.addEventListener("click", () => {
        this.activeNoteColor = c.id;
        if (this.selectedNoteId) {
          const note = this.plugin.data.scratchpad.notes.find((n) => n.id === this.selectedNoteId);
          if (note) {
            note.color = c.id;
            note.updatedAt = formatLocalIso(new Date());
            const dom = this.noteDomMap.get(note.id);
            if (dom) {
              for (const opt of NOTE_COLORS) dom.removeClass(`bsp-note-${opt.id}`);
              dom.addClass(`bsp-note-${c.id}`);
            }
            this.plugin.scheduleSave();
          }
        }
      });
    }

    this.drawToolbarGroupEl = toolbar.createDiv({ cls: "bsp-tool-group bsp-draw-controls is-hidden" });
    for (const ink of INK_COLORS) {
      const inkBtn = this.drawToolbarGroupEl.createEl("button", {
        cls: "bsp-swatch",
        attr: { title: `画笔：${ink.label}` },
      });
      inkBtn.style.backgroundColor = ink.value;
      inkBtn.addEventListener("click", () => {
        this.activeInkColor = ink.value;
      });
    }
    const widthBtn = this.drawToolbarGroupEl.createEl("button", { cls: "bsp-tool-btn", text: "细笔" });
    widthBtn.addEventListener("click", () => {
      this.activeInkWidth = this.activeInkWidth <= 3 ? 6 : 3;
      widthBtn.setText(this.activeInkWidth <= 3 ? "细笔" : "粗笔");
    });

    const actionGroup = toolbar.createDiv({ cls: "bsp-tool-group bsp-tool-right" });
    const undoStrokeBtn = actionGroup.createEl("button", { cls: "bsp-tool-btn", text: "撤销笔触" });
    undoStrokeBtn.addEventListener("click", () => {
      if (this.plugin.data.scratchpad.strokes.length === 0) return;
      this.plugin.data.scratchpad.strokes.pop();
      this.plugin.data.scratchpad.updatedAt = formatLocalIso(new Date());
      this.redrawCanvas();
      this.plugin.scheduleSave();
    });

    const savePadBtn = actionGroup.createEl("button", {
      cls: "bsp-tool-btn bsp-save-pad-btn",
      text: "📌 保存草稿纸",
      attr: { title: `以当前时间戳保存草稿纸到 ${this.plugin.data.settings.scratchpadSaveDir}` },
    });
    savePadBtn.addEventListener("click", async () => {
      savePadBtn.disabled = true;
      try {
        await this.plugin.saveScratchpadNow();
      } finally {
        savePadBtn.disabled = false;
      }
    });

    this.undoClearBtnEl = actionGroup.createEl("button", {
      cls: "bsp-tool-btn bsp-undo-clear is-hidden",
      text: "撤销清屏",
    });
    this.undoClearBtnEl.addEventListener("click", () => {
      if (!this.clearBackup) return;
      window.clearTimeout(this.clearBackup.timerId);
      this.plugin.data.scratchpad = this.clearBackup.scratchpad;
      this.clearBackup = null;
      this.undoClearBtnEl?.addClass("is-hidden");
      if (this.boardTitleInputEl) {
        this.boardTitleInputEl.value = this.plugin.data.scratchpad.title;
      }
      this.renderNotesLayer();
      this.renderLinksLayer();
      this.redrawCanvas();
      this.plugin.scheduleSave();
      new Notice("已恢复刚才的草稿纸");
    });

    const tearBtn = actionGroup.createEl("button", {
      cls: "bsp-tool-btn bsp-danger-btn",
      text: "撕掉换新纸",
    });
    tearBtn.addEventListener("click", () => this.clearScratchpadWithUndo());

    const subBar = container.createDiv({ cls: "bsp-pad-subbar" });
    const titleInput = subBar.createEl("input", {
      type: "text",
      cls: "bsp-board-title-input",
      attr: { placeholder: "给这张草稿纸起个名字（可选，保存时用作标题与文件名）…" },
    });
    titleInput.value = this.plugin.data.scratchpad.title;
    this.boardTitleInputEl = titleInput;
    titleInput.addEventListener("input", () => {
      this.plugin.data.scratchpad.title = titleInput.value;
      this.plugin.data.scratchpad.updatedAt = formatLocalIso(new Date());
      this.plugin.scheduleSave();
    });

    subBar.createSpan({
      cls: "bsp-pad-hint-inline",
      text: `保存路径 → ${this.plugin.data.settings.scratchpadSaveDir}`,
    });

    const stage = container.createDiv({ cls: "bsp-stage" });
    this.stageEl = stage;

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "bsp-links-layer");
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    const marker = document.createElementNS("http://www.w3.org/2000/svg", "marker");
    marker.setAttribute("id", "bsp-arrowhead");
    marker.setAttribute("markerWidth", "8");
    marker.setAttribute("markerHeight", "8");
    marker.setAttribute("refX", "7");
    marker.setAttribute("refY", "3.5");
    marker.setAttribute("orient", "auto");
    const poly = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
    poly.setAttribute("points", "0 0, 8 3.5, 0 7");
    poly.setAttribute("fill", "currentColor");
    marker.appendChild(poly);
    defs.appendChild(marker);
    svg.appendChild(defs);
    stage.appendChild(svg);
    this.svgLayerEl = svg;

    this.notesLayerEl = stage.createDiv({ cls: "bsp-notes-layer" });
    this.canvasEl = stage.createEl("canvas", { cls: "bsp-draw-canvas" });

    stage.addEventListener("dblclick", (e) => {
      if (this.padMode !== "select") return;
      if (e.target !== stage && e.target !== this.notesLayerEl && e.target !== this.svgLayerEl) return;
      const rect = stage.getBoundingClientRect();
      const x = Math.max(12, Math.min(rect.width - 200, e.clientX - rect.left - 90));
      const y = Math.max(12, Math.min(rect.height - 90, e.clientY - rect.top - 24));
      this.createScratchNote(x, y, true);
    });

    this.bindCanvasEvents(this.canvasEl);

    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(200, Math.floor(entry.contentRect.width));
      const h = Math.max(200, Math.floor(entry.contentRect.height));
      this.stageWidth = w;
      this.stageHeight = h;
      this.resizeCanvas(w, h);
      this.renderLinksLayer();
    });
    this.resizeObserver.observe(stage);

    this.setPadMode("select");
    this.renderNotesLayer();
    this.renderLinksLayer();
  }

  private setPadMode(mode: PadMode): void {
    this.padMode = mode;
    if (mode !== "link") {
      this.linkFromId = null;
      this.updateLinkHighlight();
    }
    for (const [id, btn] of this.modeButtons) {
      btn.toggleClass("is-active", id === mode);
    }
    this.drawToolbarGroupEl?.toggleClass("is-hidden", mode !== "draw");
    if (this.canvasEl) {
      const interactive = mode === "draw" || mode === "erase";
      this.canvasEl.style.pointerEvents = interactive ? "auto" : "none";
      this.canvasEl.toggleClass("is-draw-cursor", mode === "draw");
      this.canvasEl.toggleClass("is-erase-cursor", mode === "erase");
    }
    this.stageEl?.toggleClass("is-link-mode", mode === "link");
  }

  private nextFreeSpot(): { x: number; y: number } {
    const count = this.plugin.data.scratchpad.notes.length;
    const col = count % 4;
    const row = Math.floor(count / 4) % 4;
    const x = Math.max(20, Math.min(this.stageWidth - 210, 32 + col * 205 + (row % 2) * 18));
    const y = Math.max(20, Math.min(this.stageHeight - 110, 28 + row * 120));
    return { x, y };
  }

  public clearScratchpadWithUndo(): void {
    const pad = this.plugin.data.scratchpad;
    if (pad.notes.length === 0 && pad.links.length === 0 && pad.strokes.length === 0) {
      new Notice("草稿纸本来就是空的");
      return;
    }
    if (this.clearBackup) {
      window.clearTimeout(this.clearBackup.timerId);
    }
    const snapshot: ScratchpadState = JSON.parse(JSON.stringify(pad));
    const timerId = window.setTimeout(() => {
      this.clearBackup = null;
      this.undoClearBtnEl?.addClass("is-hidden");
    }, 10_000);
    this.clearBackup = { scratchpad: snapshot, timerId };
    this.undoClearBtnEl?.removeClass("is-hidden");

    this.plugin.data.scratchpad = createEmptyScratchpad(uid("board"));
    this.selectedNoteId = null;
    this.linkFromId = null;
    if (this.boardTitleInputEl) {
      this.boardTitleInputEl.value = "";
    }
    this.renderNotesLayer();
    this.renderLinksLayer();
    this.redrawCanvas();
    this.plugin.scheduleSave();
  }

  private collectAllFolders(): TFolder[] {
    const folders: TFolder[] = [];
    const walk = (f: TFolder) => {
      if (f.path && !f.path.startsWith(".obsidian")) folders.push(f);
      for (const c of f.children) {
        if (c instanceof TFolder) walk(c);
      }
    };
    walk(this.app.vault.getRoot());
    folders.sort((a, b) => a.path.localeCompare(b.path));
    return folders;
  }

  private async openPadTodoPicker(): Promise<void> {
    if (!this.plugin.data.settings.todoFolder) {
      new Notice("请先在插件设置中填写待办根目录。");
      return;
    }
    const base = normalizePath(this.plugin.data.settings.todoFolder);
    const dirs: Array<{ label: string; dir: string }> = [
      { label: "待办列表", dir: normalizePath(`${base}/缓存工作台/待办列表`) },
      { label: "缓存列表", dir: normalizePath(`${base}/缓存工作台/缓存列表`) },
      { label: "收集箱", dir: normalizePath(`${base}/缓存工作台/收集箱`) },
    ];
    if (this.plugin.data.settings.includeAgentSurplusPool) {
      dirs.push({ label: "Agent余量任务", dir: normalizePath(`${base}/任务存储器/Agent余量任务`) });
    }

    const files: Array<{ label: string; file: TFile }> = [];
    for (const d of dirs) {
      const folder = this.app.vault.getAbstractFileByPath(d.dir);
      if (!(folder instanceof TFolder)) continue;
      for (const child of folder.children) {
        if (child instanceof TFile && child.extension === "md" && child.name !== "_任务池.md") {
          files.push({ label: d.label, file: child });
        }
      }
    }
    files.sort((a, b) => b.file.stat.mtime - a.file.stat.mtime);

    const candidates: TodoCandidate[] = [];
    for (const item of files.slice(0, 50)) {
      const content = await this.app.vault.cachedRead(item.file);
      const parsed = parseTodoCandidate(
        item.label,
        item.file.path,
        formatLocalIso(new Date(item.file.stat.mtime)),
        content,
      );
      if (parsed) candidates.push(parsed);
    }

    if (candidates.length === 0) {
      new Notice("暂无可导入的近期活跃待办");
      return;
    }

    new TodoSinglePickModal(this.app, candidates, (todo) => {
      const { x, y } = this.nextFreeSpot();
      this.createScratchNote(x, y, false, todo.title, {
        kind: "todo",
        refPath: todo.path,
      });
    }).open();
  }

  private createScratchNote(
    x: number,
    y: number,
    focusAfter: boolean,
    initialText = "",
    meta?: { kind?: ScratchNoteKind; agentLabel?: string; refPath?: string },
  ): void {
    const note: ScratchNote = {
      id: uid("note"),
      ...(meta?.kind ? { kind: meta.kind } : {}),
      ...(meta?.agentLabel ? { agentLabel: meta.agentLabel } : {}),
      ...(meta?.refPath ? { refPath: meta.refPath } : {}),
      text: initialText,
      x: Math.round(x),
      y: Math.round(y),
      w: 195,
      color: this.activeNoteColor,
      updatedAt: formatLocalIso(new Date()),
    };
    this.plugin.data.scratchpad.notes.push(note);
    this.plugin.data.scratchpad.updatedAt = note.updatedAt;
    this.selectedNoteId = note.id;

    const el = this.mountNoteElement(note);
    if (focusAfter) {
      el.querySelector("textarea")?.focus();
    }
    this.plugin.scheduleSave();
  }

  private renderNotesLayer(): void {
    const layer = this.notesLayerEl;
    if (!layer) return;
    layer.empty();
    this.noteDomMap.clear();
    for (const note of this.plugin.data.scratchpad.notes) {
      this.mountNoteElement(note);
    }
  }

  private mountNoteElement(note: ScratchNote): HTMLElement {
    const layer = this.notesLayerEl!;
    const card = layer.createDiv({ cls: `bsp-note bsp-note-${note.color}` });
    card.style.left = `${note.x}px`;
    card.style.top = `${note.y}px`;
    if (note.w) card.style.width = `${note.w}px`;
    card.dataset.noteId = note.id;

    const bar = card.createDiv({ cls: "bsp-note-bar" });
    const barLeft = bar.createDiv({ cls: "bsp-note-bar-left" });
    barLeft.createSpan({ cls: "bsp-note-grip", text: "⋮⋮" });
    if (note.kind && note.kind !== "note") {
      const meta = CARD_KIND_META[note.kind] ?? CARD_KIND_META.misc;
      const label = note.agentLabel ? `${meta.icon} ${note.agentLabel}` : `${meta.icon} ${meta.label}`;
      barLeft.createSpan({ cls: "bsp-note-kind", text: label });
    }

    const barRight = bar.createDiv({ cls: "bsp-note-bar-right" });
    let openBtn: HTMLButtonElement | null = null;
    if (note.refPath && note.kind !== "folder") {
      openBtn = barRight.createEl("button", {
        cls: "bsp-note-open",
        text: "↗",
        attr: { title: `打开：${note.refPath}` },
      });
      openBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const file = this.app.vault.getAbstractFileByPath(note.refPath!);
        if (file instanceof TFile) {
          const leaf = this.app.workspace.getLeaf("tab");
          await leaf.openFile(file);
        } else {
          new Notice(`未找到文件：${note.refPath}`);
        }
      });
    }
    const delBtn = barRight.createEl("button", { cls: "bsp-note-del", text: "×", attr: { title: "删除便签" } });
    delBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const pad = this.plugin.data.scratchpad;
      pad.notes = pad.notes.filter((n) => n.id !== note.id);
      pad.links = pad.links.filter((l) => l.fromId !== note.id && l.toId !== note.id);
      pad.updatedAt = formatLocalIso(new Date());
      card.remove();
      this.noteDomMap.delete(note.id);
      if (this.linkFromId === note.id) this.linkFromId = null;
      this.renderLinksLayer();
      this.plugin.scheduleSave();
    });

    const ta = card.createEl("textarea", {
      cls: "bsp-note-text",
      attr: { placeholder: "写一句想法、待办或碎念…", rows: "2" },
    });
    ta.value = note.text;

    const autoResize = () => {
      ta.setCssStyles({ height: "auto" });
      ta.setCssStyles({ height: `${Math.max(44, ta.scrollHeight)}px` });
    };
    window.requestAnimationFrame(autoResize);

    ta.addEventListener("focus", () => {
      this.selectedNoteId = note.id;
    });

    ta.addEventListener("input", () => {
      note.text = ta.value;
      const now = formatLocalIso(new Date());
      note.updatedAt = now;
      this.plugin.data.scratchpad.updatedAt = now;
      autoResize();
      this.renderLinksLayer();
      this.plugin.scheduleSave();
    });

    card.addEventListener("click", (e) => {
      this.selectedNoteId = note.id;
      if (this.padMode !== "link") return;
      e.stopPropagation();
      if (!this.linkFromId) {
        this.linkFromId = note.id;
        this.updateLinkHighlight();
        return;
      }
      if (this.linkFromId === note.id) {
        this.linkFromId = null;
        this.updateLinkHighlight();
        return;
      }
      const pad = this.plugin.data.scratchpad;
      const existingIdx = pad.links.findIndex(
        (l) => l.fromId === this.linkFromId && l.toId === note.id,
      );
      if (existingIdx >= 0) {
        pad.links.splice(existingIdx, 1);
      } else {
        pad.links.push({ id: uid("link"), fromId: this.linkFromId, toId: note.id });
      }
      pad.updatedAt = formatLocalIso(new Date());
      this.linkFromId = null;
      this.updateLinkHighlight();
      this.renderLinksLayer();
      this.plugin.scheduleSave();
    });

    let dragStartX = 0;
    let dragStartY = 0;
    let origX = 0;
    let origY = 0;
    let dragging = false;

    bar.addEventListener("pointerdown", (e) => {
      if (e.target === delBtn || e.target === openBtn || this.padMode !== "select") return;
      dragging = true;
      this.selectedNoteId = note.id;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      origX = note.x;
      origY = note.y;
      bar.setPointerCapture(e.pointerId);
      e.preventDefault();
    });

    bar.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      const maxX = Math.max(20, this.stageWidth - card.offsetWidth - 8);
      const maxY = Math.max(20, this.stageHeight - card.offsetHeight - 8);
      note.x = Math.round(Math.max(4, Math.min(maxX, origX + dx)));
      note.y = Math.round(Math.max(4, Math.min(maxY, origY + dy)));
      card.style.left = `${note.x}px`;
      card.style.top = `${note.y}px`;
      this.renderLinksLayer();
    });

    const endDrag = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (bar.hasPointerCapture(e.pointerId)) {
        bar.releasePointerCapture(e.pointerId);
      }
      const now = formatLocalIso(new Date());
      note.updatedAt = now;
      this.plugin.data.scratchpad.updatedAt = now;
      this.plugin.scheduleSave();
    };
    bar.addEventListener("pointerup", endDrag);
    bar.addEventListener("pointercancel", endDrag);

    this.noteDomMap.set(note.id, card);
    return card;
  }

  private updateLinkHighlight(): void {
    for (const [id, el] of this.noteDomMap) {
      el.toggleClass("is-link-source", id === this.linkFromId);
    }
  }

  private renderLinksLayer(): void {
    const svg = this.svgLayerEl;
    if (!svg) return;
    while (svg.childNodes.length > 1) {
      svg.removeChild(svg.lastChild!);
    }

    const pad = this.plugin.data.scratchpad;
    for (const link of pad.links) {
      const fromEl = this.noteDomMap.get(link.fromId);
      const toEl = this.noteDomMap.get(link.toId);
      const fromNote = pad.notes.find((n) => n.id === link.fromId);
      const toNote = pad.notes.find((n) => n.id === link.toId);
      if (!fromNote || !toNote) continue;

      const fw = fromEl?.offsetWidth || fromNote.w || 195;
      const fh = fromEl?.offsetHeight || 72;
      const tw = toEl?.offsetWidth || toNote.w || 195;
      const th = toEl?.offsetHeight || 72;

      const x1 = fromNote.x + fw / 2;
      const y1 = fromNote.y + fh / 2;
      const x2 = toNote.x + tw / 2;
      const y2 = toNote.y + th / 2;

      const dx = x2 - x1;
      const dy = y2 - y1;
      const dist = Math.hypot(dx, dy) || 1;
      const pull = Math.min(26, dist * 0.25);
      const ex = x2 - (dx / dist) * pull;
      const ey = y2 - (dy / dist) * pull;

      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", String(Math.round(x1)));
      line.setAttribute("y1", String(Math.round(y1)));
      line.setAttribute("x2", String(Math.round(ex)));
      line.setAttribute("y2", String(Math.round(ey)));
      line.setAttribute("class", "bsp-link-line");
      line.setAttribute("marker-end", "url(#bsp-arrowhead)");
      line.addEventListener("click", (e) => {
        e.stopPropagation();
        pad.links = pad.links.filter((l) => l.id !== link.id);
        pad.updatedAt = formatLocalIso(new Date());
        this.renderLinksLayer();
        this.plugin.scheduleSave();
      });
      svg.appendChild(line);
    }
  }

  private resizeCanvas(w: number, h: number): void {
    const canvas = this.canvasEl;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    this.redrawCanvas();
  }

  private redrawCanvas(): void {
    const canvas = this.canvasEl;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, this.stageWidth, this.stageHeight);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const strokes = [...this.plugin.data.scratchpad.strokes];
    if (this.drawingStroke) strokes.push(this.drawingStroke);

    for (const s of strokes) {
      if (s.points.length === 0) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      ctx.moveTo(s.points[0][0], s.points[0][1]);
      if (s.points.length === 1) {
        ctx.lineTo(s.points[0][0] + 0.1, s.points[0][1] + 0.1);
      } else {
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i][0], s.points[i][1]);
        }
      }
      ctx.stroke();
    }
  }

  private bindCanvasEvents(canvas: HTMLCanvasElement): void {
    const getPoint = (e: PointerEvent): [number, number] => {
      const rect = canvas.getBoundingClientRect();
      return [Math.round(e.clientX - rect.left), Math.round(e.clientY - rect.top)];
    };

    const eraseAt = (pt: [number, number]) => {
      const pad = this.plugin.data.scratchpad;
      const before = pad.strokes.length;
      const radiusSq = 16 * 16;
      pad.strokes = pad.strokes.filter(
        (s) => !s.points.some(([px, py]) => (px - pt[0]) ** 2 + (py - pt[1]) ** 2 <= radiusSq),
      );
      if (pad.strokes.length !== before) {
        pad.updatedAt = formatLocalIso(new Date());
        this.redrawCanvas();
        this.plugin.scheduleSave();
      }
    };

    canvas.addEventListener("pointerdown", (e) => {
      const pt = getPoint(e);
      if (this.padMode === "draw") {
        this.drawingStroke = {
          id: uid("stroke"),
          color: this.activeInkColor,
          width: this.activeInkWidth,
          points: [pt],
        };
        canvas.setPointerCapture(e.pointerId);
        this.redrawCanvas();
      } else if (this.padMode === "erase") {
        this.isErasing = true;
        canvas.setPointerCapture(e.pointerId);
        eraseAt(pt);
      }
    });

    canvas.addEventListener("pointermove", (e) => {
      const pt = getPoint(e);
      if (this.drawingStroke) {
        const pts = this.drawingStroke.points;
        const last = pts[pts.length - 1];
        if (!last || (last[0] - pt[0]) ** 2 + (last[1] - pt[1]) ** 2 >= 4) {
          pts.push(pt);
          this.redrawCanvas();
        }
      } else if (this.isErasing) {
        eraseAt(pt);
      }
    });

    const finishStroke = (e: PointerEvent) => {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      if (this.drawingStroke) {
        this.plugin.data.scratchpad.strokes.push(this.drawingStroke);
        this.plugin.data.scratchpad.updatedAt = formatLocalIso(new Date());
        this.drawingStroke = null;
        this.redrawCanvas();
        this.plugin.scheduleSave();
      }
      this.isErasing = false;
    };

    canvas.addEventListener("pointerup", finishStroke);
    canvas.addEventListener("pointercancel", finishStroke);
  }

  // ==================== TAB 2: CLUTTER SORTING BOARD ====================

  private async importTodosBySource(source: TodoBatchSource): Promise<void> {
    if (!this.plugin.data.settings.todoFolder) {
      new Notice("请先在插件设置中填写待办根目录。");
      return;
    }
    const base = normalizePath(this.plugin.data.settings.todoFolder);
    const dirMap: Array<{ label: string; dir: string }> = [
      { label: "待办列表", dir: normalizePath(`${base}/缓存工作台/待办列表`) },
      { label: "缓存列表", dir: normalizePath(`${base}/缓存工作台/缓存列表`) },
      { label: "收集箱", dir: normalizePath(`${base}/缓存工作台/收集箱`) },
      { label: "Agent余量任务", dir: normalizePath(`${base}/任务存储器/Agent余量任务`) },
    ];

    const targets =
      source === "全部活跃待办"
        ? dirMap
        : dirMap.filter((d) => d.label === source);

    const candidates: Array<{ kind: SortingCardKind; title: string; note?: string; refPath?: string }> = [];
    for (const target of targets) {
      const folder = this.app.vault.getAbstractFileByPath(target.dir);
      if (!(folder instanceof TFolder)) continue;
      for (const child of folder.children) {
        if (child instanceof TFile && child.extension === "md" && child.name !== "_任务池.md") {
          const content = await this.app.vault.cachedRead(child);
          const parsed: TodoCandidate | null = parseTodoCandidate(
            target.label,
            child.path,
            formatLocalIso(new Date(child.stat.mtime)),
            content,
          );
          if (parsed) {
            candidates.push({
              kind: "todo",
              title: parsed.title,
              note: "",
              refPath: parsed.path,
            });
          }
        }
      }
    }

    const nowIso = formatLocalIso(new Date());
    const added = deduplicateBatchCards(this.plugin.data.sortingBoard.cards, candidates, nowIso);
    const skipped = candidates.length - added.length;

    if (added.length > 0) {
      this.plugin.data.sortingBoard.cards.push(...added);
      this.plugin.data.sortingBoard.updatedAt = nowIso;
      this.plugin.scheduleSave();
      this.renderSortingBody();
    }
    new Notice(`已导入 ${added.length} 张待办卡片到杂物堆${skipped > 0 ? `（跳过 ${skipped} 张已存在）` : ""}`);
  }

  private renderSortingTab(container: HTMLElement): void {
    const toolbar = container.createDiv({ cls: "bsp-pad-toolbar" });

    const createGroup = toolbar.createDiv({ cls: "bsp-tool-group" });
    const newCardBtn = createGroup.createEl("button", { cls: "bsp-tool-btn", text: "+ 新建卡片" });
    newCardBtn.addEventListener("click", () => {
      this.showNewCardForm = !this.showNewCardForm;
      this.renderSortingBody();
    });

    const pickFileBtn = createGroup.createEl("button", { cls: "bsp-tool-btn", text: "+ 选文件" });
    pickFileBtn.addEventListener("click", () => {
      const files = this.app.vault.getMarkdownFiles().sort((a, b) => b.stat.mtime - a.stat.mtime);
      new FilePickModal(this.app, files, (file) => {
        const nowIso = formatLocalIso(new Date());
        const added = deduplicateBatchCards(
          this.plugin.data.sortingBoard.cards,
          [{ kind: "file", title: file.basename, refPath: file.path }],
          nowIso,
        );
        if (added.length === 0) {
          new Notice("该文件卡片已经在分类板上了");
          return;
        }
        this.plugin.data.sortingBoard.cards.push(...added);
        this.plugin.data.sortingBoard.updatedAt = nowIso;
        this.plugin.scheduleSave();
        this.renderSortingBody();
      }).open();
    });

    const pickFolderBtn = createGroup.createEl("button", { cls: "bsp-tool-btn", text: "+ 选文件夹" });
    pickFolderBtn.addEventListener("click", () => {
      const folders: TFolder[] = [];
      const walk = (f: TFolder) => {
        if (f.path && !f.path.startsWith(".obsidian")) folders.push(f);
        for (const c of f.children) {
          if (c instanceof TFolder) walk(c);
        }
      };
      walk(this.app.vault.getRoot());
      folders.sort((a, b) => a.path.localeCompare(b.path));
      new FolderPickModal(this.app, folders, (folder) => {
        const nowIso = formatLocalIso(new Date());
        const added = deduplicateBatchCards(
          this.plugin.data.sortingBoard.cards,
          [{ kind: "folder", title: folder.name || folder.path, refPath: folder.path }],
          nowIso,
        );
        if (added.length === 0) {
          new Notice("该文件夹卡片已经在分类板上了");
          return;
        }
        this.plugin.data.sortingBoard.cards.push(...added);
        this.plugin.data.sortingBoard.updatedAt = nowIso;
        this.plugin.scheduleSave();
        this.renderSortingBody();
      }).open();
    });

    const addConvBtn = createGroup.createEl("button", { cls: "bsp-tool-btn", text: "+ 选对话" });
    addConvBtn.addEventListener("click", () => {
      new AddConversationModal(this.app, (res) => {
        const nowIso = formatLocalIso(new Date());
        this.plugin.data.sortingBoard.cards.unshift({
          id: uid("card"),
          kind: res.kind,
          ...(res.agentLabel ? { agentLabel: res.agentLabel } : {}),
          title: res.title,
          note: res.note,
          zoneId: null,
          createdAt: nowIso,
        });
        this.plugin.data.sortingBoard.updatedAt = nowIso;
        this.plugin.scheduleSave();
        this.renderSortingBody();
      }).open();
    });

    const batchTodoBtn = createGroup.createEl("button", {
      cls: "bsp-tool-btn",
      text: "📥 批量导入待办",
    });
    batchTodoBtn.addEventListener("click", () => {
      new TodoBatchSourceModal(this.app, (src) => {
        void this.importTodosBySource(src);
      }).open();
    });

    const newZoneBtn = createGroup.createEl("button", { cls: "bsp-tool-btn", text: "+ 新建状态区" });
    newZoneBtn.addEventListener("click", () => {
      this.showNewZoneForm = !this.showNewZoneForm;
      this.renderSortingBody();
    });

    const actionGroup = toolbar.createDiv({ cls: "bsp-tool-group bsp-tool-right" });
    const copySnapBtn = actionGroup.createEl("button", {
      cls: "bsp-tool-btn",
      text: "📋 复制快照",
    });
    copySnapBtn.addEventListener("click", async () => {
      const md = formatSortingSnapshotMarkdown(this.plugin.data.sortingBoard, new Date());
      try {
        await navigator.clipboard.writeText(md);
        new Notice("已复制杂物分类快照，可直接粘贴给 Agent");
      } catch {
        new Notice("复制失败，请先点击保存快照");
      }
    });

    const saveSnapBtn = actionGroup.createEl("button", {
      cls: "bsp-tool-btn bsp-save-pad-btn",
      text: "📌 保存快照",
    });
    saveSnapBtn.addEventListener("click", async () => {
      saveSnapBtn.disabled = true;
      try {
        await this.plugin.saveSortingSnapshotNow();
      } finally {
        saveSnapBtn.disabled = false;
      }
    });

    this.undoClearCardsBtnEl = actionGroup.createEl("button", {
      cls: "bsp-tool-btn bsp-undo-clear is-hidden",
      text: "撤销清空",
    });
    this.undoClearCardsBtnEl.addEventListener("click", () => {
      if (!this.sortingClearBackup) return;
      window.clearTimeout(this.sortingClearBackup.timerId);
      this.plugin.data.sortingBoard.cards = this.sortingClearBackup.cards;
      this.plugin.data.sortingBoard.updatedAt = formatLocalIso(new Date());
      this.sortingClearBackup = null;
      this.undoClearCardsBtnEl?.addClass("is-hidden");
      this.plugin.scheduleSave();
      this.renderSortingBody();
      new Notice("已恢复刚才清空的卡片");
    });

    const clearCardsBtn = actionGroup.createEl("button", {
      cls: "bsp-tool-btn bsp-danger-btn",
      text: "清空卡片",
    });
    clearCardsBtn.addEventListener("click", () => {
      const board = this.plugin.data.sortingBoard;
      if (board.cards.length === 0) {
        new Notice("分类板上还没有卡片");
        return;
      }
      if (this.sortingClearBackup) {
        window.clearTimeout(this.sortingClearBackup.timerId);
      }
      const backupCards: SortingCard[] = JSON.parse(JSON.stringify(board.cards));
      const timerId = window.setTimeout(() => {
        this.sortingClearBackup = null;
        this.undoClearCardsBtnEl?.addClass("is-hidden");
      }, 10_000);
      this.sortingClearBackup = { cards: backupCards, timerId };
      this.undoClearCardsBtnEl?.removeClass("is-hidden");

      board.cards = [];
      board.updatedAt = formatLocalIso(new Date());
      this.plugin.scheduleSave();
      this.renderSortingBody();
    });

    container.createDiv({
      cls: "bsp-pad-hint",
      text: "空间分拣台：上方状态领地铺满视野，底部「🌊 思绪浅滩」暂存待分拣卡片（支持待办 / 对话 / 文件 / 文件夹，无反向索引）",
    });

    this.sortingAreaEl = container.createDiv({ cls: "bsp-sort-workspace" });
    this.renderSortingBody();
  }

  private moveCardToZone(cardId: string, targetZoneId: string | null): void {
    const board = this.plugin.data.sortingBoard;
    const card = board.cards.find((c) => c.id === cardId);
    if (!card || card.zoneId === targetZoneId) return;
    card.zoneId = targetZoneId;
    board.updatedAt = formatLocalIso(new Date());
    this.plugin.scheduleSave();
    this.renderSortingBody();
  }

  private renderSortingBody(): void {
    const area = this.sortingAreaEl;
    if (!area) return;
    area.empty();

    const board = this.plugin.data.sortingBoard;

    // Inline form: + 新建卡片
    if (this.showNewCardForm) {
      const form = area.createDiv({ cls: "bsp-inline-panel" });
      const kindSel = form.createEl("select", { cls: "bsp-select" });
      for (const [k, meta] of Object.entries(CARD_KIND_META) as Array<[SortingCardKind, { label: string; icon: string }]>) {
        kindSel.createEl("option", { value: k, text: `${meta.icon} ${meta.label}` });
      }
      const titleIn = form.createEl("input", {
        type: "text",
        cls: "bsp-input-grow",
        attr: { placeholder: "标题（如：Codex 调接口对话 / 研究旁路由）" },
      });
      const noteIn = form.createEl("input", {
        type: "text",
        cls: "bsp-input-mid",
        attr: { placeholder: "可选短备注…" },
      });
      const addBtn = form.createEl("button", { cls: "bsp-tool-btn bsb-accent", text: "丢进杂物堆" });
      const submitCard = () => {
        const title = titleIn.value.trim();
        if (!title) return;
        const nowIso = formatLocalIso(new Date());
        board.cards.unshift({
          id: uid("card"),
          kind: kindSel.value as SortingCardKind,
          title,
          note: noteIn.value.trim(),
          zoneId: null,
          createdAt: nowIso,
        });
        board.updatedAt = nowIso;
        titleIn.value = "";
        noteIn.value = "";
        this.plugin.scheduleSave();
        this.renderSortingBody();
      };
      addBtn.addEventListener("click", submitCard);
      titleIn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) submitCard();
      });
      window.requestAnimationFrame(() => titleIn.focus());
    }

    // Inline form: + 新建状态区
    if (this.showNewZoneForm) {
      const form = area.createDiv({ cls: "bsp-inline-panel" });
      const titleIn = form.createEl("input", {
        type: "text",
        cls: "bsp-input-grow",
        attr: { placeholder: "状态区标题（如：🌀 有点感兴趣但太散了）" },
      });
      const subIn = form.createEl("input", {
        type: "text",
        cls: "bsp-input-mid",
        attr: { placeholder: "可选副标题说明…" },
      });
      const tintSel = form.createEl("select", { cls: "bsp-select" });
      for (const t of ZONE_TINTS) {
        tintSel.createEl("option", { value: t.id, text: t.label });
      }
      const addZoneBtn = form.createEl("button", { cls: "bsp-tool-btn bsb-accent", text: "添加状态区" });
      const submitZone = () => {
        const title = titleIn.value.trim();
        if (!title) return;
        board.zones.push({
          id: uid("zone"),
          title,
          subtitle: subIn.value.trim(),
          tint: tintSel.value as ZoneTint,
        });
        board.updatedAt = formatLocalIso(new Date());
        this.showNewZoneForm = false;
        this.plugin.scheduleSave();
        this.renderSortingBody();
      };
      addZoneBtn.addEventListener("click", submitZone);
      titleIn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) submitZone();
      });
    }

    // Upper Space-Filling Territory Grid
    const cols = board.zones.length <= 1 ? 1 : board.zones.length <= 4 ? 2 : board.zones.length <= 9 ? 3 : 4;
    const zonesGrid = area.createDiv({ cls: "bsp-zones-grid" });
    zonesGrid.style.setProperty("--bsp-cols", String(cols));
    for (const zone of board.zones) {
      this.mountSortingZone(zonesGrid, zone);
    }

    // Bottom Docked Tray: 🌊 思绪浅滩（待分拣）
    const validZoneIds = new Set(board.zones.map((z) => z.id));
    const unsortedCards = board.cards.filter((c) => c.zoneId === null || !validZoneIds.has(c.zoneId));

    const pileBox = area.createDiv({ cls: "bsp-clutter-pile" });
    const pileHead = pileBox.createDiv({ cls: "bsp-pile-head" });
    pileHead.createSpan({ cls: "bsp-pile-title", text: "🌊 思绪浅滩（待分拣）" });
    pileHead.createSpan({ cls: "bsp-count-pill", text: `${unsortedCards.length} 张` });
    pileHead.createSpan({ cls: "bsp-pile-sub", text: "拖到上方状态区归类，或随时拖回此处暂存" });

    const pileTray = pileBox.createDiv({ cls: "bsp-pile-tray" });
    this.bindDropZone(pileBox, null);

    if (unsortedCards.length === 0) {
      pileTray.createDiv({
        cls: "bsp-empty-hint",
        text: "浅滩暂时干净——点上方「+ 新建卡片」「+ 选文件」「+ 选文件夹」「+ 选对话」或「📥 批量导入待办」把待分拣内容放进这里。",
      });
    } else {
      for (const card of unsortedCards) {
        this.mountSortingCard(pileTray, card);
      }
    }
  }

  private bindDropZone(dropEl: HTMLElement, targetZoneId: string | null): void {
    dropEl.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      dropEl.addClass("is-drag-over");
    });
    dropEl.addEventListener("dragleave", (e) => {
      if (e.relatedTarget instanceof Node && dropEl.contains(e.relatedTarget)) return;
      dropEl.removeClass("is-drag-over");
    });
    dropEl.addEventListener("drop", (e) => {
      e.preventDefault();
      dropEl.removeClass("is-drag-over");
      const cardId = e.dataTransfer?.getData("text/plain") || this.draggingCardId;
      this.draggingCardId = null;
      if (cardId) {
        this.moveCardToZone(cardId, targetZoneId);
      }
    });
  }

  private mountSortingZone(grid: HTMLElement, zone: SortingZone): void {
    const board = this.plugin.data.sortingBoard;
    const cardsInZone = board.cards.filter((c) => c.zoneId === zone.id);

    const zoneEl = grid.createDiv({ cls: `bsp-zone bsp-zone-${zone.tint}` });
    this.bindDropZone(zoneEl, zone.id);

    const head = zoneEl.createDiv({ cls: "bsp-zone-head" });
    const titleWrap = head.createDiv({ cls: "bsp-zone-title-wrap" });

    const titleEl = titleWrap.createDiv({ cls: "bsp-zone-title", text: zone.title });
    const startRename = () => {
      const input = document.createElement("input");
      input.type = "text";
      input.className = "bsp-zone-rename-input";
      input.value = zone.title;
      titleEl.replaceWith(input);
      input.focus();
      input.select();

      let committed = false;
      const commit = () => {
        if (committed) return;
        committed = true;
        const val = input.value.trim();
        if (val) zone.title = val;
        board.updatedAt = formatLocalIso(new Date());
        this.plugin.scheduleSave();
        this.renderSortingBody();
      };
      input.addEventListener("blur", commit);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) commit();
        if (e.key === "Escape") {
          committed = true;
          this.renderSortingBody();
        }
      });
    };
    titleEl.addEventListener("dblclick", startRename);

    const headActions = head.createDiv({ cls: "bsp-zone-actions" });
    headActions.createSpan({ cls: "bsp-count-pill", text: `${cardsInZone.length}` });
    const editBtn = headActions.createEl("button", {
      cls: "bsp-icon-btn",
      text: "✎",
      attr: { title: "重命名此区域" },
    });
    editBtn.addEventListener("click", startRename);

    const delBtn = headActions.createEl("button", {
      cls: "bsp-icon-btn bsp-danger-text",
      text: "×",
      attr: { title: "删除区域（内部卡片会安全退回杂物堆）" },
    });
    delBtn.addEventListener("click", () => {
      for (const c of board.cards) {
        if (c.zoneId === zone.id) c.zoneId = null;
      }
      board.zones = board.zones.filter((z) => z.id !== zone.id);
      board.updatedAt = formatLocalIso(new Date());
      this.plugin.scheduleSave();
      this.renderSortingBody();
    });

    if (zone.subtitle.trim()) {
      zoneEl.createDiv({ cls: "bsp-zone-subtitle", text: zone.subtitle });
    }

    const listEl = zoneEl.createDiv({ cls: "bsp-zone-cards" });
    if (cardsInZone.length === 0) {
      listEl.createDiv({ cls: "bsp-zone-empty", text: "把匹配的卡片拖到这里" });
    } else {
      for (const card of cardsInZone) {
        this.mountSortingCard(listEl, card);
      }
    }
  }

  private mountSortingCard(container: HTMLElement, card: SortingCard): void {
    const board = this.plugin.data.sortingBoard;
    const meta = CARD_KIND_META[card.kind] ?? CARD_KIND_META.misc;

    const el = container.createDiv({
      cls: `bsp-sort-card bsp-card-${card.kind}`,
      attr: { draggable: "true" },
    });

    el.addEventListener("dragstart", (e) => {
      this.draggingCardId = card.id;
      el.addClass("is-dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", card.id);
      }
    });
    el.addEventListener("dragend", () => {
      el.removeClass("is-dragging");
      this.draggingCardId = null;
    });

    const top = el.createDiv({ cls: "bsp-card-top" });
    const badgeLabel = card.agentLabel ? `${meta.icon} ${card.agentLabel}` : `${meta.icon} ${meta.label}`;
    top.createSpan({ cls: "bsp-kind-badge", text: badgeLabel });

    const topRight = top.createDiv({ cls: "bsp-card-actions" });
    if (card.refPath && card.kind !== "folder") {
      const openBtn = topRight.createEl("button", {
        cls: "bsp-icon-btn",
        text: "↗",
        attr: { title: `打开：${card.refPath}` },
      });
      openBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const file = this.app.vault.getAbstractFileByPath(card.refPath!);
        if (file instanceof TFile) {
          const leaf = this.app.workspace.getLeaf("tab");
          await leaf.openFile(file);
        } else {
          new Notice(`未找到文件：${card.refPath}`);
        }
      });
    }

    const moveSel = topRight.createEl("select", {
      cls: "bsp-move-select",
      attr: { title: "快速移动到区域" },
    });
    const pileOpt = moveSel.createEl("option", { value: "__pile__", text: "思绪浅滩" });
    if (card.zoneId === null) pileOpt.selected = true;
    for (const z of board.zones) {
      const opt = moveSel.createEl("option", { value: z.id, text: z.title });
      if (card.zoneId === z.id) opt.selected = true;
    }
    moveSel.addEventListener("change", () => {
      const val = moveSel.value === "__pile__" ? null : moveSel.value;
      this.moveCardToZone(card.id, val);
    });

    const delBtn = topRight.createEl("button", {
      cls: "bsp-icon-btn bsp-danger-text",
      text: "×",
      attr: { title: "删除卡片" },
    });
    delBtn.addEventListener("click", () => {
      board.cards = board.cards.filter((c) => c.id !== card.id);
      board.updatedAt = formatLocalIso(new Date());
      this.plugin.scheduleSave();
      this.renderSortingBody();
    });

    el.createDiv({ cls: "bsp-card-title", text: card.title });

    const noteIn = el.createEl("input", {
      type: "text",
      cls: "bsp-card-note-input",
      attr: { placeholder: "可选短备注（如：卡在第一步 / 问问Gemini）" },
    });
    noteIn.value = card.note;
    // Prevent drag interference while typing inside note input
    noteIn.addEventListener("mousedown", (e) => e.stopPropagation());
    noteIn.addEventListener("input", () => {
      card.note = noteIn.value;
      board.updatedAt = formatLocalIso(new Date());
      this.plugin.scheduleSave();
    });
  }
}
