import { describe, expect, it } from 'vitest';
import { simulateProgram } from './engine';
import { parseProgram } from './parser';
import { PRESET_PROGRAMS } from './presets';
import { decodeUrlState, encodeUrlState } from './urlState';
import { validateProgram } from './validator';

describe('parser & validator', () => {
  it('validates all preset programs', () => {
    for (const preset of PRESET_PROGRAMS) {
      const parsed = parseProgram(preset.code);
      expect(parsed.error, preset.id).toBeNull();
      const validated = validateProgram(parsed.events);
      expect(validated.valid, `${preset.id}: ${validated.error?.message}`).toBe(true);
    }
  });

  it('rejects MarkTermination before SweepTermination', () => {
    const parsed = parseProgram('MarkTermination(Rss: 100)');
    expect(parsed.error).toBeNull();
    const res = validateProgram(parsed.events);
    expect(res.valid).toBe(false);
    expect(res.error?.line).toBe(1);
    expect(res.error?.message).toContain('SweepTermination');
  });

  it('rejects two SweepTerminations in a row', () => {
    const parsed = parseProgram('SweepTermination()\nSweepTermination()');
    const res = validateProgram(parsed.events);
    expect(res.valid).toBe(false);
    expect(res.error?.line).toBe(2);
  });

  it('rejects two MarkTerminations in a row', () => {
    const parsed = parseProgram('SweepTermination()\nMarkTermination()\nMarkTermination()');
    const res = validateProgram(parsed.events);
    expect(res.valid).toBe(false);
    expect(res.error?.line).toBe(3);
  });

  it('rejects Free during marking or before first MT', () => {
    const p1 = parseProgram('Allocate(Bytes: 100, Stack: 1)\nFree(Bytes: 50, Stack: 1)');
    expect(validateProgram(p1.events).valid).toBe(false);

    const p2 = parseProgram(
      'Allocate(Bytes: 100, Stack: 1)\nSweepTermination()\nFree(Bytes: 50, Stack: 1)'
    );
    expect(validateProgram(p2.events).valid).toBe(false);
  });
});

describe('simulator engine', () => {
  it('reproduces Issue #82938 in current mode and fixes it in cl870304 mode', () => {
    const preset = PRESET_PROGRAMS.find((p) => p.id === 'issue-82938')!;
    const { events } = parseProgram(preset.code);

    const curStates = simulateProgram(events, 'current');
    const curFinal = curStates[curStates.length - 1];
    expect(curFinal.exports).toHaveLength(3);
    // Stack 2 in-use: 750 after 1st GC, 750 after 2nd GC, 0 after 3rd GC
    expect(curFinal.exports[0].records[2].allocs - curFinal.exports[0].records[2].frees).toBe(750);
    expect(curFinal.exports[1].records[2].allocs - curFinal.exports[1].records[2].frees).toBe(750);
    expect(curFinal.exports[2].records[2].allocs - curFinal.exports[2].records[2].frees).toBe(0);

    const clStates = simulateProgram(events, 'cl870304');
    const clFinal = clStates[clStates.length - 1];
    expect(clFinal.exports).toHaveLength(3);
    // Stack 2 not leaked into export 1 or 2; net 0 in export 3
    expect(clFinal.exports[0].records[2]).toBeUndefined();
    expect(clFinal.exports[1].records[2]).toBeUndefined();
    expect(clFinal.exports[2].records[2].allocs - clFinal.exports[2].records[2].frees).toBe(0);
  });

  it('reproduces Issue #81967 in current mode and fixes it in cl870304 mode', () => {
    const preset = PRESET_PROGRAMS.find((p) => p.id === 'issue-81967')!;
    const { events } = parseProgram(preset.code);

    const curFinal = simulateProgram(events, 'current').at(-1)!;
    // Current freezes at 100 on Stack 1
    expect(curFinal.exports[0].records[1].allocs).toBe(100);
    expect(curFinal.exports[1].records[1].allocs).toBe(100);
    expect(curFinal.exports[1].records[2]).toBeUndefined();

    const clFinal = simulateProgram(events, 'cl870304').at(-1)!;
    // CL 870304 reflects new allocations non-destructively
    expect(clFinal.exports[0].records[1].allocs).toBe(100);
    expect(clFinal.exports[1].records[1].allocs).toBe(300);
    expect(clFinal.exports[1].records[2].allocs).toBe(50);
  });

  it('uses MT1 RSS after SweepComplete in cl870304 mode', () => {
    const preset = PRESET_PROGRAMS.find((p) => p.id === 'mt1-metrics')!;
    const { events } = parseProgram(preset.code);

    const clFinal = simulateProgram(events, 'cl870304').at(-1)!;
    expect(clFinal.exports[0].rss).toBe(180);
    expect(clFinal.exports[0].rssSource).toBe('live');
    expect(clFinal.exports[1].rss).toBe(120);
    expect(clFinal.exports[1].rssSource).toBe('mt1');
  });
});

describe('urlState', () => {
  it('round-trips mode, pc, and program', () => {
    const state = {
      mode: 'cl870304' as const,
      pc: 4,
      program: 'Allocate(Bytes: 100, Stack: 1)\nSweepTermination()',
    };
    const encoded = encodeUrlState(state);
    expect(decodeUrlState(encoded)).toEqual(state);
  });
});
