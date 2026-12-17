import { For, Show } from 'solid-js';
import type { SlotRole, StepState } from '../sim/types';
import { TripleCell } from './TripleCell';

interface ProfilerStateProps {
  state: StepState;
  showRss: boolean;
}

function roleLabel(role: SlotRole): string {
  switch (role) {
    case 'publishing':
      return 'Pub';
    case 'sweeping':
      return 'Swp';
    case 'allocating':
      return 'Alc';
    default:
      return '';
  }
}

function roleTooltip(role: SlotRole, cycle: number): string {
  switch (role) {
    case 'publishing':
      return `Slot ${cycle} (+0): Publishing / Published (frees retained 1 cycle)`;
    case 'sweeping':
      return `Slot ${cycle} (+1): Sweeping (Free() writes here)`;
    case 'allocating':
      return `Slot ${cycle} (+2): Allocating (Allocate() writes here)`;
    default:
      return `Historical slot ${cycle}`;
  }
}

export function ProfilerState(props: ProfilerStateProps) {
  const stacks = () => (props.state.stacks.length > 0 ? props.state.stacks : [1]);

  return (
    <section class="state-grid">
      <div class="panel tape-panel">
        <div class="panel-header">
          <span
            class="panel-title"
            title="Unfolded infinite tape of profile cycles. The highlighted 3-slot window [C, C+1, C+2] maps to future[0..2] via cycle % 3."
          >
            Infinite Tape
          </span>
          <span class="legend" title="Each cell: Allocs | Frees | InUse">
            A | F | U
          </span>
        </div>

        <div class="table-scroll">
          <table class="sim-table">
            <thead>
              <tr>
                <th class="row-head">Stack</th>
                <For each={props.state.tape}>
                  {(slot) => (
                    <th
                      class={`slot-head ${slot.role ? `is-live role-${slot.role}` : 'is-past'}`}
                      title={roleTooltip(slot.role, slot.cycle)}
                    >
                      <div class="slot-head-inner">
                        <span>c={slot.cycle}</span>
                        <Show when={slot.role}>
                          <span class={`role-pill role-${slot.role}`}>{roleLabel(slot.role)}</span>
                        </Show>
                      </div>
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
                    <For each={props.state.tape}>
                      {(slot) => (
                        <td class={slot.role ? `is-live role-${slot.role}` : 'is-past'}>
                          <TripleCell record={slot.records[stack]} />
                        </td>
                      )}
                    </For>
                  </tr>
                )}
              </For>
              <Show when={props.showRss}>
                <tr class="rss-row">
                  <td class="row-head" title="RSS captured at MarkTermination (or fallback)">
                    RSS
                  </td>
                  <For each={props.state.tape}>
                    {(slot) => (
                      <td class={`rss-cell ${slot.role ? `is-live role-${slot.role}` : 'is-past'}`}>
                        {slot.rss !== null ? slot.rss : <span class="muted">—</span>}
                      </td>
                    )}
                  </For>
                </tr>
              </Show>
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel ring-panel">
        <div class="panel-header">
          <span
            class="panel-title"
            title="Actual runtime layout: memRecord.active + 3-slot ring buffer future[cycle % 3]."
          >
            Ring Buffer (mod 3)
          </span>
          <span class="legend" title="Each cell: Allocs | Frees | InUse">
            A | F | U
          </span>
        </div>

        <div class="table-scroll">
          <table class="sim-table">
            <thead>
              <tr>
                <th class="row-head">Stack</th>
                <th class="active-head" title="memRecord.active: accumulated published counts">
                  active
                </th>
                <For each={props.state.ring}>
                  {(slot) => (
                    <th
                      class={`slot-head is-live ${slot.role ? `role-${slot.role}` : ''}`}
                      title={`future[${slot.index}] ← ${roleTooltip(slot.role, slot.cycle)}`}
                    >
                      <div class="slot-head-inner">
                        <span>[{slot.index}]</span>
                        <span class="mod-cycle">c={slot.cycle}</span>
                        <Show when={slot.role}>
                          <span class={`role-pill role-${slot.role}`}>{roleLabel(slot.role)}</span>
                        </Show>
                      </div>
                    </th>
                  )}
                </For>
              </tr>
            </thead>
            <tbody>
              <For each={stacks()}>
                {(stack) => (
                  <tr>
                    <td class="row-head">S{stack}</td>
                    <td class="active-cell">
                      <TripleCell record={props.state.active[stack]} highlightInUse />
                    </td>
                    <For each={props.state.ring}>
                      {(slot) => (
                        <td class={`is-live ${slot.role ? `role-${slot.role}` : ''}`}>
                          <TripleCell record={slot.records[stack]} />
                        </td>
                      )}
                    </For>
                  </tr>
                )}
              </For>
              <Show when={props.showRss}>
                <tr class="rss-row">
                  <td class="row-head">RSS</td>
                  <td class="active-cell rss-cell" title="Published cycle RSS">
                    {props.state.publishedCycle !== null &&
                    props.state.metrics[props.state.publishedCycle] !== null &&
                    props.state.metrics[props.state.publishedCycle] !== undefined ? (
                      props.state.metrics[props.state.publishedCycle]
                    ) : (
                      <span class="muted">—</span>
                    )}
                  </td>
                  <For each={props.state.ring}>
                    {(slot) => (
                      <td class={`rss-cell is-live ${slot.role ? `role-${slot.role}` : ''}`}>
                        {slot.rss !== null ? slot.rss : <span class="muted">—</span>}
                      </td>
                    )}
                  </For>
                </tr>
              </Show>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
