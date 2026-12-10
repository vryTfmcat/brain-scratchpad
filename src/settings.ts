import { Modal, Notice, PluginSettingTab, Setting, TFolder, normalizePath, type App } from "obsidian";
import type BrainScratchpadPlugin from "./main.ts";
import { DEFAULT_SCRATCHPAD_SETTINGS } from "./scratchpad-formatter.ts";

export class BrainScratchpadSettingTab extends PluginSettingTab {
  plugin: BrainScratchpadPlugin;

  constructor(app: App, plugin: BrainScratchpadPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl).setName("脑草稿 · 设置").setHeading();

    new Setting(containerEl)
      .setName("快照保存目录")
      .setDesc(this.plugin.data.settings.scratchpadSaveDir)
      .addButton((button) => button.setButtonText("选择目录").onClick(() => {
        this.plugin.openStorageSetup(() => this.display());
      }));

    new Setting(containerEl)
      .setName("待办根目录（用于「从待办引入」）")
      .setDesc("只读取缓存工作台活跃待办目录（单向引入一句标题，不建索引）")
      .addText((text) =>
        text
          .setPlaceholder("00_Inbox/待办")
          .setValue(this.plugin.data.settings.todoFolder)
          .onChange(async (val) => {
            this.plugin.data.settings.todoFolder = val.trim();
            await this.plugin.saveDataOnly();
          }),
      );

    new Setting(containerEl)
      .setName("引入列表包含「Agent余量任务」池")
      .setDesc("在「从待办引入」列表中包含 Agent 余量任务")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.data.settings.includeAgentSurplusPool)
          .onChange(async (val) => {
            this.plugin.data.settings.includeAgentSurplusPool = val;
            await this.plugin.saveDataOnly();
          }),
      );
  }
}

export class StorageSetupModal extends Modal {
  constructor(app: App, private folder: string, private onSave: (path: string) => Promise<void>) {
    super(app);
  }

  onClose(): void {
    this.contentEl.empty();
  }

  onOpen(): void {
    this.setTitle("保存位置");
    this.contentEl.createEl("p", { text: "草稿画布与分类快照会保存在同一个文件夹。填写库内路径，目录会在写入时自动创建。" });
    new Setting(this.contentEl)
      .setName("文件夹")
      .addText((text) => text.setValue(this.folder).onChange((value) => {
        this.folder = value;
      }));

    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText("使用默认目录").onClick((event) => this.saveFolder(DEFAULT_SCRATCHPAD_SETTINGS.scratchpadSaveDir, event)))
      .addButton((button) => button.setButtonText("保存设置").setCta().onClick((event) => this.saveFolder(this.folder, event)));
  }

  private async saveFolder(folder: string, event: MouseEvent): Promise<void> {
    const input = folder.trim();
    const parts = input.split(/[\\/]/);
    if (!parts[0] || parts.some((part) => part.startsWith(".") || /[:*?"<>|]/.test(part))) {
      new Notice("请输入普通的库内文件夹路径。");
      return;
    }
    const path = normalizePath(input);
    let parent = "";
    for (const segment of path.split("/")) {
      parent = parent ? parent + "/" + segment : segment;
      const existing = this.app.vault.getAbstractFileByPath(parent);
      if (existing && !(existing instanceof TFolder)) {
        new Notice("路径中已有同名文件，请选择其他目录。");
        return;
      }
    }

    const button = event.currentTarget;
    if (button instanceof HTMLButtonElement) button.disabled = true;
    try {
      await this.onSave(path);
      this.close();
    } catch (error) {
      new Notice("保存设置失败：" + String(error));
      if (button instanceof HTMLButtonElement) button.disabled = false;
    }
  }
}
