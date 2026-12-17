import { For, Show, createMemo, createSignal } from 'solid-js';
import type { ProgramError, SimEvent } from '../sim/types';
import { getPhaseBeforeLine, isEventValidInPhase } from '../sim/validator';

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
  { label: '+ST', snippet: 'SweepTermination()', tooltip: 'Insert SweepTermination()', group: 'st' },
  { label: '+MT', snippet: 'MarkTermination(Rss: 100)', tooltip: 'Insert MarkTermination(Rss: 100)', group: 'mt' },
  { label: '+SweepDone', snippet: 'SweepComplete()', tooltip: 'Insert SweepComplete()', group: 'sweep' },
  { label: '+RuntimeGC', snippet: 'RuntimeGC(Rss: 100)', tooltip: 'Insert RuntimeGC(Rss: 100)', group: 'rtgc' },
  { label: '+Export', snippet: 'ExportProfile(Name: "snapshot", Rss: 100)', tooltip: 'Insert ExportProfile(Name: "snapshot", Rss: 100)', group: 'export' },
];

interface AutocompleteItem {
  kind: SimEvent['kind'];
  args: string;
  snippet: string;
  group: string;
}

const AUTOCOMPLETE_ITEMS: AutocompleteItem[] = [
  { kind: 'Allocate', args: '(Bytes: 100, Stack: 1)', snippet: 'Allocate(Bytes: 100, Stack: 1)', group: 'alloc' },
  { kind: 'Free', args: '(Bytes: 100, Stack: 1)', snippet: 'Free(Bytes: 100, Stack: 1)', group: 'free' },
  { kind: 'SweepTermination', args: '()', snippet: 'SweepTermination()', group: 'st' },
  { kind: 'MarkTermination', args: '(Rss: 100)', snippet: 'MarkTermination(Rss: 100)', group: 'mt' },
  { kind: 'SweepComplete', args: '()', snippet: 'SweepComplete()', group: 'sweep' },
  { kind: 'RuntimeGC', args: '(Rss: 100)', snippet: 'RuntimeGC(Rss: 100)', group: 'rtgc' },
  { kind: 'ExportProfile', args: '(Name: "snapshot", Rss: 100)', snippet: 'ExportProfile(Name: "snapshot", Rss: 100)', group: 'export' },
];

const LINE_HEIGHT = 20;
const EDITOR_PAD_TOP = 8;
const EDITOR_PAD_LEFT = 10;
const CHAR_WIDTH = 7.22;
const PREFIX_RE = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)?$/;

interface PrefixContext {
  lineNum: number;
  indentLen: number;
  tokenStart: number;
  prefix: string;
}

function getPrefixContext(program: string, cursor: number): PrefixContext | null {
  const lineStart = program.lastIndexOf('\n', cursor - 1) + 1;
  const beforeCursor = program.slice(lineStart, cursor);
  const match = PREFIX_RE.exec(beforeCursor);
  if (!match) return null;

  const indentLen = match[1].length;
  const prefix = match[2] ?? '';
  let lineNum = 1;
  for (let i = 0; i < lineStart; i++) {
    if (program.charCodeAt(i) === 10) lineNum++;
  }
  return {
    lineNum,
    indentLen,
    tokenStart: lineStart + indentLen,
    prefix,
  };
}

export function ProgramEditor(props: ProgramEditorProps) {
  let textareaRef: HTMLTextAreaElement | undefined;
  let gutterRef: HTMLDivElement | undefined;
  let highlightRef: HTMLDivElement | undefined;

  const [acOpen, setAcOpen] = createSignal(false);
  const [acCursor, setAcCursor] = createSignal(0);
  const [acSelected, setAcSelected] = createSignal(0);
  const [acScroll, setAcScroll] = createSignal({ top: 0, left: 0 });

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

  const acContext = createMemo(() => {
    if (!acOpen()) return null;
    return getPrefixContext(props.program, acCursor());
  });

  const acSuggestions = createMemo(() => {
    const ctx = acContext();
    if (!ctx) return [];
    const lower = ctx.prefix.toLowerCase();
    const phase = getPhaseBeforeLine(props.events, ctx.lineNum);
    const matched = AUTOCOMPLETE_ITEMS
      .filter((item) => item.kind.toLowerCase().startsWith(lower))
      .map((item) => ({ ...item, valid: isEventValidInPhase(phase, item.kind) }));
    const valid = matched.filter((item) => item.valid);
    const invalid = matched.filter((item) => !item.valid);
    return [...valid, ...invalid];
  });

  const acPosition = createMemo(() => {
    const ctx = acContext();
    const count = acSuggestions().length;
    if (!ctx || count === 0) return { top: 0, left: 0 };

    const scroll = acScroll();
    const lineIdx = ctx.lineNum - 1;
    const belowTop = EDITOR_PAD_TOP + (lineIdx + 1) * LINE_HEIGHT - scroll.top;
    const estHeight = Math.min(count, 7) * 26 + 8;
    const containerHeight = textareaRef?.clientHeight ?? 240;

    let top = belowTop;
    if (belowTop + estHeight > containerHeight) {
      const aboveTop = EDITOR_PAD_TOP + lineIdx * LINE_HEIGHT - scroll.top - estHeight;
      if (aboveTop >= 4) top = aboveTop;
    }
    const left = Math.max(8, EDITOR_PAD_LEFT + ctx.indentLen * CHAR_WIDTH - scroll.left);
    return { top, left };
  });

  const handleScroll = () => {
    if (!textareaRef) return;
    if (gutterRef) gutterRef.scrollTop = textareaRef.scrollTop;
    if (highlightRef) {
      highlightRef.scrollTop = textareaRef.scrollTop;
      highlightRef.scrollLeft = textareaRef.scrollLeft;
    }
    if (acOpen()) {
      setAcScroll({ top: textareaRef.scrollTop, left: textareaRef.scrollLeft });
    }
  };

  const acceptSuggestion = (item: AutocompleteItem) => {
    const el = textareaRef;
    const ctx = acContext();
    if (!el || !ctx) return;

    const cursor = acCursor();
    const before = props.program.slice(0, ctx.tokenStart);
    const after = props.program.slice(cursor);
    const next = `${before}${item.snippet}${after}`;
    setAcOpen(false);
    props.onProgramChange(next, true);

    requestAnimationFrame(() => {
      const nextCursor = ctx.tokenStart + item.snippet.length;
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleInput = (el: HTMLTextAreaElement) => {
    const value = el.value;
    props.onProgramChange(value, false);

    if (el.selectionStart !== el.selectionEnd) {
      setAcOpen(false);
      return;
    }
    const cursor = el.selectionStart ?? value.length;
    const ctx = getPrefixContext(value, cursor);
    if (ctx && ctx.prefix.length > 0) {
      setAcCursor(cursor);
      setAcSelected(0);
      setAcScroll({ top: el.scrollTop, left: el.scrollLeft });
      setAcOpen(true);
    } else {
      setAcOpen(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    const el = textareaRef;
    if (!el) return;

    if (e.ctrlKey && e.code === 'Space') {
      e.preventDefault();
      if (el.selectionStart !== el.selectionEnd) return;
      const cursor = el.selectionStart ?? props.program.length;
      const ctx = getPrefixContext(props.program, cursor);
      if (ctx) {
        setAcCursor(cursor);
        setAcSelected(0);
        setAcScroll({ top: el.scrollTop, left: el.scrollLeft });
        setAcOpen(true);
      }
      return;
    }

    const items = acSuggestions();
    if (!acOpen() || items.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setAcSelected((idx) => (idx + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setAcSelected((idx) => (idx - 1 + items.length) % items.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const chosen = items[Math.min(acSelected(), items.length - 1)];
      if (chosen) acceptSuggestion(chosen);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setAcOpen(false);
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

        <div class="editor-code-wrap">
          <div class="editor-highlight" ref={highlightRef} aria-hidden="true">
            <For each={lines()}>
              {(line, idx) => {
                const lineNum = () => idx() + 1;
                const isCurrent = () => activeLine() === lineNum();
                const isError = () => props.error?.line === lineNum();
                return (
                  <div class={`hl-line ${isCurrent() ? 'is-current' : ''} ${isError() ? 'is-error' : ''}`}>
                    <For each={tokenizeLine(line)}>
                      {(tok) =>
                        tok.href ? (
                          <a
                            class={tok.cls}
                            href={tok.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Open ${tok.href}`}
                          >
                            {tok.text}
                          </a>
                        ) : (
                          <span class={tok.cls}>{tok.text}</span>
                        )
                      }
                    </For>
                    {line.length === 0 ? '\u200B' : ''}
                  </div>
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
            onInput={(e) => handleInput(e.currentTarget)}
            onKeyDown={handleKeyDown}
            onBlur={() => setAcOpen(false)}
            onClick={() => setAcOpen(false)}
            onScroll={handleScroll}
          />

          <Show when={acOpen() && acSuggestions().length > 0}>
            <div
              class="editor-autocomplete"
              role="listbox"
              aria-label="Event suggestions"
              style={{
                top: `${acPosition().top}px`,
                left: `${acPosition().left}px`,
              }}
            >
              <For each={acSuggestions()}>
                {(item, idx) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={idx() === acSelected()}
                    class={`ac-item ${idx() === acSelected() ? 'is-selected' : ''} ${
                      item.valid ? 'is-valid' : 'is-invalid'
                    }`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      acceptSuggestion(item);
                    }}
                    onMouseEnter={() => setAcSelected(idx())}
                  >
                    <span class="ac-snippet">
                      <span class={`tok-${item.group}`}>{item.kind}</span>
                      <span class="ac-args">{item.args}</span>
                    </span>
                    <Show when={!item.valid}>
                      <span class="ac-badge" title="Not valid in current GC phase">
                        phase
                      </span>
                    </Show>
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>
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

interface Token {
  text: string;
  cls: string;
  href?: string;
}

const EVENT_CLASS: Record<string, string> = {
  Allocate: 'tok-alloc',
  Free: 'tok-free',
  SweepTermination: 'tok-st',
  MarkTermination: 'tok-mt',
  SweepComplete: 'tok-sweep',
  RuntimeGC: 'tok-rtgc',
  ExportProfile: 'tok-export',
};

const TOKEN_RE = /(\/\/.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b([A-Za-z_][A-Za-z0-9_]*)\b(?=\s*\()|\b([A-Za-z_][A-Za-z0-9_]*)\b(?=\s*[:=])|\b(\d+)\b|([(),:=])/g;
const URL_RE = /(https?:\/\/[^\s]+)/g;

function tokenizeComment(comment: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of comment.matchAll(URL_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) {
      out.push({ text: comment.slice(last, idx), cls: 'tok-comment' });
    }
    const url = m[0];
    out.push({ text: url, cls: 'tok-comment tok-link', href: url });
    last = idx + url.length;
  }
  if (last < comment.length) {
    out.push({ text: comment.slice(last), cls: 'tok-comment' });
  }
  return out;
}

function tokenizeLine(line: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;

  for (const m of line.matchAll(TOKEN_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) {
      tokens.push({ text: line.slice(last, idx), cls: 'tok-plain' });
    }
    const text = m[0];
    if (m[1]) {
      tokens.push(...tokenizeComment(text));
    } else {
      let cls = 'tok-plain';
      if (m[2]) cls = 'tok-string';
      else if (m[3]) cls = EVENT_CLASS[m[3]] ?? 'tok-unknown';
      else if (m[4]) cls = 'tok-key';
      else if (m[5]) cls = 'tok-num';
      else if (m[6]) cls = 'tok-punct';
      tokens.push({ text, cls });
    }
    last = idx + text.length;
  }

  if (last < line.length) {
    tokens.push({ text: line.slice(last), cls: 'tok-plain' });
  }
  return tokens;
}
