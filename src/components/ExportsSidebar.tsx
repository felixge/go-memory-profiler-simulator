import { For, Show } from 'solid-js';
import type { ExportedProfile } from '../sim/types';
import { TripleCell } from './TripleCell';

interface ExportsSidebarProps {
  exports: ExportedProfile[];
  stacks: number[];
  onSelectPc: (pc: number) => void;
}

export function ExportsSidebar(props: ExportsSidebarProps) {
  const stacks = () => (props.stacks.length > 0 ? props.stacks : [1]);

  return (
    <aside class="panel exports-panel">
      <div class="panel-header">
        <span class="panel-title" title="Profiles exported up to the current PC. Click a column to jump to its PC.">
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
        <div class="table-scroll">
          <table class="sim-table exports-table">
            <thead>
              <tr>
                <th class="row-head">Stack</th>
                <For each={props.exports}>
                  {(exp) => (
                    <th
                      class="export-col-head"
                      title={`${exp.note} (Line ${exp.line}, PC ${exp.pc} — click to jump)`}
                      onClick={() => props.onSelectPc(exp.pc)}
                    >
                      <span class="export-id">{exp.name ?? `#${exp.exportIndex}`}</span>
                    </th>
                  )}
                </For>
              </tr>
            </thead>
            <tbody>
              <For each={stacks()}>
                {(stack) => (
                  <tr>
                    <td class="row-head" title={`Stack trace ${stack}`}>
                      S{stack}
                    </td>
                    <For each={props.exports}>
                      {(exp) => (
                        <td
                          class="export-cell"
                          title={`${exp.note} (Line ${exp.line}, PC ${exp.pc} — click to jump)`}
                          onClick={() => props.onSelectPc(exp.pc)}
                        >
                          <TripleCell record={exp.records[stack]} highlightInUse />
                        </td>
                      )}
                    </For>
                  </tr>
                )}
              </For>
              <tr class="rss-row">
                <td class="row-head" title="Captured RSS metric">
                  RSS
                </td>
                <For each={props.exports}>
                  {(exp) => (
                    <td
                      class="rss-cell export-cell"
                      title={`RSS source: ${exp.rssSource} — ${exp.note}`}
                      onClick={() => props.onSelectPc(exp.pc)}
                    >
                      {exp.rss !== null ? (
                        <span class={`rss-badge rss-${exp.rssSource}`}>{exp.rss}</span>
                      ) : (
                        <span class="muted">—</span>
                      )}
                    </td>
                  )}
                </For>
              </tr>
            </tbody>
          </table>
        </div>
      </Show>
    </aside>
  );
}
