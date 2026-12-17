import type { StackRecord } from '../sim/types';

interface TripleCellProps {
  record?: StackRecord;
  compareTo?: StackRecord;
  highlightInUse?: boolean;
  diff?: boolean;
}

export function recordsEqual(a?: StackRecord, b?: StackRecord): boolean {
  return (a?.allocs ?? 0) === (b?.allocs ?? 0) && (a?.frees ?? 0) === (b?.frees ?? 0);
}

export function TripleCell(props: TripleCellProps) {
  const allocs = () => props.record?.allocs ?? 0;
  const frees = () => props.record?.frees ?? 0;
  const inUse = () => allocs() - frees();
  const isZero = () => allocs() === 0 && frees() === 0;

  const otherAllocs = () => props.compareTo?.allocs ?? 0;
  const otherFrees = () => props.compareTo?.frees ?? 0;
  const otherInUse = () => otherAllocs() - otherFrees();

  const allocDiff = () => Boolean(props.diff) && allocs() !== otherAllocs();
  const freeDiff = () => Boolean(props.diff) && frees() !== otherFrees();
  const inUseDiff = () => Boolean(props.diff) && inUse() !== otherInUse();
  const anyDiff = () => allocDiff() || freeDiff() || inUseDiff();

  return (
    <div class={`triple-cell ${isZero() && !anyDiff() ? 'is-zero' : ''}`}>
      <span
        class={`tc-box tc-alloc ${allocDiff() ? 'is-diff' : ''}`}
        title={`Allocs: ${allocs()} B`}
      >
        {allocs()}
      </span>
      <span
        class={`tc-box tc-free ${freeDiff() ? 'is-diff' : ''}`}
        title={`Frees: ${frees()} B`}
      >
        {frees()}
      </span>
      <span
        class={`tc-box tc-inuse ${props.highlightInUse && inUse() > 0 ? 'has-inuse' : ''} ${inUseDiff() ? 'is-diff' : ''}`}
        title={`InUse: ${inUse()} B (Allocs - Frees)`}
      >
        {inUse()}
      </span>
    </div>
  );
}
