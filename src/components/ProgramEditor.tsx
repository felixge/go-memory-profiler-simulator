import { For, Show, createMemo, createSignal } from 'solid-js';
import type { ProgramError, SimEvent } from '../sim/types';
import { getPhaseBeforeLine, isEventValidInPhase } from '../sim/validator';

export type InsertMode = 'start' | 'end' | 'below' | 'above';

export interface ProgramEditorActions {
  enterInsert: (mode?: InsertMode) => void;
  blur: () => void;
  runToCursorLine: () => void;
  deleteActiveLine: () => void;
}

interface ProgramEditorProps {
  program: string;
  events: SimEvent[];
  pc: number;
  error: ProgramError | null;
  focused: boolean;
  onFocusChange: (focused: boolean) => void;
  onRegisterActions?: (actions: ProgramEditorActions) => void;
  onProgramChange: (next: string, immediateHistory?: boolean) => void;
  onSelectPc: (pc: number) => void;
}

interface AutocompleteItem {
  kind: SimEvent['kind'];
  args: string;
  snippet: string;
  tabstops: [number, number][];
  group: string;
}

interface SnippetSession {
  lineStart: number;
  lineEnd: number;
  stops: { start: number; end: number }[];
  index: number;
}

function makeAutocompleteItem(
  kind: SimEvent['kind'],
  template: string,
  group: string,
): AutocompleteItem {
  let snippet = '';
  const tabstops: [number, number][] = [];
  let i = 0;
  while (i < template.length) {
    if (template[i] === '$' && template[i + 1] === '{') {
      const close = template.indexOf('}', i + 2);
      if (close !== -1) {
        const value = template.slice(i + 2, close);
        const start = snippet.length;
        snippet += value;
        tabstops.push([start, snippet.length]);
        i = close + 1;
        continue;
      }
    }
    snippet += template[i];
    i++;
  }
  const parenIdx = snippet.indexOf('(');
  return {
    kind,
    args: parenIdx === -1 ? '' : snippet.slice(parenIdx),
    snippet,
    tabstops,
    group,
  };
}

const AUTOCOMPLETE_ITEMS: AutocompleteItem[] = [
  makeAutocompleteItem('Allocate', 'Allocate(Bytes: ${100}, Stack: ${1})', 'alloc'),
  makeAutocompleteItem('Sweep', 'Sweep(Bytes: ${100}, Stack: ${1})', 'sweep'),
  makeAutocompleteItem('SweepTermination', 'SweepTermination()', 'st'),
  makeAutocompleteItem('MarkTermination', 'MarkTermination(Rss: ${100})', 'mt'),
  makeAutocompleteItem('SweepComplete', 'SweepComplete()', 'sweep'),
  makeAutocompleteItem('RuntimeGC', 'RuntimeGC(Rss: ${100})', 'rtgc'),
  makeAutocompleteItem('ExportProfile', 'ExportProfile(Name: "${snapshot}", Rss: ${100})', 'export'),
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

export function getLineNumberAtCursor(program: string, cursor: number): number {
  const clamped = Math.max(0, Math.min(cursor, program.length));
  let line = 1;
  for (let i = 0; i < clamped; i++) {
    if (program.charCodeAt(i) === 10) line++;
  }
  return line;
}

export function findPcForLine(events: SimEvent[], lineNum: number): number {
  let targetPc = 0;
  for (let i = 0; i < events.length; i++) {
    if (events[i].line <= lineNum) {
      targetPc = i + 1;
    } else {
      break;
    }
  }
  return targetPc;
}

function getLineRange(program: string, lineNum: number): { start: number; end: number } {
  const target = Math.max(1, lineNum);
  let curLine = 1;
  let start = 0;
  while (curLine < target && start < program.length) {
    const nl = program.indexOf('\n', start);
    if (nl === -1) {
      start = program.length;
      break;
    }
    start = nl + 1;
    curLine++;
  }
  const nl = program.indexOf('\n', start);
  const end = nl === -1 ? program.length : nl;
  return { start, end };
}

export function ProgramEditor(props: ProgramEditorProps) {
  let textareaRef: HTMLTextAreaElement | undefined;
  let gutterRef: HTMLDivElement | undefined;
  let highlightRef: HTMLDivElement | undefined;

  const runToCursorLine = () => {
    const cursor = textareaRef?.selectionStart ?? props.program.length;
    const lineNum = getLineNumberAtCursor(props.program, cursor);
    props.onSelectPc(findPcForLine(props.events, lineNum));
  };

  const enterInsert = (mode: InsertMode = 'start') => {
    const el = textareaRef;
    if (!el) return;
    const lineNum = activeLine() ?? 1;
    const { start, end } = getLineRange(props.program, lineNum);

    if (mode === 'below') {
      const next = `${props.program.slice(0, end)}\n${props.program.slice(end)}`;
      props.onProgramChange(next, true);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(end + 1, end + 1);
      });
      return;
    }

    if (mode === 'above') {
      const next = `${props.program.slice(0, start)}\n${props.program.slice(start)}`;
      props.onProgramChange(next, true);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start, start);
      });
      return;
    }

    const pos = mode === 'end' ? end : start;
    el.focus();
    el.setSelectionRange(pos, pos);
  };

  const deleteActiveLine = () => {
    const lineNum = activeLine();
    if (lineNum === null) return;
    const allLines = props.program.split('\n');
    if (lineNum < 1 || lineNum > allLines.length) return;
    allLines.splice(lineNum - 1, 1);
    props.onProgramChange(allLines.join('\n'), true);
  };

  const setTextareaRef = (el: HTMLTextAreaElement) => {
    textareaRef = el;
    props.onRegisterActions?.({
      enterInsert,
      blur: () => el.blur(),
      runToCursorLine,
      deleteActiveLine,
    });
  };

  const [acOpen, setAcOpen] = createSignal(false);
  const [acCursor, setAcCursor] = createSignal(0);
  const [acSelected, setAcSelected] = createSignal(0);
  const [acScroll, setAcScroll] = createSignal({ top: 0, left: 0 });
  const [snippetSession, setSnippetSession] = createSignal<SnippetSession | null>(null);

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

    if (item.tabstops.length > 0) {
      const lineStart = next.lastIndexOf('\n', ctx.tokenStart - 1) + 1;
      const lineEnd = ctx.tokenStart + item.snippet.length;
      const stops = item.tabstops.map(([s, e]) => ({
        start: ctx.tokenStart + s,
        end: ctx.tokenStart + e,
      }));
      setSnippetSession({ lineStart, lineEnd, stops, index: 0 });
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(stops[0].start, stops[0].end);
      });
    } else {
      setSnippetSession(null);
      requestAnimationFrame(() => {
        const nextCursor = ctx.tokenStart + item.snippet.length;
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      });
    }
  };

  const handleInput = (el: HTMLTextAreaElement) => {
    const prevValue = props.program;
    const value = el.value;
    const session = snippetSession();

    if (session) {
      const delta = value.length - prevValue.length;
      const cur = session.stops[session.index];
      const selStart = el.selectionStart ?? value.length;
      const selEnd = el.selectionEnd ?? value.length;
      const newCurEnd = cur.end + delta;
      const newLineEnd = session.lineEnd + delta;
      const lineSlice = value.slice(session.lineStart, Math.max(session.lineStart, newLineEnd));

      if (
        !lineSlice.includes('\n') &&
        newCurEnd >= cur.start &&
        selStart >= cur.start &&
        selEnd <= newCurEnd
      ) {
        const nextStops = session.stops.map((stop, idx) => {
          if (idx < session.index) return stop;
          if (idx === session.index) return { start: stop.start, end: newCurEnd };
          return { start: stop.start + delta, end: stop.end + delta };
        });
        setSnippetSession({
          ...session,
          lineEnd: newLineEnd,
          stops: nextStops,
        });
      } else {
        setSnippetSession(null);
      }
    }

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

    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === 'Enter') {
      e.preventDefault();
      runToCursorLine();
      return;
    }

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
    if (acOpen() && items.length > 0) {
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
      return;
    }

    const session = snippetSession();
    if (session) {
      if (e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey) {
          const prevIdx = Math.max(0, session.index - 1);
          const stop = session.stops[prevIdx];
          setSnippetSession({ ...session, index: prevIdx });
          el.setSelectionRange(stop.start, stop.end);
        } else if (session.index + 1 < session.stops.length) {
          const nextIdx = session.index + 1;
          const stop = session.stops[nextIdx];
          setSnippetSession({ ...session, index: nextIdx });
          el.setSelectionRange(stop.start, stop.end);
        } else {
          setSnippetSession(null);
          el.setSelectionRange(session.lineEnd, session.lineEnd);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setSnippetSession(null);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Enter') {
        setSnippetSession(null);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      el.blur();
    }
  };

  return (
    <section class={`panel editor-panel ${props.focused ? 'is-focused' : ''}`}>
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
            ref={setTextareaRef}
            class="editor-textarea"
            value={props.program}
            spellcheck={false}
            wrap="off"
            onInput={(e) => handleInput(e.currentTarget)}
            onKeyDown={handleKeyDown}
            onFocus={() => props.onFocusChange(true)}
            onBlur={() => {
              props.onFocusChange(false);
              setAcOpen(false);
              setSnippetSession(null);
            }}
            onClick={() => {
              setAcOpen(false);
              setSnippetSession(null);
            }}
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
  Sweep: 'tok-free',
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
