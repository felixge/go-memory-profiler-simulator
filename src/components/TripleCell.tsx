import type { StackRecord } from '../sim/types';

interface TripleCellProps {
  record?: StackRecord;
  highlightInUse?: boolean;
}

export function TripleCell(props: TripleCellProps) {
  const allocs = () => props.record?.allocs ?? 0;
  const frees = () => props.record?.frees ?? 0;
  const inUse = () => allocs() - frees();
  const isZero = () => allocs() === 0 && frees() === 0;

  return (
    <div class={`triple-cell ${isZero() ? 'is-zero' : ''}`}>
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
