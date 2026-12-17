import { For, Show, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import { ExportsSidebar } from './components/ExportsSidebar';
import { ProfilerState } from './components/ProfilerState';
import { ProgramEditor, type ProgramEditorActions } from './components/ProgramEditor';
import { ShareModal } from './components/ShareModal';
import { simulateProgram } from './sim/engine';
import {
  createEditHistory,
  pushHistorySnapshot,
  redoHistory,
  undoHistory,
  type EditHistory,
} from './sim/history';
import { parseProgram } from './sim/parser';
import { PRESET_PROGRAMS } from './sim/presets';
import type { StepState } from './sim/types';
import { decodeUrlState, encodeUrlState } from './sim/urlState';
import { validateProgram } from './sim/validator';

function initialUrlState() {
  const fromUrl = decodeUrlState(window.location.hash);
  if (fromUrl) return fromUrl;
  const code = PRESET_PROGRAMS[0].code;
  return {
    line: code.split('\n').length,
    program: code,
  };
}

export function App() {
  const init = initialUrlState();
  const [program, setProgram] = createSignal<string>(init.program);
  const [line, setLine] = createSignal<number>(init.line);
  const [editorFocused, setEditorFocused] = createSignal<boolean>(false);
  const [shareOpen, setShareOpen] = createSignal(false);
  const [shareUrl, setShareUrl] = createSignal('');
  const [history, setHistory] = createSignal<EditHistory>(createEditHistory());

  let editDebounce: number | undefined;
  let typingBurstActive = false;
  let editorActions: ProgramEditorActions | undefined;
  let pendingKey: string | null = null;
  let pendingKeyTimer: number | undefined;
  let lastNormalEdit: 'dd' | 'dG' | null = null;

  const canUndo = createMemo(() => history().undoStack.length > 0);
  const canRedo = createMemo(() => history().redoStack.length > 0);

  const clearPendingKey = () => {
    pendingKey = null;
    clearTimeout(pendingKeyTimer);
  };

  const pushUrl = (nextLine: number, nextProgram: string) => {
    const hash = encodeUrlState({ line: nextLine, program: nextProgram });
    if (window.location.hash !== hash) {
      window.history.pushState(null, '', hash);
    }
  };

  onMount(() => {
    // Ensure initial URL has encoded state without adding an extra history entry.
    const hash = encodeUrlState({ line: line(), program: program() });
    if (window.location.hash !== hash) {
      window.history.replaceState(null, '', hash);
    }

    const onPopState = () => {
      const decoded = decodeUrlState(window.location.hash);
      if (!decoded) return;
      clearTimeout(editDebounce);
      typingBurstActive = false;
      setProgram(decoded.program);
      setLine(decoded.line);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (shareOpen()) return;
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        goToLine(totalLines());
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
      const noMod = !e.metaKey && !e.ctrlKey && !e.altKey;
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') {
        return;
      }
      if (e.key === 'd' && noMod) {
        e.preventDefault();
        if (pendingKey === 'd') {
          clearPendingKey();
          lastNormalEdit = 'dd';
          editorActions?.deleteActiveLine();
        } else {
          pendingKey = 'd';
          clearTimeout(pendingKeyTimer);
          pendingKeyTimer = window.setTimeout(clearPendingKey, 600);
        }
        return;
      }
      if (e.key === 'G' && noMod && pendingKey === 'd') {
        e.preventDefault();
        clearPendingKey();
        lastNormalEdit = 'dG';
        deleteToEnd();
        return;
      }
      clearPendingKey();
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || (e.key === 'j' && noMod)) {
        e.preventDefault();
        goToLine(clampedLine() + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || (e.key === 'k' && noMod)) {
        e.preventDefault();
        goToLine(clampedLine() - 1);
      } else if (e.key === 'Home' || (e.key === 'g' && noMod)) {
        e.preventDefault();
        goToLine(1);
      } else if (e.key === 'End' || (e.key === 'G' && noMod)) {
        e.preventDefault();
        goToLine(totalLines());
      } else if (
        ((e.key === 'i' || e.key === 'I') && noMod) ||
        (e.key === 'Enter' && tag !== 'BUTTON' && noMod)
      ) {
        e.preventDefault();
        editorActions?.enterInsert('start');
      } else if ((e.key === 'a' || e.key === 'A') && noMod) {
        e.preventDefault();
        editorActions?.enterInsert('end');
      } else if (e.key === 'o' && noMod) {
        e.preventDefault();
        editorActions?.enterInsert('below');
      } else if (e.key === 'O' && noMod) {
        e.preventDefault();
        editorActions?.enterInsert('above');
      } else if (e.key === 'u' && noMod) {
        e.preventDefault();
        handleUndo();
      } else if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === '.' && noMod) {
        if (lastNormalEdit === 'dd') {
          e.preventDefault();
          editorActions?.deleteActiveLine();
        } else if (lastNormalEdit === 'dG') {
          e.preventDefault();
          deleteToEnd();
        }
      } else if ((e.key === 's' || e.key === 'S') && noMod) {
        e.preventDefault();
        openShareModal();
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => {
      clearTimeout(editDebounce);
      clearPendingKey();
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

  const validPrefix = createMemo(() => {
    const evs = parsed().events;
    const err = error();
    // If invalid, simulate only up to the event before the first invalid one.
    return err && err.eventIndex !== null ? evs.slice(0, err.eventIndex) : err ? [] : evs;
  });

  const currentStates = createMemo<StepState[]>(() => simulateProgram(validPrefix(), 'current'));
  const clStates = createMemo<StepState[]>(() => simulateProgram(validPrefix(), 'cl870304'));

  const totalLines = createMemo(() => Math.max(1, program().split('\n').length));
  const clampedLine = createMemo(() => Math.min(Math.max(1, line()), totalLines()));
  const executedEventCount = createMemo(() => {
    const evs = validPrefix();
    const curLine = clampedLine();
    let count = 0;
    for (let i = 0; i < evs.length; i++) {
      if (evs[i].line <= curLine) count = i + 1;
      else break;
    }
    return count;
  });
  const currentState = createMemo(() => currentStates()[executedEventCount()]);
  const clState = createMemo(() => clStates()[executedEventCount()]);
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

  const goToLine = (target: number) => {
    const clamped = Math.min(Math.max(1, target), totalLines());
    if (clamped === clampedLine() && clamped === line()) return;
    setLine(clamped);
    pushUrl(clamped, program());
  };

  const recordUndoSnapshot = () => {
    setHistory((h) => pushHistorySnapshot(h, { program: program(), line: clampedLine() }));
  };

  const handleUndo = () => {
    clearTimeout(editDebounce);
    typingBurstActive = false;
    const res = undoHistory(history(), { program: program(), line: clampedLine() });
    if (!res) return;
    setHistory(res.history);
    setProgram(res.snapshot.program);
    setLine(res.snapshot.line);
    pushUrl(res.snapshot.line, res.snapshot.program);
  };

  const handleRedo = () => {
    clearTimeout(editDebounce);
    typingBurstActive = false;
    const res = redoHistory(history(), { program: program(), line: clampedLine() });
    if (!res) return;
    setHistory(res.history);
    setProgram(res.snapshot.program);
    setLine(res.snapshot.line);
    pushUrl(res.snapshot.line, res.snapshot.program);
  };

  const handlePresetChange = (id: string) => {
    if (id === '__new__') {
      clearTimeout(editDebounce);
      typingBurstActive = false;
      if (program() !== '') {
        recordUndoSnapshot();
      }
      setProgram('');
      setLine(1);
      pushUrl(1, '');
      return;
    }
    const preset = PRESET_PROGRAMS.find((p) => p.id === id);
    if (!preset) return;
    clearTimeout(editDebounce);
    typingBurstActive = false;
    if (program() !== preset.code) {
      recordUndoSnapshot();
    }
    const endLine = preset.code.split('\n').length;
    setProgram(preset.code);
    setLine(endLine);
    pushUrl(endLine, preset.code);
  };

  const handleProgramChange = (next: string, immediateHistory = false) => {
    const prev = program();
    if (next !== prev) {
      if (immediateHistory) {
        typingBurstActive = false;
        recordUndoSnapshot();
      } else if (!typingBurstActive) {
        recordUndoSnapshot();
        typingBurstActive = true;
      }
    }
    setProgram(next);
    clearTimeout(editDebounce);
    if (immediateHistory) {
      pushUrl(clampedLine(), next);
    } else {
      editDebounce = window.setTimeout(() => {
        typingBurstActive = false;
        pushUrl(clampedLine(), next);
      }, 400);
    }
  };

  const deleteToEnd = () => {
    const curLine = clampedLine();
    const lines = program().split('\n');
    const next = curLine <= 1 ? '' : lines.slice(0, curLine - 1).join('\n');
    const nextLine = curLine <= 1 ? 1 : curLine - 1;
    handleProgramChange(next, true);
    setLine(nextLine);
  };

  const handleEditorFocusChange = (focused: boolean) => {
    setEditorFocused(focused);
    if (!focused) {
      typingBurstActive = false;
    }
  };

  const openShareModal = () => {
    clearTimeout(editDebounce);
    pushUrl(clampedLine(), program());
    setShareUrl(window.location.href);
    setShareOpen(true);
  };

  return (
    <div class="app">
      <header class="topbar">
        <div class="topbar-left">
          <h1 class="app-title" title="Interactive Go mprof.go memory profiler simulator (Current vs CL 870304)">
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
        </div>

        <div class="topbar-right">
          <div class="step-controls" role="group" aria-label="Line controls">
            <button type="button" class="step-btn" title="Jump to Line 1" disabled={clampedLine() <= 1} onClick={() => goToLine(1)}>
              |&lt;
            </button>
            <button type="button" class="step-btn" title="Previous line (k or ↑)" disabled={clampedLine() <= 1} onClick={() => goToLine(clampedLine() - 1)}>
              &lt;
            </button>
            <span class="line-pill" title="Current line (1-indexed / total lines)">
              Line {clampedLine()}/{totalLines()}
            </span>
            <button type="button" class="step-btn" title="Next line (j or ↓)" disabled={clampedLine() >= totalLines()} onClick={() => goToLine(clampedLine() + 1)}>
              &gt;
            </button>
            <button type="button" class="step-btn" title="Jump to last line" disabled={clampedLine() >= totalLines()} onClick={() => goToLine(totalLines())}>
              &gt;|
            </button>
          </div>

          <div class="status-pills">
            <span class="pill" title="Current mProfCycle (C)">
              C={currentState().mProfCycle}
            </span>
            <span class={`pill phase-${currentState().phase}`} title="Current GC state-machine phase">
              {currentState().phase}
            </span>
          </div>

          <button type="button" class="share-btn" title="Share program and link (S)" onClick={openShareModal}>
            Share
          </button>
        </div>
      </header>

      <div class={`shortcut-bar ${editorFocused() ? 'is-focused' : ''}`}>
        <Show
          when={editorFocused()}
          fallback={
            <>
              <span class="vim-mode-pill">NORMAL</span>
              <button
                type="button"
                class="shortcut-action"
                title="Enter Insert mode (i or Enter)"
                onClick={() => editorActions?.enterInsert('start')}
              >
                Insert <kbd>i</kbd>
              </button>
              <button
                type="button"
                class="shortcut-action"
                title="Previous line (k or ↑)"
                disabled={clampedLine() <= 1}
                onClick={() => goToLine(clampedLine() - 1)}
              >
                Prev <kbd>k</kbd>
              </button>
              <button
                type="button"
                class="shortcut-action"
                title="Next line (j or ↓)"
                disabled={clampedLine() >= totalLines()}
                onClick={() => goToLine(clampedLine() + 1)}
              >
                Next <kbd>j</kbd>
              </button>
              <button
                type="button"
                class="shortcut-action"
                title="Jump to start (g or Home)"
                disabled={clampedLine() <= 1}
                onClick={() => goToLine(1)}
              >
                Start <kbd>g</kbd>
              </button>
              <button
                type="button"
                class="shortcut-action"
                title="Jump to end (G or End)"
                disabled={clampedLine() >= totalLines()}
                onClick={() => goToLine(totalLines())}
              >
                End <kbd>G</kbd>
              </button>
              <button
                type="button"
                class="shortcut-action"
                title="Undo last edit (u)"
                disabled={!canUndo()}
                onClick={handleUndo}
              >
                Undo <kbd>u</kbd>
              </button>
              <button
                type="button"
                class="shortcut-action"
                title="Redo last undone edit (Ctrl+r)"
                disabled={!canRedo()}
                onClick={handleRedo}
              >
                Redo <kbd>^r</kbd>
              </button>
              <button
                type="button"
                class="shortcut-action"
                title="Share program and link (s)"
                onClick={openShareModal}
              >
                Share <kbd>s</kbd>
              </button>
              <span class="shortcut-hint">Click line # to jump</span>
              <span class="shortcut-hint">Back / Fwd: history</span>
            </>
          }
        >
          <span class="vim-mode-pill is-insert">INSERT</span>
          <button
            type="button"
            class="shortcut-action"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editorActions?.blur()}
          >
            Normal <kbd>Esc</kbd>
          </button>
          <button
            type="button"
            class="shortcut-action"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editorActions?.runToCursorLine()}
          >
            Run to line <kbd>⌘+Enter</kbd>
          </button>
          <button
            type="button"
            class="shortcut-action"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => goToLine(totalLines())}
          >
            Run to end <kbd>⇧+⌘+Enter</kbd>
          </button>
          <span class="shortcut-hint"><kbd>Tab</kbd> Next placeholder</span>
        </Show>
      </div>

      <main class="workspace">
        <div class="upper-grid">
          <ProgramEditor
            program={program()}
            events={parsed().events}
            line={clampedLine()}
            error={error()}
            focused={editorFocused()}
            onFocusChange={handleEditorFocusChange}
            onRegisterActions={(actions) => {
              editorActions = actions;
            }}
            onProgramChange={handleProgramChange}
            onSelectLine={goToLine}
          />
          <ExportsSidebar
            currentExports={currentState().exports}
            clExports={clState().exports}
            stacks={currentState().stacks}
            showRss={hasRss()}
            onSelectLine={goToLine}
          />
        </div>

        <ProfilerState
          currentState={currentState()}
          clState={clState()}
          showRss={hasRss()}
        />
      </main>
      <Show when={shareOpen()}>
        <ShareModal
          program={program()}
          url={shareUrl()}
          onClose={() => setShareOpen(false)}
        />
      </Show>
    </div>
  );
}
