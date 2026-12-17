import type { PresetProgram } from './types';

export const PRESET_PROGRAMS: PresetProgram[] = [
  {
    id: 'issue-82938',
    name: 'Issue #82938 (Post-MT1 Overestimation)',
    tooltip:
      'After 1st automatic GC, Current Go folds post-MT1 allocs (cycle 3) into active, overestimating live memory until GC 3. CL 870304 reads only cycle 2 non-destructively.',
    code: `// https://github.com/golang/go/issues/82938 — runtime: heap profile reports garbage as in use until the third GC

// allocateUntilGC(1)
SweepTermination()
MarkTermination()
// sink = allocGarbage()
Allocate(Bytes: 7537, Stack: 1)
// report("after 1st GC")
ExportProfile(Name: "after 1st GC")

// allocateUntilGC(2)
SweepTermination()
MarkTermination()
// report("after 2nd GC")
ExportProfile(Name: "after 2nd GC")
Sweep(Bytes: 7537, Stack: 1)

// allocateUntilGC(3)
SweepTermination()
MarkTermination()
// report("after 3rd GC")
ExportProfile(Name: "after 3rd GC")`,
  },
  {
    id: 'issue-81967',
    name: 'Issue #81967 (Frozen Early Profiles)',
    tooltip:
      'Repeated profile exports before the 1st GC freeze at the first snapshot in Current Go because the fallback destructively populates active. CL 870304 reads cycle 2 non-destructively.',
    code: `// https://github.com/golang/go/issues/81967 — runtime: allocation profile is stale when collected multiple times before GC happens
Allocate(Bytes: 100, Stack: 1)
ExportProfile(Name: "before ST 1 (#1)")
Allocate(Bytes: 200, Stack: 1)
ExportProfile(Name: "before ST 1 (#2)")
SweepTermination()
MarkTermination()
SweepComplete()
ExportProfile(Name: "after Sweep 1")
// 2nd GC reaches steady state (publishes cycle 2)
SweepTermination()
MarkTermination()
ExportProfile(Name: "after MT 2")`,
  },
  {
    id: 'mt1-metrics',
    name: 'MT1 Metrics & SweepComplete',
    tooltip:
      'Between MT 1 and MT 2, CL 870304 uses live RSS while sweeping, then switches to MT 1 captured RSS once SweepComplete() finishes sweep phase 1.',
    code: `// Pre-steady-state RSS selection between MT 1 and MT 2
Allocate(Bytes: 100, Stack: 1)
SweepTermination()
MarkTermination(Rss: 120)
// Still sweeping: CL 870304 uses live RSS (180)
ExportProfile(Name: "during Sweep 1", Rss: 180)
Sweep(Bytes: 50, Stack: 1)
SweepComplete()
// Sweep phase 1 done: CL 870304 uses MT 1 RSS (120)
ExportProfile(Name: "after Sweep 1", Rss: 250)
// 2nd GC enters steady state (publishes cycle 2 with MT 1 RSS 120)
SweepTermination()
MarkTermination(Rss: 260)
ExportProfile(Name: "after MT 2", Rss: 300)`,
  },
  {
    id: 'steady-state',
    name: 'Steady State (3 GC Cycles)',
    tooltip:
      'Clean walkthrough of the 3-slot sliding window (Allocating -> Sweeping -> Publishing) across 3 GC cycles.',
    code: `// Baseline 3-cycle walkthrough
Allocate(Bytes: 100, Stack: 1)
Allocate(Bytes: 50, Stack: 2)
SweepTermination()
MarkTermination()
Allocate(Bytes: 50, Stack: 2)
Sweep(Bytes: 50, Stack: 2)
SweepComplete()
ExportProfile(Name: "after Sweep 1")
SweepTermination()
MarkTermination()
Sweep(Bytes: 100, Stack: 1)
SweepComplete()
ExportProfile(Name: "after Sweep 2")
SweepTermination()
MarkTermination()
ExportProfile(Name: "after MT 3")`,
  },
  {
    id: 'runtime-gc',
    name: 'RuntimeGC (Early Publish)',
    tooltip:
      'Manual runtime.GC() finishes sweeping synchronously and publishes cycle 2 immediately.',
    code: `// Manual runtime.GC() publishes cycle 2 immediately
Allocate(Bytes: 100, Stack: 1)
RuntimeGC()
ExportProfile(Name: "after RuntimeGC 1")
Allocate(Bytes: 200, Stack: 1)
ExportProfile(Name: "after post-GC alloc")`,
  },
];
