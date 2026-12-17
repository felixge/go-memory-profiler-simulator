export interface HistorySnapshot {
  program: string;
  line: number;
}

export interface EditHistory {
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
}

export const MAX_HISTORY_ENTRIES = 200;

export function createEditHistory(): EditHistory {
  return { undoStack: [], redoStack: [] };
}

export function pushHistorySnapshot(
  history: EditHistory,
  snapshot: HistorySnapshot,
  maxEntries = MAX_HISTORY_ENTRIES,
): EditHistory {
  const nextUndo = [...history.undoStack, snapshot];
  if (nextUndo.length > maxEntries) {
    nextUndo.splice(0, nextUndo.length - maxEntries);
  }
  return {
    undoStack: nextUndo,
    redoStack: [],
  };
}

export function undoHistory(
  history: EditHistory,
  current: HistorySnapshot,
): { history: EditHistory; snapshot: HistorySnapshot } | null {
  if (history.undoStack.length === 0) return null;
  const snapshot = history.undoStack[history.undoStack.length - 1];
  return {
    snapshot,
    history: {
      undoStack: history.undoStack.slice(0, -1),
      redoStack: [...history.redoStack, current],
    },
  };
}

export function redoHistory(
  history: EditHistory,
  current: HistorySnapshot,
): { history: EditHistory; snapshot: HistorySnapshot } | null {
  if (history.redoStack.length === 0) return null;
  const snapshot = history.redoStack[history.redoStack.length - 1];
  return {
    snapshot,
    history: {
      undoStack: [...history.undoStack, current],
      redoStack: history.redoStack.slice(0, -1),
    },
  };
}
