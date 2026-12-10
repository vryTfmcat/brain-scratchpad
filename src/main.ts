import { Notice, Plugin, normalizePath } from "obsidian";
import {
  createEmptyScratchpad,
  formatScratchpadCanvasJson,
  formatSortingSnapshotMarkdown,
  mergeScratchpadPluginData,
  sanitizeFileNameSegment,
} from "./scratchpad-formatter.ts";
import { StorageSetupModal, BrainScratchpadSettingTab } from "./settings.ts";
import type { ScratchpadPluginData, ScratchpadTab } from "./types.ts";
import { BRAIN_SCRATCHPAD_VIEW_TYPE, BrainScratchpadView } from "./view.ts";

function formatFileStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export default class BrainScratchpadPlugin extends Plugin {
  private showedStorageSetup = false;
  data!: ScratchpadPluginData;
  private saveTimer: number | null = null;

  async onload(): Promise<void> {
    const raw = await this.loadData();
    this.data = mergeScratchpadPluginData(raw);

    this.registerView(BRAIN_SCRATCHPAD_VIEW_TYPE, (leaf) => new BrainScratchpadView(leaf, this));
    this.addSettingTab(new BrainScratchpadSettingTab(this.app, this));

    this.addRibbonIcon("pen-tool", "打开脑草稿", () => {
      void this.activateView();
    });

    this.addCommand({
      id: "open",
      name: "打开脑草稿",
      callback: () => {
        void this.activateView("scratchpad");
      },
    });

    this.addCommand({
      id: "open-brain-sorting-board",
      name: "打开脑草稿 · 杂物分类板",
      callback: () => {
        void this.activateView("sorting");
      },
    });

    this.addCommand({
      id: "save-brain-scratchpad",
      name: "保存当前脑草稿快照",
      callback: async () => {
        await this.saveScratchpadNow();
      },
    });

    this.addCommand({
      id: "save-brain-sorting-snapshot",
      name: "保存当前杂物分类快照",
      callback: async () => {
        await this.saveSortingSnapshotNow();
      },
    });

    this.addCommand({
      id: "clear-brain-scratchpad",
      name: "清空当前草稿纸",
      callback: () => {
        const leaves = this.app.workspace.getLeavesOfType(BRAIN_SCRATCHPAD_VIEW_TYPE);
        if (leaves.length > 0 && leaves[0].view instanceof BrainScratchpadView) {
          leaves[0].view.clearScratchpadWithUndo();
          return;
        }
        this.data.scratchpad = createEmptyScratchpad(`board-${Date.now().toString(36)}`);
        this.scheduleSave();
        new Notice("已清空草稿纸");
      },
    });
  }

  onunload(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  }

  public openStorageSetup(onSaved?: () => void): void {
    const settings = this.data.settings;
    new StorageSetupModal(this.app, settings.scratchpadSaveDir, async (folder) => {
      settings.scratchpadSaveDir = folder;
      settings.storageConfigured = true;
      await this.saveDataOnly();
      onSaved?.();
    }).open();
  }

  public async activateView(tab?: ScratchpadTab): Promise<void> {
    if (!this.data.settings.storageConfigured && !this.showedStorageSetup) {
      this.showedStorageSetup = true;
      this.openStorageSetup();
    }
    if (tab) {
      this.data.activeTab = tab;
    }
    const existing = this.app.workspace.getLeavesOfType(BRAIN_SCRATCHPAD_VIEW_TYPE);
    if (existing.length > 0) {
      const leaf = existing[0];
      if (tab && leaf.view instanceof BrainScratchpadView) {
        leaf.view.switchTab(tab);
      }
      this.app.workspace.revealLeaf(leaf);
      return;
    }
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.setViewState({ type: BRAIN_SCRATCHPAD_VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  public async saveDataOnly(): Promise<void> {
    await this.saveData(this.data);
  }

  public scheduleSave(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.saveData(this.data);
    }, 450);
  }

  private async ensureFolderRecursive(folderPath: string): Promise<void> {
    const normalized = normalizePath(folderPath);
    const parts = normalized.split("/").filter(Boolean);
    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(current)) {
        await this.app.vault.createFolder(current);
      }
    }
  }

  private async writeSnapshotFile(
    suffixName: string,
    content: string,
    ext: "md" | "canvas" = "md",
  ): Promise<string> {
    const dir = normalizePath(this.data.settings.scratchpadSaveDir);
    await this.ensureFolderRecursive(dir);

    const stamp = formatFileStamp(new Date());
    let candidate = normalizePath(`${dir}/${stamp}-${suffixName}.${ext}`);
    let seq = 2;
    while (this.app.vault.getAbstractFileByPath(candidate)) {
      candidate = normalizePath(`${dir}/${stamp}-${seq}-${suffixName}.${ext}`);
      seq += 1;
    }
    await this.app.vault.create(candidate, content);
    return candidate;
  }

  public async saveScratchpadNow(): Promise<{ mdPath: string }> {
    this.data.settings.storageConfigured = true;
    await this.saveData(this.data);
    const canvasJson = formatScratchpadCanvasJson(this.data.scratchpad, new Date());
    const namePart = sanitizeFileNameSegment(this.data.scratchpad.title);
    const mdPath = await this.writeSnapshotFile(namePart, canvasJson, "canvas");
    new Notice(`已保存草稿画布到：${mdPath}`);
    return { mdPath };
  }

  public async saveSortingSnapshotNow(): Promise<{ mdPath: string }> {
    this.data.settings.storageConfigured = true;
    await this.saveData(this.data);
    const md = formatSortingSnapshotMarkdown(this.data.sortingBoard, new Date());
    const mdPath = await this.writeSnapshotFile("杂物分类快照", md);
    new Notice(`已保存杂物分类快照到：${mdPath}`);
    return { mdPath };
  }
}
