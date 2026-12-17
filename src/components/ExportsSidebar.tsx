import { For, Show } from 'solid-js';
import type { ExportedProfile } from '../sim/types';
import { TripleCell } from './TripleCell';

interface ExportsSidebarProps {
  exports: ExportedProfile[];
  stacks: number[];
  onSelectPc: (pc: number) => void;
}

export function ExportsSidebar(props: ExportsSidebarProps) {
  return (
    <aside class="panel exports-panel">
      <div class="panel-header">
        <span class="panel-title" title="Profiles exported up to the current PC. Cells show Allocs | Frees | InUse.">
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
                <th title="Export index / ID">ID</th>
                <th title="Captured RSS metric (hover value for source)">RSS</th>
                <For each={props.stacks}>
                  {(stack) => <th title={`Stack trace ${stack}`}>S{stack}</th>}
                </For>
              </tr>
            </thead>
            <tbody>
              <For each={props.exports}>
                {(exp) => (
                  <tr
                    class="export-row"
                    title={`${exp.note} (Line ${exp.line}, PC ${exp.pc} — click to jump)`}
                    onClick={() => props.onSelectPc(exp.pc)}
                  >
                    <td class="id-cell">
                      <span class="export-id">{exp.id !== null ? `#${exp.id}` : `#${exp.exportIndex}`}</span>
                    </td>
                    <td class="rss-cell" title={`RSS source: ${exp.rssSource} — ${exp.note}`}>
                      {exp.rss !== null ? (
                        <span class={`rss-badge rss-${exp.rssSource}`}>{exp.rss}</span>
                      ) : (
                        <span class="muted">—</span>
                      )}
                    </td>
                    <For each={props.stacks}>
                      {(stack) => (
                        <td>
                          <TripleCell record={exp.records[stack]} highlightInUse />
                        </td>
                      )}
                    </For>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </aside>
  );
}
