import { describe, expect, it } from 'vitest';
import {
  createEditHistory,
  pushHistorySnapshot,
  redoHistory,
  undoHistory,
} from './history';

describe('edit history', () => {
  it('supports push, undo, and redo with program and line snapshots', () => {
    let h = createEditHistory();
    expect(undoHistory(h, { program: 'p0', line: 1 })).toBeNull();
    expect(redoHistory(h, { program: 'p0', line: 1 })).toBeNull();

    h = pushHistorySnapshot(h, { program: 'p0', line: 1 });
    h = pushHistorySnapshot(h, { program: 'p1', line: 2 });

    const u1 = undoHistory(h, { program: 'p2', line: 3 });
    expect(u1).not.toBeNull();
    expect(u1!.snapshot).toEqual({ program: 'p1', line: 2 });
    h = u1!.history;
    expect(h.undoStack).toHaveLength(1);
    expect(h.redoStack).toEqual([{ program: 'p2', line: 3 }]);

    const u2 = undoHistory(h, { program: 'p1', line: 2 });
    expect(u2).not.toBeNull();
    expect(u2!.snapshot).toEqual({ program: 'p0', line: 1 });
    h = u2!.history;
    expect(h.undoStack).toHaveLength(0);
    expect(h.redoStack).toHaveLength(2);

    const r1 = redoHistory(h, { program: 'p0', line: 1 });
    expect(r1).not.toBeNull();
    expect(r1!.snapshot).toEqual({ program: 'p1', line: 2 });
    h = r1!.history;

    const r2 = redoHistory(h, { program: 'p1', line: 2 });
    expect(r2).not.toBeNull();
    expect(r2!.snapshot).toEqual({ program: 'p2', line: 3 });
    h = r2!.history;
    expect(h.redoStack).toHaveLength(0);
  });

  it('clears redo stack when a new edit is pushed', () => {
    let h = createEditHistory();
    h = pushHistorySnapshot(h, { program: 'p0', line: 1 });
    const u1 = undoHistory(h, { program: 'p1', line: 2 })!;
    h = u1.history;
    expect(h.redoStack).toHaveLength(1);

    h = pushHistorySnapshot(h, { program: 'p0', line: 1 });
    expect(h.redoStack).toHaveLength(0);
  });

  it('caps undo stack size', () => {
    let h = createEditHistory();
    for (let i = 0; i < 5; i++) {
      h = pushHistorySnapshot(h, { program: `p${i}`, line: i + 1 }, 3);
    }
    expect(h.undoStack).toEqual([
      { program: 'p2', line: 3 },
      { program: 'p3', line: 4 },
      { program: 'p4', line: 5 },
    ]);
  });
});
