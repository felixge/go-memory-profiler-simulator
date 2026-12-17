import { For, Show } from 'solid-js';
import type { ExportedProfile } from '../sim/types';
import { TripleCell } from './TripleCell';

interface ExportsSidebarProps {
  exports: ExportedProfile[];
  stacks: number[];
  showRss: boolean;
  onSelectPc: (pc: number) => void;
}

export function ExportsSidebar(props: ExportsSidebarProps) {
  const stacks = () => (props.stacks.length > 0 ? props.stacks : [1]);

  return (
    <aside class="panel exports-panel">
      <div class="panel-header">
        <span class="panel-title" title="Profiles exported up to the current PC. Click a card to jump to its PC.">
          Exported Profiles
        </span>
        <span class="legend" title="Each cell is split into Allocs | Frees | InUse (bytes)">
          A | F | U
        </span>
      </div>

      <Show
        when={props.exports.length > 0}
        fallback={<div class="empty-state">No profiles exported yet</div>}
      >
        <div class="export-cards">
          <For each={props.exports}>
            {(exp) => (
              <div
                class="export-card"
                title={`${exp.note} (Line ${exp.line}, PC ${exp.pc} — click to jump)`}
                onClick={() => props.onSelectPc(exp.pc)}
              >
                <div class="export-card-head">
                  <span class="export-id">{exp.name ?? `#${exp.exportIndex}`}</span>
                  <Show when={props.showRss}>
                    <span class="export-card-rss" title={`RSS source: ${exp.rssSource} — ${exp.note}`}>
                      <span class="rss-label">RSS</span>
                      {exp.rss !== null ? (
                        <span class={`rss-badge rss-${exp.rssSource}`}>{exp.rss}</span>
                      ) : (
                        <span class="muted">—</span>
                      )}
                    </span>
                  </Show>
                </div>
                <div class="export-card-rows">
                  <For each={stacks()}>
                    {(stack) => (
                      <div class="export-stack-row">
                        <span class="export-stack-label" title={`Stack trace ${stack}`}>
                          S{stack}
                        </span>
                        <TripleCell record={exp.records[stack]} highlightInUse />
                      </div>
                    )}
                  </For>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </aside>
  );
}
