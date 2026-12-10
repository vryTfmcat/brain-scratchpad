# Brain Scratchpad

Capture ideas on a freeform canvas and sort cards into zones on a separate board.

## Installation

In Obsidian, open Settings → Community plugins, browse for **Brain Scratchpad**, then install and enable it. For manual installation, download `main.js`, `manifest.json`, and `styles.css` from the [latest GitHub release](https://github.com/vryTfmcat/brain-scratchpad/releases/latest). Place them in `.obsidian/plugins/brain-scratchpad/` inside your vault, then reload Obsidian and enable the plugin.

## Usage

Open the scratchpad from the ribbon or command palette. Choose a folder in your vault or accept the default `脑草稿/`. Add notes, links, and drawings, then use the save action to export a Canvas file. The sorting board can export a Markdown snapshot into the same folder. The interface is in Chinese.

## 中文说明

在自由画布上放置便签、连线和涂鸦，或把卡片分到分类板的不同区域。

1. 启用插件，从功能区或命令面板打开「脑草稿」。
2. 首次打开时输入一个库内文件夹，或点击「使用默认目录」。
3. 点击「保存草稿纸」导出 Canvas，或点击「保存快照」导出分类板 Markdown。

默认目录是 `脑草稿/`。两种快照都保存在这个目录，实时工作内容由 Obsidian 在插件数据中保存。待办导入可在插件设置中配置。

## 数据与隐私

插件在本地 Obsidian 库中读取和写入数据，无需网络服务。升级会沿用已配置的目录。更改目录后，后续输出使用新路径，原有文件留在原位置。

## 手动安装

从 GitHub Release 下载 `main.js`、`manifest.json` 和 `styles.css`，放到库的 `.obsidian/plugins/brain-scratchpad/`，然后在 Obsidian 的社区插件设置里启用。

## 构建

使用 Node.js 22.13 或更新版本运行 `npm ci`、`npm test` 和 `npm run build`。构建产物在 `dist/`。本地开发可指定 `OBSIDIAN_VAULT` 并运行 `npm run deploy`。

## 许可

MIT，见 [LICENSE](LICENSE)。
