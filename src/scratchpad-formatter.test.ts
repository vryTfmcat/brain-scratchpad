import test from "node:test";
import assert from "node:assert/strict";
import {
  createDefaultSortingBoard,
  deduplicateBatchCards,
  formatScratchpadCanvasJson,
  formatScratchpadSnapshotMarkdown,
  formatSortingSnapshotMarkdown,
  mergeScratchpadPluginData,
  normalizeScratchpad,
  parseTodoCandidate,
  sanitizeFileNameSegment,
} from "./scratchpad-formatter.ts";

test("normalizeScratchpad orders notes and keeps valid links", () => {
  const norm = normalizeScratchpad({
    boardId: "b1",
    title: "",
    updatedAt: "2026-12-09T14:30:00+08:00",
    notes: [
      { id: "n1", text: "顶部重点", x: 100, y: 40, color: "yellow", updatedAt: "2026-12-09T14:30:00+08:00" },
      { id: "n2", text: "底部杂念", x: 320, y: 260, color: "default", updatedAt: "2026-12-09T14:30:00+08:00" },
      { id: "n3", text: "   ", x: 150, y: 150, color: "blue", updatedAt: "2026-12-09T14:30:00+08:00" },
    ],
    links: [
      { id: "l1", fromId: "n1", toId: "n2" },
      { id: "l2", fromId: "n1", toId: "n3" },
    ],
    strokes: [{ id: "s1", color: "#2563eb", width: 3, points: [[10, 20], [50, 60]] }],
  });

  assert.equal(norm.notes.length, 2);
  assert.equal(norm.notes[0].regionHint, "偏上/偏左");
  assert.equal(norm.links.length, 1);
  assert.equal(norm.hasDrawing, true);
});

test("formatScratchpadSnapshotMarkdown outputs title, typed notes, links, and inline SVG", () => {
  assert.equal(sanitizeFileNameSegment("  旁路由 / 方案: 对比?  "), "旁路由 方案 对比");
  assert.equal(sanitizeFileNameSegment("   "), "脑草稿");

  const md = formatScratchpadSnapshotMarkdown(
    {
      boardId: "b2",
      title: "旁路由调研草稿",
      updatedAt: "2026-12-09T14:32:00+08:00",
      notes: [
        { id: "n1", kind: "codex", text: "想法 A", x: 50, y: 50, color: "blue", updatedAt: "2026-12-09T14:32:00+08:00" },
        { id: "n2", kind: "todo", text: "想法 B", x: 250, y: 150, color: "green", updatedAt: "2026-12-09T14:32:00+08:00" },
      ],
      links: [{ id: "l1", fromId: "n1", toId: "n2" }],
      strokes: [{ id: "st1", color: "#dc2626", width: 4, points: [[15, 25], [85, 95]] }],
    },
    new Date("2026-12-09T14:35:00+08:00"),
  );

  assert.match(md, /type: brain-scratchpad/);
  assert.match(md, /title: "旁路由调研草稿"/);
  assert.match(md, /# 旁路由调研草稿（2026-12-09 14:35:00）/);
  assert.match(md, /Codex对话/);
  assert.match(md, /待办/);
  assert.match(md, /想法 A → 想法 B/);
  assert.match(md, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(md, /M15 25 L85 95/);
});

test("formatScratchpadCanvasJson exports valid Canvas JSON with drawing layer first, typed text nodes, and directional edges", () => {
  const jsonStr = formatScratchpadCanvasJson({
    boardId: "b3",
    title: "旁路由草图",
    updatedAt: "2026-12-09T16:00:00+08:00",
    notes: [
      {
        id: "n1",
        kind: "todo",
        refPath: "00_Inbox/待办/研究旁路由.md",
        text: "研究旁路由",
        x: 100,
        y: 100,
        color: "yellow",
        updatedAt: "2026-12-09T16:00:00+08:00",
      },
      {
        id: "n2",
        kind: "codex",
        text: "Codex 配置脚本",
        x: 400,
        y: 120,
        color: "blue",
        updatedAt: "2026-12-09T16:00:00+08:00",
      },
    ],
    links: [{ id: "e1", fromId: "n1", toId: "n2" }],
    strokes: [{ id: "s1", color: "#dc2626", width: 3, points: [[10, 20], [50, 60]] }],
  });

  const canvas = JSON.parse(jsonStr);
  assert.equal(canvas.nodes.length, 3);
  assert.equal(canvas.nodes[0].id, "drawing-layer");
  assert.match(canvas.nodes[0].text, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);

  assert.equal(canvas.nodes[1].type, "text");
  assert.equal(canvas.nodes[1].color, "3");
  assert.match(canvas.nodes[1].text, /\*\*\[待办\]\*\*/);
  assert.match(canvas.nodes[1].text, /`00_Inbox\/待办\/研究旁路由\.md`/);

  assert.equal(canvas.nodes[2].type, "text");
  assert.equal(canvas.nodes[2].color, "5");
  assert.match(canvas.nodes[2].text, /\*\*\[Codex对话\]\*\*/);

  assert.equal(canvas.edges.length, 1);
  assert.equal(canvas.edges[0].fromNode, "n1");
  assert.equal(canvas.edges[0].toNode, "n2");
  assert.equal(canvas.edges[0].fromSide, "right");
  assert.equal(canvas.edges[0].toSide, "left");
  assert.equal(canvas.edges[0].toEnd, "arrow");
});

test("mergeScratchpadPluginData preserves old scratchpad while initializing sortingBoard", () => {
  const merged = mergeScratchpadPluginData({
    settings: {
      scratchpadSaveDir: "00_Inbox/脑草稿",
      todoFolder: "00_Inbox/待办",
      includeAgentSurplusPool: true,
    },
    scratchpad: {
      boardId: "old-b",
      title: "",
      updatedAt: "2026-12-09T14:00:00+08:00",
      notes: [{ id: "n1", text: "保留旧便签", x: 20, y: 30, color: "yellow", updatedAt: "2026-12-09T14:00:00+08:00" }],
      links: [],
      strokes: [],
    },
  });

  assert.equal(merged.settings.scratchpadSaveDir, "40_个人资料/人机协作工具箱/脑草稿");
  assert.equal(merged.activeTab, "scratchpad");
  assert.equal(merged.scratchpad.notes[0].text, "保留旧便签");
  assert.equal(merged.sortingBoard.zones.length, 5);
  assert.equal(merged.sortingBoard.cards.length, 0);
});

test("deduplicateBatchCards skips existing refPath or kind+title and puts new cards in clutter pile", () => {
  const existing = [
    {
      id: "c1",
      kind: "todo" as const,
      title: "研究旁路由",
      note: "",
      refPath: "00_Inbox/待办/研究旁路由.md",
      zoneId: "zone-curious-blur",
      createdAt: "2026-12-09T14:00:00+08:00",
    },
  ];

  const added = deduplicateBatchCards(
    existing,
    [
      { kind: "todo", title: "研究旁路由", refPath: "00_Inbox/待办/研究旁路由.md" },
      { kind: "todo", title: "AI协作与认知框架研究", refPath: "00_Inbox/待办/AI协作.md" },
      { kind: "gemini", title: "研究旁路由" },
    ],
    "2026-12-09T14:50:00+08:00",
  );

  assert.equal(added.length, 2);
  assert.equal(added[0].title, "AI协作与认知框架研究");
  assert.equal(added[0].zoneId, null);
  assert.equal(added[1].kind, "gemini");
});

test("formatSortingSnapshotMarkdown groups sorted cards by zone and lists unsorted pile", () => {
  const board = createDefaultSortingBoard();
  board.cards = [
    {
      id: "c1",
      kind: "todo",
      title: "AI协作与认知框架研究",
      note: "资料太多",
      zoneId: "zone-hard-start",
      createdAt: "2026-12-09T14:50:00+08:00",
    },
    {
      id: "c2",
      kind: "codex",
      title: "Codex重构脚本对话",
      note: "",
      zoneId: null,
      createdAt: "2026-12-09T14:50:00+08:00",
    },
    {
      id: "c3",
      kind: "agent",
      agentLabel: "Antigravity",
      title: "重构空间布局讨论",
      note: "待验证",
      zoneId: null,
      createdAt: "2026-12-09T14:51:00+08:00",
    },
  ];

  const md = formatSortingSnapshotMarkdown(board, new Date("2026-12-09T14:52:00+08:00"));
  assert.match(md, /type: brain-sorting-snapshot/);
  assert.match(md, /totalCards: 3/);
  assert.match(md, /sortedCards: 1/);
  assert.match(md, /unsortedCards: 2/);
  assert.match(md, /## 🔥 想做 · 但启动复杂\/觉得难/);
  assert.match(md, /- \[待办\] AI协作与认知框架研究（资料太多）/);
  assert.match(md, /## 🌊 思绪浅滩（待分拣）/);
  assert.match(md, /- \[Codex对话\] Codex重构脚本对话/);
  assert.match(md, /- \[Antigravity对话\] 重构空间布局讨论（待验证）/);
});

test("parseTodoCandidate skips _任务池.md and done files", () => {
  assert.equal(parseTodoCandidate("Agent余量任务", "a/_任务池.md", "", "# pool"), null);
  assert.equal(parseTodoCandidate("待办列表", "a/b.md", "", "---\ndone: true\n---\n# Done"), null);
  const item = parseTodoCandidate("待办列表", "a/c.md", "2026-12-09", "# 测试任务\n简述");
  assert.equal(item?.title, "测试任务");
});

test("fresh installs use a local snapshot folder and upgrades keep the selected folder", () => {
  const fresh = mergeScratchpadPluginData(null).settings;
  assert.equal(fresh.scratchpadSaveDir, "脑草稿");
  assert.equal(fresh.storageConfigured, false);
  assert.equal(mergeScratchpadPluginData({ settings: fresh }).settings.storageConfigured, false);

  const existing = mergeScratchpadPluginData({
    settings: { ...fresh, storageConfigured: undefined, scratchpadSaveDir: "手动指定的快照" },
  }).settings;
  assert.equal(existing.scratchpadSaveDir, "手动指定的快照");
  assert.equal(existing.storageConfigured, true);
});
