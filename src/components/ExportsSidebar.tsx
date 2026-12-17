import { For, Show } from 'solid-js';
import type { ExportedProfile } from '../sim/types';
import { TripleCell, recordsEqual } from './TripleCell';

interface ExportsSidebarProps {
  currentExports: ExportedProfile[];
  clExports: ExportedProfile[];
  stacks: number[];
  showRss: boolean;
  onSelectPc: (pc: number) => void;
}

export function ExportsSidebar(props: ExportsSidebarProps) {
  const stacks = () => (props.stacks.length > 0 ? props.stacks : [1]);

  const cardDiffers = (cur: ExportedProfile, cl: ExportedProfile | undefined) => {
    if (!cl) return false;
    if (props.showRss && cur.rss !== cl.rss) return true;
    return stacks().some((s) => !recordsEqual(cur.records[s], cl.records[s]));
  };

  return (
    <aside class="panel exports-panel">
      <div class="panel-header">
        <span
          class="panel-title"
          title="Profiles exported up to the current PC, comparing Current vs CL 870304. Click a card to jump to its PC."
        >
          Exported Profiles
        </span>
        <span class="legend" title="Each cell is split into Allocs | Frees | InUse (bytes)">
          A | F | U
        </span>
      </div>

      <Show
        when={props.currentExports.length > 0}
        fallback={<div class="empty-state">No profiles exported yet</div>}
      >
        <div class="export-cards">
          <For each={props.currentExports}>
            {(curExp, idx) => {
              const clExp = () => props.clExports[idx()];
              const hasDiff = () => cardDiffers(curExp, clExp());
              const rssDiff = () => curExp.rss !== (clExp()?.rss ?? null);

              return (
                <div
                  class={`export-card ${hasDiff() ? 'has-diff' : ''}`}
                  title={`Line ${curExp.line}, PC ${curExp.pc} — click to jump\nCurrent: ${curExp.note}\nCL 870304: ${clExp()?.note ?? ''}`}
                  onClick={() => props.onSelectPc(curExp.pc)}
                >
                  <div class="export-card-head">
                    <span class="export-id">{curExp.name ?? `#${curExp.exportIndex}`}</span>
                    <Show when={hasDiff()}>
                      <span class="diff-pill" title="Current and CL 870304 diverge in this export">
                        Δ diff
                      </span>
                    </Show>
                  </div>

                  <div class="export-card-rows">
                    <div class="export-compare-head">
                      <span />
                      <span
                        class="mode-badge mode-current"
                        title={`Current Go mprof.go: ${curExp.note}`}
                      >
                        Current
                      </span>
                      <span
                        class="mode-badge mode-cl"
                        title={`CL 870304 (PS7): ${clExp()?.note ?? ''}`}
                      >
                        CL 870304
                      </span>
                    </div>

                    <For each={stacks()}>
                      {(stack) => {
                        const diff = () => !recordsEqual(curExp.records[stack], clExp()?.records[stack]);
                        return (
                          <div class="export-stack-row">
                            <span class="export-stack-label" title={`Stack trace ${stack}`}>
                              S{stack}
                            </span>
                            <TripleCell
                              record={curExp.records[stack]}
                              compareTo={clExp()?.records[stack]}
                              highlightInUse
                              diff={diff()}
                            />
                            <TripleCell
                              record={clExp()?.records[stack]}
                              compareTo={curExp.records[stack]}
                              highlightInUse
                              diff={diff()}
                            />
                          </div>
                        );
                      }}
                    </For>

                    <Show when={props.showRss}>
                      <div class="export-stack-row export-rss-row">
                        <span class="export-stack-label" title="Exported RSS metric">
                          RSS
                        </span>
                        <span
                          class={`export-rss-val ${rssDiff() ? 'is-diff' : ''}`}
                          title={`Current RSS (${curExp.rssSource}): ${curExp.note}`}
                        >
                          {curExp.rss !== null ? (
                            <span class={`rss-badge rss-${curExp.rssSource}`}>{curExp.rss}</span>
                          ) : (
                            <span class="muted">—</span>
                          )}
                        </span>
                        <span
                          class={`export-rss-val ${rssDiff() ? 'is-diff' : ''}`}
                          title={`CL 870304 RSS (${clExp()?.rssSource ?? 'none'}): ${clExp()?.note ?? ''}`}
                        >
                          {clExp()?.rss !== null && clExp()?.rss !== undefined ? (
                            <span class={`rss-badge rss-${clExp()!.rssSource}`}>{clExp()!.rss}</span>
                          ) : (
                            <span class="muted">—</span>
                          )}
                        </span>
                      </div>
                    </Show>
                  </div>
                </div>
              );
            }}
          </For>
        </div>
      </Show>
    </aside>
  );
}
