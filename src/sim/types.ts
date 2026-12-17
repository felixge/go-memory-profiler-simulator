export type ProfilerMode = 'current' | 'cl870304';

export type GCPhase = 'initial' | 'marking' | 'sweeping' | 'sweep_done';

export type SimEvent =
  | { kind: 'Allocate'; bytes: number; stack: number; line: number }
  | { kind: 'Sweep'; bytes: number; stack: number; line: number }
  | { kind: 'SweepTermination'; line: number }
  | { kind: 'MarkTermination'; rss: number | null; line: number }
  | { kind: 'SweepComplete'; line: number }
  | { kind: 'RuntimeGC'; rss: number | null; line: number }
  | { kind: 'ExportProfile'; name: string | null; rss: number | null; line: number };

export interface ProgramError {
  line: number; // 1-indexed line number in the editor
  eventIndex: number | null; // 0-indexed event index, or null for parse error
  message: string;
}

export interface ParseResult {
  events: SimEvent[];
  error: ProgramError | null;
}

export interface ValidationResult {
  valid: boolean;
  error: ProgramError | null;
}

export interface StackRecord {
  allocs: number;
  frees: number;
}

export type SlotRole = 'publishing' | 'sweeping' | 'allocating' | null;

export interface TapeSlot {
  cycle: number;
  records: Record<number, StackRecord>;
  rss: number | null;
  role: SlotRole;
  published: boolean;
}

export interface RingSlot {
  index: 0 | 1 | 2;
  cycle: number;
  role: SlotRole;
  records: Record<number, StackRecord>;
  rss: number | null;
}

export interface ExportedProfile {
  exportIndex: number;
  name: string | null;
  pc: number;
  line: number;
  records: Record<number, StackRecord>;
  rss: number | null;
  rssSource: 'published' | 'mt1' | 'live' | 'none';
  note: string;
}

export interface StepState {
  pc: number; // 0 = initial state before any event, k = after event k-1
  lastEvent: SimEvent | null;
  phase: GCPhase;
  mProfCycle: number;
  publishedCycle: number | null; // null = unpublished (CL 870304 sentinel)
  active: Record<number, StackRecord>;
  tape: TapeSlot[];
  ring: [RingSlot, RingSlot, RingSlot];
  stacks: number[];
  exports: ExportedProfile[];
  metrics: Record<number, number | null>;
}

export interface PresetProgram {
  id: string;
  name: string;
  tooltip: string;
  code: string;
}
