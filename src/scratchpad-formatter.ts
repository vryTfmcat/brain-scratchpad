import type {
  NormalizedScratchNote,
  NormalizedScratchpad,
  ScratchpadPluginData,
  ScratchpadSettings,
  ScratchpadState,
  SortingBoardState,
  SortingCard,
  SortingCardKind,
  SortingZone,
  TodoCandidate,
} from "./types.ts";

export const DEFAULT_SCRATCHPAD_SETTINGS: ScratchpadSettings = {
  scratchpadSaveDir: "脑草稿",
  todoFolder: "",
  includeAgentSurplusPool: true,
};

export const CARD_KIND_META: Record<SortingCardKind, { label: string; icon: string }> = {
  todo: { label: "待办", icon: "📋" },
  codex: { label: "Codex对话", icon: "💬" },
  gemini: { label: "Gemini对话", icon: "✨" },
  agent: { label: "其他Agent", icon: "🤖" },
  file: { label: "MD文件", icon: "📄" },
  folder: { label: "文件夹", icon: "📁" },
  misc: { label: "杂念/其他", icon: "💡" },
};

export function createEmptyScratchpad(boardId = "board-1"): ScratchpadState {
  return {
    boardId,
    title: "",
    updatedAt: null,
    notes: [],
    links: [],
    strokes: [],
  };
}

export function sanitizeFileNameSegment(title: string, fallback = "脑草稿"): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48)
    .trim();
  return cleaned || fallback;
}

export function createDefaultSortingZones(): SortingZone[] {
  return [
    {
      id: "zone-hard-start",
      title: "🔥 想做 · 但启动复杂/觉得难",
      subtitle: "想开始，但觉得前置复杂或不知道第一步踩哪",
      tint: "orange",
    },
    {
      id: "zone-curious-blur",
      title: "🌱 有兴趣很轻松 · 但暂时没思路",
      subtitle: "不抗拒觉得好玩，但还不知道具体怎么做",
      tint: "green",
    },
    {
      id: "zone-easy-go",
      title: "⚡ 此刻顺手就能推进",
      subtitle: "低阻力，现在拿起来就能做一点",
      tint: "blue",
    },
    {
      id: "zone-agent-fit",
      title: "🤖 适合丢给 Agent 跑 / 消耗额度",
      subtitle: "适合派给 Codex / Gemini / Claude 推进",
      tint: "purple",
    },
    {
      id: "zone-parked",
      title: "⏸️ 脑内挂着 · 现在先放放",
      subtitle: "暂时不想碰，先摊出来清内存",
      tint: "gray",
    },
  ];
}

export function createDefaultSortingBoard(): SortingBoardState {
  return {
    zones: createDefaultSortingZones(),
    cards: [],
    updatedAt: null,
  };
}

export function mergeScratchpadPluginData(
  raw: Partial<ScratchpadPluginData> | null | undefined,
): ScratchpadPluginData {
  const settings: ScratchpadSettings = {
    ...DEFAULT_SCRATCHPAD_SETTINGS,
    ...(raw?.settings ?? {}),
    storageConfigured: raw?.settings?.storageConfigured ?? Boolean(raw?.settings?.scratchpadSaveDir),
  };
  if (!settings.scratchpadSaveDir) {
    settings.scratchpadSaveDir = DEFAULT_SCRATCHPAD_SETTINGS.scratchpadSaveDir;
  } else if (settings.scratchpadSaveDir === "00_Inbox/脑草稿") {
    settings.scratchpadSaveDir = "40_个人资料/人机协作工具箱/脑草稿";
  }
  const rawPad = raw?.scratchpad;
  const scratchpad: ScratchpadState =
    rawPad && typeof rawPad === "object"
      ? {
          boardId: typeof rawPad.boardId === "string" ? rawPad.boardId : "board-1",
          title: typeof rawPad.title === "string" ? rawPad.title : "",
          updatedAt: typeof rawPad.updatedAt === "string" ? rawPad.updatedAt : null,
          notes: Array.isArray(rawPad.notes) ? rawPad.notes : [],
          links: Array.isArray(rawPad.links) ? rawPad.links : [],
          strokes: Array.isArray(rawPad.strokes) ? rawPad.strokes : [],
        }
      : createEmptyScratchpad();

  const rawSort = raw?.sortingBoard;
  const sortingBoard: SortingBoardState =
    rawSort && typeof rawSort === "object"
      ? {
          zones:
            Array.isArray(rawSort.zones) && rawSort.zones.length > 0
              ? rawSort.zones
              : createDefaultSortingZones(),
          cards: Array.isArray(rawSort.cards) ? rawSort.cards : [],
          updatedAt: typeof rawSort.updatedAt === "string" ? rawSort.updatedAt : null,
        }
      : createDefaultSortingBoard();

  const activeTab = raw?.activeTab === "sorting" ? "sorting" : "scratchpad";

  return { settings, activeTab, scratchpad, sortingBoard };
}

export function formatLocalIso(date: Date): string {
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());

  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const offsetHours = pad(offsetMin / 60);
  const offsetRemMin = pad(offsetMin % 60);

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${sign}${offsetHours}:${offsetRemMin}`;
}

function cleanSnippet(line: string, maxLen = 100): string {
  const cleaned = line
    .replace(/^>\s*(\[![^\]]+\]\s*)?/, "")
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen - 1) + "…";
}

function splitFrontmatter(content: string): { frontmatter: string; body: string } {
  const normalized = content.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { frontmatter: "", body: normalized };
  }
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx === -1) {
    return { frontmatter: "", body: normalized };
  }
  return {
    frontmatter: normalized.slice(4, endIdx),
    body: normalized.slice(endIdx + 5),
  };
}

export function parseTodoCandidate(
  folder: string,
  filePath: string,
  mtime: string,
  content: string,
): TodoCandidate | null {
  const filename = filePath.split("/").pop() ?? filePath;
  if (filename === "_任务池.md") return null;

  const { frontmatter, body } = splitFrontmatter(content);
  const doneMatch = frontmatter.match(/^done:\s*(.+)$/m);
  const doneVal = doneMatch ? doneMatch[1].trim().replace(/^["']|["']$/g, "") : null;
  if (doneVal && doneVal !== "null" && doneVal !== "false" && doneVal !== "~") {
    return null;
  }

  let title = filename.replace(/\.md$/i, "");
  let summary = "";
  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("# ") && title === filename.replace(/\.md$/i, "")) {
      title = cleanSnippet(line.slice(2), 80);
      continue;
    }
    if (!summary && !line.startsWith("#") && !line.startsWith("- [") && !line.startsWith("```") && line !== "---") {
      summary = cleanSnippet(line, 100);
      break;
    }
  }

  return { folder, title, path: filePath, mtime, summary };
}

/**
 * Deduplicates incoming cards against existing board cards (by refPath or kind+title)
 * and assigns newly added cards to the unsorted clutter pile (zoneId: null).
 */
export function deduplicateBatchCards(
  existing: SortingCard[],
  candidates: Array<{ kind: SortingCardKind; title: string; note?: string; refPath?: string }>,
  nowIso: string,
): SortingCard[] {
  const existingPaths = new Set(existing.map((c) => c.refPath).filter((p): p is string => Boolean(p)));
  const existingKeys = new Set(existing.map((c) => `${c.kind}::${c.title.trim()}`));

  const added: SortingCard[] = [];
  let seq = 0;
  for (const cand of candidates) {
    const cleanTitle = cand.title.trim();
    if (!cleanTitle) continue;
    if (cand.refPath && existingPaths.has(cand.refPath)) continue;
    const key = `${cand.kind}::${cleanTitle}`;
    if (existingKeys.has(key)) continue;

    if (cand.refPath) existingPaths.add(cand.refPath);
    existingKeys.add(key);

    seq += 1;
    added.push({
      id: `card-${Date.now().toString(36)}-${seq}-${Math.random().toString(36).slice(2, 5)}`,
      kind: cand.kind,
      title: cleanTitle,
      note: (cand.note ?? "").trim(),
      ...(cand.refPath ? { refPath: cand.refPath } : {}),
      zoneId: null,
      createdAt: nowIso,
    });
  }
  return added;
}

function getRegionHint(nx: number, ny: number): string {
  const v = ny < 0.34 ? "偏上" : ny > 0.67 ? "偏下" : "中部";
  const h = nx < 0.34 ? "偏左" : nx > 0.67 ? "偏右" : "居中";
  if (v === "中部" && h === "居中") return "中心区域";
  if (v === "中部") return h;
  if (h === "居中") return v;
  return `${v}/${h}`;
}

export function normalizeScratchpad(scratchpad: ScratchpadState): NormalizedScratchpad {
  const nonEmpty = scratchpad.notes.filter((n) => n.text.trim().length > 0);
  if (nonEmpty.length === 0) {
    return {
      boardId: scratchpad.boardId,
      updatedAt: scratchpad.updatedAt,
      notes: [],
      links: [],
      hasDrawing: scratchpad.strokes.length > 0,
      strokeCount: scratchpad.strokes.length,
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const note of nonEmpty) {
    if (note.x < minX) minX = note.x;
    if (note.x > maxX) maxX = note.x;
    if (note.y < minY) minY = note.y;
    if (note.y > maxY) maxY = note.y;
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;

  const normalizedNotes: NormalizedScratchNote[] = nonEmpty.map((note) => {
    const nx = spanX > 20 ? Math.round(((note.x - minX) / spanX) * 100) / 100 : 0.5;
    const ny = spanY > 20 ? Math.round(((note.y - minY) / spanY) * 100) / 100 : 0.5;
    return {
      id: note.id,
      ...(note.kind ? { kind: note.kind } : {}),
      ...(note.agentLabel ? { agentLabel: note.agentLabel } : {}),
      text: note.text.trim(),
      nx,
      ny,
      regionHint: getRegionHint(nx, ny),
      color: note.color,
      updatedAt: note.updatedAt,
    };
  });

  normalizedNotes.sort((a, b) => (Math.abs(a.ny - b.ny) > 0.08 ? a.ny - b.ny : a.nx - b.nx));

  const noteMap = new Map(normalizedNotes.map((n) => [n.id, n]));
  const links = scratchpad.links
    .filter((l) => noteMap.has(l.fromId) && noteMap.has(l.toId) && l.fromId !== l.toId)
    .map((l) => ({
      fromId: l.fromId,
      toId: l.toId,
      fromText: cleanSnippet(noteMap.get(l.fromId)!.text, 30),
      toText: cleanSnippet(noteMap.get(l.toId)!.text, 30),
    }));

  return {
    boardId: scratchpad.boardId,
    updatedAt: scratchpad.updatedAt,
    notes: normalizedNotes,
    links,
    hasDrawing: scratchpad.strokes.length > 0,
    strokeCount: scratchpad.strokes.length,
  };
}

function escapeXmlAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function formatScratchpadSnapshotMarkdown(
  scratchpad: ScratchpadState,
  now: Date = new Date(),
): string {
  const nowIso = formatLocalIso(now);
  const titleTime = nowIso.slice(0, 19).replace("T", " ");
  const customTitle = scratchpad.title.trim();
  const norm = normalizeScratchpad(scratchpad);

  const lines: string[] = [
    "---",
    "type: brain-scratchpad",
    ...(customTitle ? [`title: "${customTitle.replace(/"/g, '\\"')}"`] : []),
    `createdAt: "${nowIso}"`,
    `boardId: "${scratchpad.boardId}"`,
    `noteCount: ${norm.notes.length}`,
    `linkCount: ${norm.links.length}`,
    `strokeCount: ${norm.strokeCount}`,
    "---",
    "",
    `# ${customTitle || "脑草稿快照"}（${titleTime}）`,
    "",
    "## 纸面文字与位置",
  ];

  if (norm.notes.length === 0) {
    lines.push("- （无文字便签）");
  } else {
    for (const n of norm.notes) {
      const kindMeta = n.kind && n.kind !== "note" ? CARD_KIND_META[n.kind] : null;
      const kindTag = n.agentLabel
        ? ` · ${n.agentLabel}对话`
        : kindMeta
          ? ` · ${kindMeta.label}`
          : "";
      const colorTag = n.color !== "default" ? ` · ${n.color}` : "";
      const body = n.text.replace(/\s*\n+\s*/g, " / ");
      lines.push(`- [${n.regionHint}${kindTag}${colorTag}] ${body}`);
    }
  }

  if (norm.links.length > 0) {
    lines.push("", "## 连线关系");
    for (const l of norm.links) {
      lines.push(`- ${l.fromText} → ${l.toText}`);
    }
  }

  if (scratchpad.strokes.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const stroke of scratchpad.strokes) {
      for (const [x, y] of stroke.points) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (Number.isFinite(minX)) {
      const pad = 16;
      const vx = Math.floor(minX - pad);
      const vy = Math.floor(minY - pad);
      const vw = Math.max(120, Math.ceil(maxX - minX + pad * 2));
      const vh = Math.max(80, Math.ceil(maxY - minY + pad * 2));

      const paths = scratchpad.strokes
        .filter((s) => s.points.length > 0)
        .map((s) => {
          const d = s.points
            .map(([px, py], i) => `${i === 0 ? "M" : "L"}${px} ${py}`)
            .join(" ");
          return `<path d="${d}" fill="none" stroke="${escapeXmlAttr(s.color)}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"/>`;
        });

      lines.push(
        "",
        "## 手绘笔迹",
        "",
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" style="max-width:100%;border:1px solid var(--background-modifier-border);border-radius:8px;">${paths.join("")}</svg>`,
      );
    }
  }

  lines.push("");
  return lines.join("\n");
}

const CANVAS_COLOR_MAP: Record<string, string | undefined> = {
  pink: "1",
  yellow: "3",
  green: "4",
  blue: "5",
  default: undefined,
};

interface CanvasNode {
  id: string;
  type: "text";
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  text: string;
}

interface CanvasEdge {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide: "top" | "right" | "bottom" | "left";
  toSide: "top" | "right" | "bottom" | "left";
  toEnd: "arrow";
}

/**
 * Exports the freeform scratchpad as a native Obsidian JSON Canvas (.canvas) string.
 * Uses type: "text" for all nodes so zero file backlinks or graph edges are created.
 */
export function formatScratchpadCanvasJson(
  scratchpad: ScratchpadState,
  _now: Date = new Date(),
): string {
  const SCALE = 1.35;
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];

  // 1. Place freehand drawing layer first so it renders behind sticky notes
  if (scratchpad.strokes.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const stroke of scratchpad.strokes) {
      for (const [x, y] of stroke.points) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (Number.isFinite(minX)) {
      const pad = 16;
      const sx = Math.round((minX - pad) * SCALE);
      const sy = Math.round((minY - pad) * SCALE);
      const sw = Math.max(160, Math.round((maxX - minX + pad * 2) * SCALE));
      const sh = Math.max(100, Math.round((maxY - minY + pad * 2) * SCALE));

      const paths = scratchpad.strokes
        .filter((s) => s.points.length > 0)
        .map((s) => {
          const d = s.points
            .map(([px, py], i) => `${i === 0 ? "M" : "L"}${Math.round(px * SCALE)} ${Math.round(py * SCALE)}`)
            .join(" ");
          return `<path d="${d}" fill="none" stroke="${escapeXmlAttr(s.color)}" stroke-width="${Math.round(s.width * SCALE * 10) / 10}" stroke-linecap="round" stroke-linejoin="round"/>`;
        });

      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${sx} ${sy} ${sw} ${sh}" width="100%" height="100%">${paths.join("")}</svg>`;
      nodes.push({
        id: "drawing-layer",
        type: "text",
        x: sx,
        y: sy,
        width: sw,
        height: sh,
        text: svg,
      });
    }
  }

  // 2. Sticky notes (filter empty text notes unless they are typed cards with title)
  const validNotes = scratchpad.notes.filter((n) => n.text.trim().length > 0);
  const nodeGeoMap = new Map<string, CanvasNode>();

  for (const note of validNotes) {
    const kindMeta = note.kind && note.kind !== "note" ? CARD_KIND_META[note.kind] : null;
    const badgeLabel = note.agentLabel
      ? `${note.agentLabel}对话`
      : kindMeta
        ? kindMeta.label
        : null;

    const parts: string[] = [];
    if (badgeLabel) parts.push(`**[${badgeLabel}]**`);
    parts.push(note.text.trim());
    if (note.refPath) parts.push(`\`${note.refPath}\``);
    const fullText = parts.join("\n");

    const lineCount = fullText.split("\n").length;
    const width = Math.max(240, Math.round((note.w ?? 195) * SCALE));
    const height = Math.max(100, 60 + lineCount * 24);
    const canvasColor = CANVAS_COLOR_MAP[note.color];

    const cNode: CanvasNode = {
      id: note.id,
      type: "text",
      x: Math.round(note.x * SCALE),
      y: Math.round(note.y * SCALE),
      width,
      height,
      ...(canvasColor ? { color: canvasColor } : {}),
      text: fullText,
    };
    nodes.push(cNode);
    nodeGeoMap.set(note.id, cNode);
  }

  // 3. Directional edges between existing notes
  for (const link of scratchpad.links) {
    const fromN = nodeGeoMap.get(link.fromId);
    const toN = nodeGeoMap.get(link.toId);
    if (!fromN || !toN || link.fromId === link.toId) continue;

    const fx = fromN.x + fromN.width / 2;
    const fy = fromN.y + fromN.height / 2;
    const tx = toN.x + toN.width / 2;
    const ty = toN.y + toN.height / 2;
    const dx = tx - fx;
    const dy = ty - fy;

    let fromSide: CanvasEdge["fromSide"];
    let toSide: CanvasEdge["toSide"];
    if (Math.abs(dx) >= Math.abs(dy)) {
      fromSide = dx >= 0 ? "right" : "left";
      toSide = dx >= 0 ? "left" : "right";
    } else {
      fromSide = dy >= 0 ? "bottom" : "top";
      toSide = dy >= 0 ? "top" : "bottom";
    }

    edges.push({
      id: link.id,
      fromNode: link.fromId,
      toNode: link.toId,
      fromSide,
      toSide,
      toEnd: "arrow",
    });
  }

  return JSON.stringify({ nodes, edges }, null, "\t") + "\n";
}

function formatSortingCardLine(card: SortingCard): string {
  const meta = CARD_KIND_META[card.kind] ?? CARD_KIND_META.misc;
  const kindLabel = card.agentLabel ? `${card.agentLabel}对话` : meta.label;
  const notePart = card.note.trim() ? `（${card.note.trim()}）` : "";
  return `- [${kindLabel}] ${card.title}${notePart}`;
}

export function formatSortingSnapshotMarkdown(
  board: SortingBoardState,
  now: Date = new Date(),
): string {
  const nowIso = formatLocalIso(now);
  const titleTime = nowIso.slice(0, 19).replace("T", " ");
  const zoneIds = new Set(board.zones.map((z) => z.id));
  const sortedCards = board.cards.filter((c) => c.zoneId !== null && zoneIds.has(c.zoneId));
  const unsortedCards = board.cards.filter((c) => c.zoneId === null || !zoneIds.has(c.zoneId));

  const lines: string[] = [
    "---",
    "type: brain-sorting-snapshot",
    `createdAt: "${nowIso}"`,
    `totalCards: ${board.cards.length}`,
    `sortedCards: ${sortedCards.length}`,
    `unsortedCards: ${unsortedCards.length}`,
    "---",
    "",
    `# 杂物分类快照（${titleTime}）`,
    "",
  ];

  let anyZoneRendered = false;
  for (const zone of board.zones) {
    const cardsInZone = board.cards.filter((c) => c.zoneId === zone.id);
    if (cardsInZone.length === 0) continue;
    anyZoneRendered = true;
    lines.push(`## ${zone.title}`);
    if (zone.subtitle.trim()) {
      lines.push(`> ${zone.subtitle.trim()}`);
    }
    for (const c of cardsInZone) {
      lines.push(formatSortingCardLine(c));
    }
    lines.push("");
  }

  if (!anyZoneRendered && unsortedCards.length === 0) {
    lines.push("- （当前分类板为空）", "");
  }

  if (unsortedCards.length > 0) {
    lines.push("## 🌊 思绪浅滩（待分拣）");
    for (const c of unsortedCards) {
      lines.push(formatSortingCardLine(c));
    }
    lines.push("");
  }

  return lines.join("\n");
}
