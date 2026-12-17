import type {
  ExportedProfile,
  GCPhase,
  ProfilerMode,
  RingSlot,
  SimEvent,
  SlotRole,
  StackRecord,
  StepState,
  TapeSlot,
} from './types';

export function simulateProgram(events: SimEvent[], mode: ProfilerMode): StepState[] {
  let finalCycle = 0;
  const allStacks = new Set<number>();
  for (const ev of events) {
    if (ev.kind === 'MarkTermination' || ev.kind === 'RuntimeGC') finalCycle += 1;
    else if (ev.kind === 'Allocate' || ev.kind === 'Sweep') allStacks.add(ev.stack);
  }
  const fixedMaxCycle = Math.max(2, finalCycle + 2);

  const sim = new Simulator(mode, fixedMaxCycle, allStacks);
  const states: StepState[] = [sim.snapshot(0, null)];

  for (let i = 0; i < events.length; i++) {
    sim.apply(events[i], i + 1);
    states.push(sim.snapshot(i + 1, events[i]));
  }

  return states;
}

class Simulator {
  private readonly mode: ProfilerMode;
  private readonly fixedMaxCycle: number;
  private phase: GCPhase = 'initial';
  private mProfCycle = 0;
  private publishedCycle: number | null;
  private active: Record<number, StackRecord> = {};
  private tape: Map<number, { records: Record<number, StackRecord>; rss: number | null; published: boolean }> =
    new Map();
  private stacks: Set<number> = new Set();
  private exports: ExportedProfile[] = [];

  constructor(mode: ProfilerMode, fixedMaxCycle: number, initialStacks: Set<number>) {
    this.mode = mode;
    this.fixedMaxCycle = fixedMaxCycle;
    this.publishedCycle = mode === 'current' ? 0 : null;
    for (const s of initialStacks) {
      this.stacks.add(s);
    }
    for (let c = 0; c <= fixedMaxCycle; c++) {
      this.ensureSlot(c);
    }
  }

  apply(ev: SimEvent, pc: number): void {
    switch (ev.kind) {
      case 'Allocate':
        this.stacks.add(ev.stack);
        this.addAlloc(this.mProfCycle + 2, ev.stack, ev.bytes);
        break;

      case 'Sweep':
        this.stacks.add(ev.stack);
        this.addFree(this.mProfCycle + 1, ev.stack, ev.bytes);
        break;

      case 'SweepTermination':
        this.phase = 'marking';
        break;

      case 'MarkTermination':
        this.advanceAndPublish(ev.rss);
        this.phase = 'sweeping';
        break;

      case 'SweepComplete':
        this.phase = 'sweep_done';
        break;

      case 'RuntimeGC':
        // Synchronous GC: ST -> MT (advances cycle once, captures RSS, publishes C)
        // -> synchronous full sweep -> mProf_PostSweep (publishes C+1 without advancing).
        this.advanceAndPublish(ev.rss);
        this.postSweep();
        this.phase = 'sweep_done';
        break;

      case 'ExportProfile':
        this.exportProfile(ev, pc);
        break;
    }
  }

  private advanceAndPublish(rss: number | null): void {
    this.mProfCycle += 1;
    this.ensureSlot(this.mProfCycle + 2);
    if (rss !== null) {
      this.ensureSlot(this.mProfCycle + 1).rss = rss;
    }
    if (this.shouldPublish(this.mProfCycle)) {
      this.publishCycle(this.mProfCycle);
    }
  }

  private postSweep(): void {
    const cycle = this.mProfCycle + 1;
    if (this.shouldPublish(cycle)) {
      this.publishCycle(cycle);
    }
  }

  private shouldPublish(cycle: number): boolean {
    if (this.publishedCycle === null) {
      // CL 870304: cycle 1 is always empty; cycle 2 is the first complete cycle.
      return cycle === 2;
    }
    return this.publishedCycle + 1 === cycle;
  }

  private publishCycle(cycle: number): void {
    const slot = this.ensureSlot(cycle);
    for (const [stackStr, rec] of Object.entries(slot.records)) {
      const stack = Number(stackStr);
      const act = this.ensureActive(stack);
      act.allocs += rec.allocs;
      act.frees += rec.frees;
      // Go zeroes .allocs on publish and retains .frees for 1 cycle (FreedLastGC).
      rec.allocs = 0;
    }
    slot.published = true;

    // Clear the previous published cycle's retained .frees.
    if (cycle > 0) {
      const prev = this.tape.get(cycle - 1);
      if (prev) {
        for (const rec of Object.values(prev.records)) {
          rec.frees = 0;
        }
      }
    }

    this.publishedCycle = cycle;
  }

  private exportProfile(ev: Extract<SimEvent, { kind: 'ExportProfile' }>, pc: number): void {
    const exportIndex = this.exports.length + 1;

    if (this.mode === 'current') {
      const isClear = Object.values(this.active).every((r) => r.allocs === 0 && r.frees === 0);
      let note = 'Read active';

      if (isClear) {
        // Destructive fallback: folds ALL 3 live future slots into active and zeroes them.
        for (let c = this.mProfCycle; c <= this.mProfCycle + 2; c++) {
          const slot = this.ensureSlot(c);
          for (const [stackStr, rec] of Object.entries(slot.records)) {
            const stack = Number(stackStr);
            const act = this.ensureActive(stack);
            act.allocs += rec.allocs;
            act.frees += rec.frees;
            rec.allocs = 0;
            rec.frees = 0;
          }
        }
        const pubSlot = this.ensureSlot(this.publishedCycle ?? 0);
        pubSlot.rss = ev.rss;
        note = 'Fallback: folded all future[0..2] into active';
      }

      const pubSlot = this.ensureSlot(this.publishedCycle ?? 0);
      this.exports.push({
        exportIndex,
        name: ev.name,
        pc,
        line: ev.line,
        records: cloneRecords(this.active),
        rss: pubSlot.rss,
        rssSource: pubSlot.rss !== null ? (isClear ? 'live' : 'published') : 'none',
        note,
      });
      return;
    }

    // CL 870304 (PS7)
    if (this.publishedCycle !== null) {
      const pubSlot = this.ensureSlot(this.publishedCycle);
      this.exports.push({
        exportIndex,
        name: ev.name,
        pc,
        line: ev.line,
        records: cloneRecords(this.active),
        rss: pubSlot.rss,
        rssSource: pubSlot.rss !== null ? 'published' : 'none',
        note: `Steady state (cycle ${this.publishedCycle})`,
      });
      return;
    }

    // Pre-steady-state: read cycle 2 non-destructively (excludes post-MT1 cycle 3 allocs).
    const slot2 = this.ensureSlot(2);
    const isSweepDone = this.phase === 'sweep_done' || this.phase === 'marking';
    const useMt1Metrics = this.mProfCycle === 1 && isSweepDone;
    const rss = useMt1Metrics ? slot2.rss : ev.rss;
    const rssSource = useMt1Metrics
      ? slot2.rss !== null
        ? 'mt1'
        : 'none'
      : ev.rss !== null
        ? 'live'
        : 'none';
    const note = useMt1Metrics
      ? 'Pre-steady-state: non-destructive slot 2 + MT 1 RSS'
      : 'Pre-steady-state: non-destructive slot 2 + live RSS';

    this.exports.push({
      exportIndex,
      name: ev.name,
      pc,
      line: ev.line,
      records: cloneRecords(slot2.records),
      rss,
      rssSource,
      note,
    });
  }

  private ensureSlot(cycle: number) {
    let slot = this.tape.get(cycle);
    if (!slot) {
      slot = { records: {}, rss: null, published: false };
      this.tape.set(cycle, slot);
    }
    return slot;
  }

  private ensureActive(stack: number): StackRecord {
    let rec = this.active[stack];
    if (!rec) {
      rec = { allocs: 0, frees: 0 };
      this.active[stack] = rec;
    }
    return rec;
  }

  private addAlloc(cycle: number, stack: number, bytes: number): void {
    const slot = this.ensureSlot(cycle);
    const rec = slot.records[stack] ?? (slot.records[stack] = { allocs: 0, frees: 0 });
    rec.allocs += bytes;
  }

  private addFree(cycle: number, stack: number, bytes: number): void {
    const slot = this.ensureSlot(cycle);
    const rec = slot.records[stack] ?? (slot.records[stack] = { allocs: 0, frees: 0 });
    rec.frees += bytes;
  }

  private roleFor(cycle: number): SlotRole {
    if (cycle === this.mProfCycle) return 'publishing';
    if (cycle === this.mProfCycle + 1) return 'sweeping';
    if (cycle === this.mProfCycle + 2) return 'allocating';
    return null;
  }

  snapshot(pc: number, lastEvent: SimEvent | null): StepState {
    const maxCycle = Math.max(this.fixedMaxCycle, this.mProfCycle + 2);
    const tapeSlots: TapeSlot[] = [];
    const metrics: Record<number, number | null> = {};

    for (let c = 0; c <= maxCycle; c++) {
      const slot = this.ensureSlot(c);
      tapeSlots.push({
        cycle: c,
        records: cloneRecords(slot.records),
        rss: slot.rss,
        role: this.roleFor(c),
        published: slot.published,
      });
      metrics[c] = slot.rss;
    }

    const ringArr: RingSlot[] = [0, 1, 2].map((idx) => ({
      index: idx as 0 | 1 | 2,
      cycle: idx,
      role: null,
      records: {},
      rss: null,
    }));

    for (let c = this.mProfCycle; c <= this.mProfCycle + 2; c++) {
      const idx = (c % 3) as 0 | 1 | 2;
      const slot = this.ensureSlot(c);
      ringArr[idx] = {
        index: idx,
        cycle: c,
        role: this.roleFor(c),
        records: cloneRecords(slot.records),
        rss: slot.rss,
      };
    }

    return {
      pc,
      lastEvent,
      phase: this.phase,
      mProfCycle: this.mProfCycle,
      publishedCycle: this.publishedCycle,
      active: cloneRecords(this.active),
      tape: tapeSlots,
      ring: ringArr as [RingSlot, RingSlot, RingSlot],
      stacks: Array.from(this.stacks).sort((a, b) => a - b),
      exports: this.exports.map((e) => ({ ...e, records: cloneRecords(e.records) })),
      metrics,
    };
  }
}

function cloneRecords(src: Record<number, StackRecord>): Record<number, StackRecord> {
  const out: Record<number, StackRecord> = {};
  for (const [k, v] of Object.entries(src)) {
    out[Number(k)] = { allocs: v.allocs, frees: v.frees };
  }
  return out;
}
