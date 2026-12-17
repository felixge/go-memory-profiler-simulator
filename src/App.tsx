import { For, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import { ExportsSidebar } from './components/ExportsSidebar';
import { ProfilerState } from './components/ProfilerState';
import { ProgramEditor } from './components/ProgramEditor';
import { simulateProgram } from './sim/engine';
import { parseProgram } from './sim/parser';
import { PRESET_PROGRAMS } from './sim/presets';
import type { ProfilerMode, StepState } from './sim/types';
import { decodeUrlState, encodeUrlState } from './sim/urlState';
import { validateProgram } from './sim/validator';

function initialUrlState() {
  const fromUrl = decodeUrlState(window.location.hash);
  if (fromUrl) return fromUrl;
  const code = PRESET_PROGRAMS[0].code;
  return {
    mode: 'current' as ProfilerMode,
    pc: parseProgram(code).events.length,
    program: code,
  };
}

export function App() {
  const init = initialUrlState();
  const [mode, setMode] = createSignal<ProfilerMode>(init.mode);
  const [program, setProgram] = createSignal<string>(init.program);
  const [pc, setPc] = createSignal<number>(init.pc);

  let editDebounce: number | undefined;

  const pushUrl = (nextMode: ProfilerMode, nextPc: number, nextProgram: string) => {
    const hash = encodeUrlState({ mode: nextMode, pc: nextPc, program: nextProgram });
    if (window.location.hash !== hash) {
      window.history.pushState(null, '', hash);
    }
  };

  onMount(() => {
    // Ensure initial URL has encoded state without adding an extra history entry.
    const hash = encodeUrlState({ mode: mode(), pc: pc(), program: program() });
    if (window.location.hash !== hash) {
      window.history.replaceState(null, '', hash);
    }

    const onPopState = () => {
      const decoded = decodeUrlState(window.location.hash);
      if (!decoded) return;
      clearTimeout(editDebounce);
      setMode(decoded.mode);
      setProgram(decoded.program);
      setPc(decoded.pc);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepTo(pc() + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepTo(pc() - 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        stepTo(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        stepTo(maxPc());
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => {
      clearTimeout(editDebounce);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
    });
  });

  const parsed = createMemo(() => parseProgram(program()));

  const validation = createMemo(() => {
    if (parsed().error) {
      return { valid: false, error: parsed().error };
    }
    return validateProgram(parsed().events);
  });

  const error = createMemo(() => validation().error);

  const states = createMemo<StepState[]>(() => {
    const evs = parsed().events;
    const err = error();
    // If invalid, simulate only up to the event before the first invalid one.
    const validPrefix = err && err.eventIndex !== null ? evs.slice(0, err.eventIndex) : err ? [] : evs;
    return simulateProgram(validPrefix, mode());
  });

  const maxPc = createMemo(() => Math.max(0, states().length - 1));
  const clampedPc = createMemo(() => Math.min(Math.max(0, pc()), maxPc()));
  const currentState = createMemo(() => states()[clampedPc()]);
  const hasRss = createMemo(() =>
    parsed().events.some(
      (ev) =>
        (ev.kind === 'MarkTermination' || ev.kind === 'RuntimeGC' || ev.kind === 'ExportProfile') &&
        ev.rss !== null
    )
  );

  const activePresetId = createMemo(() => {
    const match = PRESET_PROGRAMS.find((p) => p.code === program());
    return match ? match.id : '';
  });

  const stepTo = (target: number) => {
    const clamped = Math.min(Math.max(0, target), maxPc());
    if (clamped === clampedPc() && clamped === pc()) return;
    setPc(clamped);
    pushUrl(mode(), clamped, program());
  };

  const handleModeChange = (next: ProfilerMode) => {
    if (next === mode()) return;
    setMode(next);
    pushUrl(next, clampedPc(), program());
  };

  const handlePresetChange = (id: string) => {
    if (id === '__new__') {
      clearTimeout(editDebounce);
      setProgram('');
      setPc(0);
      pushUrl(mode(), 0, '');
      return;
    }
    const preset = PRESET_PROGRAMS.find((p) => p.id === id);
    if (!preset) return;
    clearTimeout(editDebounce);
    const endPc = parseProgram(preset.code).events.length;
    setProgram(preset.code);
    setPc(endPc);
    pushUrl(mode(), endPc, preset.code);
  };

  const handleProgramChange = (next: string, immediateHistory = false) => {
    setProgram(next);
    clearTimeout(editDebounce);
    if (immediateHistory) {
      pushUrl(mode(), clampedPc(), next);
    } else {
      editDebounce = window.setTimeout(() => {
        pushUrl(mode(), clampedPc(), next);
      }, 400);
    }
  };

  return (
    <div class="app">
      <header class="topbar">
        <div class="topbar-left">
          <h1 class="app-title" title="Interactive Go mprof.go memory profiler simulator">
            Go MemProf Sim
          </h1>

          <select
            class="preset-select"
            value={activePresetId()}
            title="Load a preset program (GH issues & scenarios)"
            onChange={(e) => handlePresetChange(e.currentTarget.value)}
          >
            <option value="" disabled>
              Custom program
            </option>
            <option value="__new__" title="Start with an empty program">
              + New Program
            </option>
            <For each={PRESET_PROGRAMS}>
              {(p) => (
                <option value={p.id} title={p.tooltip}>
                  {p.name}
                </option>
              )}
            </For>
          </select>

          <div class="mode-switch" role="group" aria-label="Implementation">
            <button
              type="button"
              class={`mode-btn ${mode() === 'current' ? 'is-active' : ''}`}
              title="Current Go mprof.go (before CL 870304): destructive clear fallback, publishes cycle 1"
              onClick={() => handleModeChange('current')}
            >
              Current
            </button>
            <button
              type="button"
              class={`mode-btn ${mode() === 'cl870304' ? 'is-active' : ''}`}
              title="CL 870304 (PS7): mProfCycleUnpublished sentinel, publishes starting at cycle 2, non-destructive pre-steady-state reads"
              onClick={() => handleModeChange('cl870304')}
            >
              CL 870304
            </button>
          </div>
        </div>

        <div class="topbar-right">
          <div class="step-controls" role="group" aria-label="Step controls">
            <button type="button" class="step-btn" title="Reset to PC 0" disabled={clampedPc() === 0} onClick={() => stepTo(0)}>
              |&lt;
            </button>
            <button type="button" class="step-btn" title="Previous step (Left Arrow)" disabled={clampedPc() === 0} onClick={() => stepTo(clampedPc() - 1)}>
              &lt;
            </button>
            <span class="pc-pill" title="Program Counter (events executed / total valid events)">
              PC {clampedPc()}/{maxPc()}
            </span>
            <button type="button" class="step-btn" title="Next step (Right Arrow)" disabled={clampedPc() >= maxPc()} onClick={() => stepTo(clampedPc() + 1)}>
              &gt;
            </button>
            <button type="button" class="step-btn" title="Jump to end" disabled={clampedPc() >= maxPc()} onClick={() => stepTo(maxPc())}>
              &gt;|
            </button>
          </div>

          <div class="status-pills">
            <span class="pill" title="Current mProfCycle (C)">
              C={currentState().mProfCycle}
            </span>
            <span class="pill" title="Last published cycle (or Unpub before steady state in CL 870304)">
              Pub={currentState().publishedCycle === null ? 'Unpub' : currentState().publishedCycle}
            </span>
            <span class={`pill phase-${currentState().phase}`} title="Current GC state-machine phase">
              {currentState().phase}
            </span>
          </div>
        </div>
      </header>

      <div class="shortcut-bar">
        <span><kbd>←</kbd><kbd>→</kbd> Step</span>
        <span><kbd>Home</kbd><kbd>End</kbd> Start / End</span>
        <span><kbd>Click line number</kbd> Jump to PC</span>
        <span><kbd>Browser Back / Fwd</kbd> History</span>
      </div>

      <main class="workspace">
        <div class="upper-grid">
          <ProgramEditor
            program={program()}
            events={parsed().events}
            pc={clampedPc()}
            error={error()}
            onProgramChange={handleProgramChange}
            onSelectPc={stepTo}
          />
          <ExportsSidebar
            exports={currentState().exports}
            stacks={currentState().stacks}
            showRss={hasRss()}
            onSelectPc={stepTo}
          />
        </div>

        <ProfilerState state={currentState()} showRss={hasRss()} />
      </main>
    </div>
  );
}
