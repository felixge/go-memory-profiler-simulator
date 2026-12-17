import type { StackRecord } from '../sim/types';

interface TripleCellProps {
  record?: StackRecord;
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

  return (
    <div class={`triple-cell ${isZero() && !props.diff ? 'is-zero' : ''} ${props.diff ? 'is-diff' : ''}`}>
      <span class="tc-box tc-alloc" title={`Allocs: ${allocs()} B`}>
        {allocs()}
      </span>
      <span class="tc-box tc-free" title={`Frees: ${frees()} B`}>
        {frees()}
      </span>
      <span
        class={`tc-box tc-inuse ${props.highlightInUse && inUse() > 0 ? 'has-inuse' : ''}`}
        title={`InUse: ${inUse()} B (Allocs - Frees)`}
      >
        {inUse()}
      </span>
    </div>
  );
}
