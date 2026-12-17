import { For, Show, createMemo } from 'solid-js';
import type { ProgramError, SimEvent } from '../sim/types';

interface ProgramEditorProps {
  program: string;
  events: SimEvent[];
  pc: number;
  error: ProgramError | null;
  onProgramChange: (next: string, immediateHistory?: boolean) => void;
  onSelectPc: (pc: number) => void;
}

const QUICK_BUTTONS: { label: string; snippet: string; tooltip: string; group: string }[] = [
  { label: '+Alloc s1', snippet: 'Allocate(Bytes: 100, Stack: 1)', tooltip: 'Insert Allocate(Bytes: 100, Stack: 1)', group: 'alloc' },
  { label: '+Alloc s2', snippet: 'Allocate(Bytes: 100, Stack: 2)', tooltip: 'Insert Allocate(Bytes: 100, Stack: 2)', group: 'alloc' },
  { label: '+Alloc s3', snippet: 'Allocate(Bytes: 100, Stack: 3)', tooltip: 'Insert Allocate(Bytes: 100, Stack: 3)', group: 'alloc' },
  { label: '+Free s1', snippet: 'Free(Bytes: 100, Stack: 1)', tooltip: 'Insert Free(Bytes: 100, Stack: 1)', group: 'free' },
  { label: '+Free s2', snippet: 'Free(Bytes: 100, Stack: 2)', tooltip: 'Insert Free(Bytes: 100, Stack: 2)', group: 'free' },
  { label: '+Free s3', snippet: 'Free(Bytes: 100, Stack: 3)', tooltip: 'Insert Free(Bytes: 100, Stack: 3)', group: 'free' },
  { label: '+ST', snippet: 'SweepTermination()', tooltip: 'Insert SweepTermination()', group: 'gc' },
  { label: '+MT', snippet: 'MarkTermination(Rss: 100)', tooltip: 'Insert MarkTermination(Rss: 100)', group: 'gc' },
  { label: '+SweepDone', snippet: 'SweepComplete()', tooltip: 'Insert SweepComplete()', group: 'gc' },
  { label: '+RuntimeGC', snippet: 'RuntimeGC(Rss: 100)', tooltip: 'Insert RuntimeGC(Rss: 100)', group: 'gc' },
  { label: '+Export', snippet: 'ExportProfile(Name: "snapshot", Rss: 100)', tooltip: 'Insert ExportProfile(Name: "snapshot", Rss: 100)', group: 'export' },
];

export function ProgramEditor(props: ProgramEditorProps) {
  let textareaRef: HTMLTextAreaElement | undefined;
  let gutterRef: HTMLDivElement | undefined;

  const lines = createMemo(() => props.program.split('\n'));

  // Map 1-indexed line number -> 1-indexed PC (eventIndex + 1)
  const lineToPc = createMemo(() => {
    const map = new Map<number, number>();
    props.events.forEach((ev, idx) => {
      map.set(ev.line, idx + 1);
    });
    return map;
  });

  const activeLine = createMemo(() => {
    if (props.pc <= 0 || props.pc > props.events.length) return null;
    return props.events[props.pc - 1].line;
  });

  const handleScroll = () => {
    if (textareaRef && gutterRef) {
      gutterRef.scrollTop = textareaRef.scrollTop;
    }
  };

  const insertSnippet = (snippet: string) => {
    const el = textareaRef;
    if (!el) {
      const sep = props.program.trimEnd().length ? '\n' : '';
      props.onProgramChange(`${props.program.trimEnd()}${sep}${snippet}`, true);
      return;
    }

    const start = el.selectionStart ?? props.program.length;
    const end = el.selectionEnd ?? props.program.length;
    const before = props.program.slice(0, start);
    const after = props.program.slice(end);
    const prefix = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
    const suffix = after.length > 0 && !after.startsWith('\n') ? '\n' : '';
    const next = `${before}${prefix}${snippet}${suffix}${after}`;
    props.onProgramChange(next, true);

    requestAnimationFrame(() => {
      const cursor = before.length + prefix.length + snippet.length;
      el.focus();
      el.setSelectionRange(cursor, cursor);
    });
  };

  return (
    <section class="panel editor-panel">
      <div class="quick-bar" role="toolbar" aria-label="Insert events">
        <For each={QUICK_BUTTONS}>
          {(btn) => (
            <button
              type="button"
              class={`qb qb-${btn.group}`}
              title={btn.tooltip}
              onClick={() => insertSnippet(btn.snippet)}
            >
              {btn.label}
            </button>
          )}
        </For>
      </div>

      <div class="editor-body">
        <div class="editor-gutter" ref={gutterRef}>
          <For each={lines()}>
            {(_, idx) => {
              const lineNum = () => idx() + 1;
              const eventPc = () => lineToPc().get(lineNum()) ?? null;
              const isCurrent = () => activeLine() === lineNum();
              const isError = () => props.error?.line === lineNum();
              return (
                <button
                  type="button"
                  class={`gutter-line ${isCurrent() ? 'is-current' : ''} ${isError() ? 'is-error' : ''} ${
                    eventPc() !== null ? 'is-clickable' : ''
                  }`}
                  title={
                    isError()
                      ? props.error!.message
                      : eventPc() !== null
                        ? `Jump to PC ${eventPc()}`
                        : `Line ${lineNum()}`
                  }
                  onClick={() => {
                    const target = eventPc();
                    if (target !== null) props.onSelectPc(target);
                  }}
                >
                  <span class="gutter-marker">{isError() ? '!' : isCurrent() ? '▶' : ''}</span>
                  <span class="gutter-num">{lineNum()}</span>
                </button>
              );
            }}
          </For>
        </div>

        <textarea
          ref={textareaRef}
          class="editor-textarea"
          value={props.program}
          spellcheck={false}
          wrap="off"
          onInput={(e) => props.onProgramChange(e.currentTarget.value, false)}
          onScroll={handleScroll}
        />
      </div>

      <Show when={props.error}>
        {(err) => (
          <div class="error-bar" role="alert">
            <strong>Line {err().line}:</strong> {err().message}
          </div>
        )}
      </Show>
    </section>
  );
}
