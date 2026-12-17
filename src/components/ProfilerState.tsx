import { For, Show } from 'solid-js';
import type { ProfilerMode, SlotRole, StepState } from '../sim/types';
import { TripleCell, recordsEqual } from './TripleCell';

interface ProfilerStateProps {
  currentState: StepState;
  clState: StepState;
  showRss: boolean;
}

interface ModeStateBandProps {
  mode: ProfilerMode;
  label: string;
  tooltip: string;
  state: StepState;
  other: StepState;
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

function publishedRss(state: StepState): number | null {
  if (state.publishedCycle === null) return null;
  const val = state.metrics[state.publishedCycle];
  return val !== undefined ? val : null;
}

export function ProfilerState(props: ProfilerStateProps) {
  return (
    <section class="compare-state">
      <ModeStateBand
        mode="current"
        label="Current"
        tooltip="Current Go mprof.go (before CL 870304): destructive clear fallback, publishes cycle 1"
        state={props.currentState}
        other={props.clState}
        showRss={props.showRss}
      />
      <ModeStateBand
        mode="cl870304"
        label="CL 870304"
        tooltip="CL 870304 (PS7): mProfCycleUnpublished sentinel, publishes starting at cycle 2, non-destructive pre-steady-state reads"
        state={props.clState}
        other={props.currentState}
        showRss={props.showRss}
      />
    </section>
  );
}

function ModeStateBand(props: ModeStateBandProps) {
  const stacks = () => (props.state.stacks.length > 0 ? props.state.stacks : [1]);
  const pubDiff = () => props.state.publishedCycle !== props.other.publishedCycle;
  const activeRss = () => publishedRss(props.state);
  const otherActiveRss = () => publishedRss(props.other);
  const activeRssDiff = () => activeRss() !== otherActiveRss();

  const tapeSlotDiff = (idx: number) => {
    const a = props.state.tape[idx];
    const b = props.other.tape[idx];
    if (!a || !b) return false;
    if (a.published !== b.published) return true;
    if (props.showRss && a.rss !== b.rss) return true;
    return stacks().some((s) => !recordsEqual(a.records[s], b.records[s]));
  };

  const ringSlotDiff = (idx: number) => {
    const a = props.state.ring[idx];
    const b = props.other.ring[idx];
    if (!a || !b) return false;
    if (props.showRss && a.rss !== b.rss) return true;
    return stacks().some((s) => !recordsEqual(a.records[s], b.records[s]));
  };

  return (
    <div class="mode-band">
      <div class="state-grid">
        <div class="panel tape-panel">
          <div class="panel-header">
            <div class="panel-header-left">
              <span
                class={`mode-badge ${props.mode === 'current' ? 'mode-current' : 'mode-cl'}`}
                title={props.tooltip}
              >
                {props.label}
              </span>
              <span
                class="panel-title"
                title="Unfolded infinite tape of profile cycles. The highlighted 3-slot window [C, C+1, C+2] maps to future[0..2] via cycle % 3."
              >
                Infinite Tape
              </span>
              <span
                class={`pill pub-pill ${pubDiff() ? 'is-diff' : ''}`}
                title="mProfCycle.published: newest published heap profile cycle (mProfCycleUnpublished before steady state in CL 870304)"
              >
                Pub={props.state.publishedCycle === null ? 'Unpub' : props.state.publishedCycle}
              </span>
            </div>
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
                    {(slot, idx) => (
                      <th
                        class={`slot-head ${slot.role ? `is-live role-${slot.role}` : 'is-past'} ${tapeSlotDiff(idx()) ? 'slot-diff' : ''}`}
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
                        {(slot, idx) => {
                          const diff = () =>
                            !recordsEqual(slot.records[stack], props.other.tape[idx()]?.records[stack]);
                          return (
                            <td class={slot.role ? `is-live role-${slot.role}` : 'is-past'}>
                              <TripleCell record={slot.records[stack]} diff={diff()} />
                            </td>
                          );
                        }}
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
                      {(slot, idx) => {
                        const diff = () => slot.rss !== (props.other.tape[idx()]?.rss ?? null);
                        return (
                          <td
                            class={`rss-cell ${slot.role ? `is-live role-${slot.role}` : 'is-past'} ${diff() ? 'is-diff' : ''}`}
                          >
                            {slot.rss !== null ? slot.rss : <span class="muted">—</span>}
                          </td>
                        );
                      }}
                    </For>
                  </tr>
                </Show>
              </tbody>
            </table>
          </div>
        </div>

        <div class="panel ring-panel">
          <div class="panel-header">
            <div class="panel-header-left">
              <span
                class={`mode-badge ${props.mode === 'current' ? 'mode-current' : 'mode-cl'}`}
                title={props.tooltip}
              >
                {props.label}
              </span>
              <span
                class="panel-title"
                title="Actual runtime layout: memRecord.active + 3-slot ring buffer future[cycle % 3]."
              >
                Ring Buffer (mod 3)
              </span>
            </div>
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
                    {(slot, idx) => (
                      <th
                        class={`slot-head is-live ${slot.role ? `role-${slot.role}` : ''} ${ringSlotDiff(idx()) ? 'slot-diff' : ''}`}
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
                  {(stack) => {
                    const activeDiff = () =>
                      !recordsEqual(props.state.active[stack], props.other.active[stack]);
                    return (
                      <tr>
                        <td class="row-head">S{stack}</td>
                        <td class="active-cell">
                          <TripleCell
                            record={props.state.active[stack]}
                            highlightInUse
                            diff={activeDiff()}
                          />
                        </td>
                        <For each={props.state.ring}>
                          {(slot, idx) => {
                            const diff = () =>
                              !recordsEqual(
                                slot.records[stack],
                                props.other.ring[idx()]?.records[stack]
                              );
                            return (
                              <td class={`is-live ${slot.role ? `role-${slot.role}` : ''}`}>
                                <TripleCell record={slot.records[stack]} diff={diff()} />
                              </td>
                            );
                          }}
                        </For>
                      </tr>
                    );
                  }}
                </For>
                <Show when={props.showRss}>
                  <tr class="rss-row">
                    <td class="row-head">RSS</td>
                    <td
                      class={`active-cell rss-cell ${activeRssDiff() ? 'is-diff' : ''}`}
                      title="Published cycle RSS"
                    >
                      {activeRss() !== null ? activeRss() : <span class="muted">—</span>}
                    </td>
                    <For each={props.state.ring}>
                      {(slot, idx) => {
                        const diff = () => slot.rss !== (props.other.ring[idx()]?.rss ?? null);
                        return (
                          <td
                            class={`rss-cell is-live ${slot.role ? `role-${slot.role}` : ''} ${diff() ? 'is-diff' : ''}`}
                          >
                            {slot.rss !== null ? slot.rss : <span class="muted">—</span>}
                          </td>
                        );
                      }}
                    </For>
                  </tr>
                </Show>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
