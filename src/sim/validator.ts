import type { GCPhase, SimEvent, ValidationResult } from './types';

type EventKind = SimEvent['kind'];

interface Transition {
  next: GCPhase;
}

const TRANSITIONS: Record<GCPhase, Partial<Record<EventKind, Transition>>> = {
  initial: {
    Allocate: { next: 'initial' },
    ExportProfile: { next: 'initial' },
    SweepTermination: { next: 'marking' },
    RuntimeGC: { next: 'sweep_done' },
  },
  marking: {
    Allocate: { next: 'marking' },
    ExportProfile: { next: 'marking' },
    MarkTermination: { next: 'sweeping' },
  },
  sweeping: {
    Allocate: { next: 'sweeping' },
    Sweep: { next: 'sweeping' },
    ExportProfile: { next: 'sweeping' },
    SweepComplete: { next: 'sweep_done' },
    SweepTermination: { next: 'marking' },
    RuntimeGC: { next: 'sweep_done' },
  },
  sweep_done: {
    Allocate: { next: 'sweep_done' },
    ExportProfile: { next: 'sweep_done' },
    SweepTermination: { next: 'marking' },
    RuntimeGC: { next: 'sweep_done' },
  },
};

export function getPhaseBeforeLine(events: SimEvent[], line: number): GCPhase {
  let phase: GCPhase = 'initial';
  for (const ev of events) {
    if (ev.line >= line) break;
    const transition = TRANSITIONS[phase][ev.kind];
    if (!transition) break;
    phase = transition.next;
  }
  return phase;
}

export function isEventValidInPhase(phase: GCPhase, kind: EventKind): boolean {
  return Boolean(TRANSITIONS[phase][kind]);
}

export function validateProgram(events: SimEvent[]): ValidationResult {
  let phase: GCPhase = 'initial';
  // Bytes allocated before the most recent MarkTermination and not yet freed.
  const sweepableByStack: Record<number, number> = {};
  // Bytes allocated since the most recent MarkTermination (not yet marked).
  const unmarkedByStack: Record<number, number> = {};

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const transition = TRANSITIONS[phase][ev.kind];
    if (!transition) {
      return {
        valid: false,
        error: {
          line: ev.line,
          eventIndex: i,
          message: explainInvalidTransition(phase, ev.kind),
        },
      };
    }

    if (ev.kind === 'Allocate') {
      unmarkedByStack[ev.stack] = (unmarkedByStack[ev.stack] ?? 0) + ev.bytes;
    } else if (ev.kind === 'SweepTermination' || ev.kind === 'RuntimeGC') {
      // Objects allocated before SweepTermination can be swept after the next MarkTermination;
      // objects allocated during marking are allocated black and survive that sweep phase.
      for (const [stackStr, bytes] of Object.entries(unmarkedByStack)) {
        const stack = Number(stackStr);
        sweepableByStack[stack] = (sweepableByStack[stack] ?? 0) + bytes;
        unmarkedByStack[stack] = 0;
      }
    } else if (ev.kind === 'Sweep') {
      const available = sweepableByStack[ev.stack] ?? 0;
      if (ev.bytes > available) {
        return {
          valid: false,
          error: {
            line: ev.line,
            eventIndex: i,
            message: `Cannot Sweep ${ev.bytes} bytes at Stack ${ev.stack}: only ${available} sweepable bytes were allocated before the last SweepTermination.`,
          },
        };
      }
      sweepableByStack[ev.stack] = available - ev.bytes;
    }

    phase = transition.next;
  }

  return { valid: true, error: null };
}

function explainInvalidTransition(phase: GCPhase, kind: EventKind): string {
  switch (phase) {
    case 'initial':
      if (kind === 'MarkTermination') {
        return 'MarkTermination() cannot occur before SweepTermination() (ST starts a GC cycle).';
      }
      if (kind === 'Sweep') {
        return 'Sweep() cannot occur before the first MarkTermination() (no sweep phase has started yet).';
      }
      if (kind === 'SweepComplete') {
        return 'SweepComplete() cannot occur before a sweep phase has started.';
      }
      break;
    case 'marking':
      if (kind === 'SweepTermination') {
        return 'SweepTermination() cannot occur twice in a row; expected MarkTermination() next.';
      }
      if (kind === 'Sweep') {
        return 'Sweep() cannot occur during marking (sweeping finished at SweepTermination).';
      }
      if (kind === 'SweepComplete') {
        return 'SweepComplete() cannot occur during marking.';
      }
      if (kind === 'RuntimeGC') {
        return 'RuntimeGC() cannot occur during marking; finish the current cycle with MarkTermination() first.';
      }
      break;
    case 'sweeping':
      if (kind === 'MarkTermination') {
        return 'MarkTermination() cannot occur twice in a row; expected SweepTermination() first.';
      }
      break;
    case 'sweep_done':
      if (kind === 'Sweep') {
        return 'Sweep() cannot occur after SweepComplete() (no remaining spans to sweep until next MarkTermination).';
      }
      if (kind === 'MarkTermination') {
        return 'MarkTermination() cannot occur without SweepTermination() first.';
      }
      if (kind === 'SweepComplete') {
        return 'SweepComplete() cannot occur twice in the same sweep phase.';
      }
      break;
  }
  return `${kind}() is not allowed in phase "${phase}".`;
}
