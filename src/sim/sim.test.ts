import { describe, expect, it } from 'vitest';
import { simulateProgram } from './engine';
import { parseProgram } from './parser';
import { PRESET_PROGRAMS } from './presets';
import { decodeUrlState, encodeUrlState } from './urlState';
import { validateProgram } from './validator';

describe('parser & validator', () => {
  it('validates all preset programs and reaches steady state in both modes', () => {
    for (const preset of PRESET_PROGRAMS) {
      const parsed = parseProgram(preset.code);
      expect(parsed.error, preset.id).toBeNull();
      const validated = validateProgram(parsed.events);
      expect(validated.valid, `${preset.id}: ${validated.error?.message}`).toBe(true);
      for (const mode of ['current', 'cl870304'] as const) {
        const final = simulateProgram(parsed.events, mode).at(-1)!;
        expect(final.publishedCycle, `${preset.id} (${mode})`).not.toBeNull();
        expect(final.publishedCycle!, `${preset.id} (${mode})`).toBeGreaterThanOrEqual(2);
      }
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

  it('rejects Sweep during marking or before first MT', () => {
    const p1 = parseProgram('Allocate(Bytes: 100, Stack: 1)\nSweep(Bytes: 50, Stack: 1)');
    expect(validateProgram(p1.events).valid).toBe(false);

    const p2 = parseProgram(
      'Allocate(Bytes: 100, Stack: 1)\nSweepTermination()\nSweep(Bytes: 50, Stack: 1)'
    );
    expect(validateProgram(p2.events).valid).toBe(false);
  });
  it('rejects Sweep of objects allocated during marking (allocate-black)', () => {
    const parsed = parseProgram(
      'SweepTermination()\nAllocate(Bytes: 100, Stack: 1)\nMarkTermination(Rss: 100)\nSweep(Bytes: 100, Stack: 1)'
    );
    expect(parsed.error).toBeNull();
    const res = validateProgram(parsed.events);
    expect(res.valid).toBe(false);
    expect(res.error?.line).toBe(4);
  });
});

describe('simulator engine', () => {
  it('reproduces Issue #82938 in current mode and fixes it in cl870304 mode', () => {
    const preset = PRESET_PROGRAMS.find((p) => p.id === 'issue-82938')!;
    const { events } = parseProgram(preset.code);

    const curStates = simulateProgram(events, 'current');
    const curFinal = curStates[curStates.length - 1];
    expect(curFinal.exports).toHaveLength(3);
    // Stack 1 in-use: 7537 after 1st GC, 7537 after 2nd GC, 0 after 3rd GC
    expect(curFinal.exports[0].records[1].allocs - curFinal.exports[0].records[1].frees).toBe(7537);
    expect(curFinal.exports[1].records[1].allocs - curFinal.exports[1].records[1].frees).toBe(7537);
    expect(curFinal.exports[2].records[1].allocs - curFinal.exports[2].records[1].frees).toBe(0);

    const clStates = simulateProgram(events, 'cl870304');
    const clFinal = clStates[clStates.length - 1];
    expect(clFinal.exports).toHaveLength(3);
    // Stack 1 not leaked into export 1 or 2; net 0 in export 3
    expect(clFinal.exports[0].records[1]).toBeUndefined();
    expect(clFinal.exports[1].records[1]).toBeUndefined();
    expect(clFinal.exports[2].records[1].allocs - clFinal.exports[2].records[1].frees).toBe(0);
  });

  it('reproduces Issue #81967 in current mode and fixes it in cl870304 mode', () => {
    const preset = PRESET_PROGRAMS.find((p) => p.id === 'issue-81967')!;
    const { events } = parseProgram(preset.code);

    const curFinal = simulateProgram(events, 'current').at(-1)!;
    // Current freezes at 100 on Stack 1
    expect(curFinal.exports[0].records[1].allocs).toBe(100);
    expect(curFinal.exports[1].records[1].allocs).toBe(100);

    const clFinal = simulateProgram(events, 'cl870304').at(-1)!;
    // CL 870304 reflects new allocations non-destructively
    expect(clFinal.exports[0].records[1].allocs).toBe(100);
    expect(clFinal.exports[1].records[1].allocs).toBe(300);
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

  it('uses MT1 RSS during GC 2 marking phase in cl870304 mode', () => {
    const { events } = parseProgram(
      'Allocate(Bytes: 100, Stack: 1)\nSweepTermination()\nMarkTermination(Rss: 120)\nSweepTermination()\nExportProfile(Name: "during mark 2", Rss: 250)'
    );
    const clFinal = simulateProgram(events, 'cl870304').at(-1)!;
    expect(clFinal.exports[0].rss).toBe(120);
    expect(clFinal.exports[0].rssSource).toBe('mt1');
  });

  it('RuntimeGC advances mProfCycle once and publishes C+1 via postSweep without double-counting', () => {
    const { events } = parseProgram(
      'Allocate(Bytes: 100, Stack: 1)\nRuntimeGC(Rss: 100)\nAllocate(Bytes: 200, Stack: 2)\nSweepTermination()\nMarkTermination(Rss: 300)\nExportProfile(Name: "after MT 2", Rss: 300)'
    );
    for (const mode of ['current', 'cl870304'] as const) {
      const states = simulateProgram(events, mode);
      const afterRtGc = states[2];
      expect(afterRtGc.mProfCycle).toBe(1);
      expect(afterRtGc.publishedCycle).toBe(2);
      // Post-RuntimeGC alloc lands in cycle 3 (mProfCycle + 2 = 3)
      const afterAlloc2 = states[3];
      expect(afterAlloc2.tape[3].records[2]?.allocs).toBe(200);
      // Subsequent MT advances mProfCycle 1 -> 2, skips re-publishing cycle 2, preserves RSS 100
      const final = states.at(-1)!;
      expect(final.mProfCycle).toBe(2);
      expect(final.publishedCycle).toBe(2);
      expect(final.exports[0].rss).toBe(100);
    }
  });
});

describe('urlState', () => {
  it('round-trips line and program without mode param', () => {
    const state = {
      line: 4,
      program: 'Allocate(Bytes: 100, Stack: 1)\nSweepTermination()',
    };
    const encoded = encodeUrlState(state);
    expect(encoded).not.toContain('m=');
    expect(decodeUrlState(encoded)).toEqual(state);
  });

  it('decodes legacy URLs that include a mode param', () => {
    const state = {
      line: 2,
      program: 'Allocate(Bytes: 100, Stack: 1)',
    };
    const legacy = `${encodeUrlState(state)}&m=cur`;
    expect(decodeUrlState(legacy)).toEqual(state);
  });
});
