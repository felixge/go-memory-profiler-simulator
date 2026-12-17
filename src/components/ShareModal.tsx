import { Show, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import { formatShareMarkdown, isLocalhostUrl } from '../sim/share';

interface ShareModalProps {
  program: string;
  url: string;
  onClose: () => void;
}

export function ShareModal(props: ShareModalProps) {
  const [copied, setCopied] = createSignal(false);
  let copyTimer: number | undefined;

  const markdown = createMemo(() => formatShareMarkdown(props.program, props.url));
  const isLocalhost = createMemo(() => isLocalhostUrl(props.url));

  const copyToClipboard = async () => {
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(markdown());
      setCopied(true);
      clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  onMount(() => {
    void copyToClipboard();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        props.onClose();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => {
      clearTimeout(copyTimer);
      window.removeEventListener('keydown', onKeyDown);
    });
  });

  return (
    <div
      class="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="share-modal-title">
        <div class="modal-header">
          <h2 id="share-modal-title" class="modal-title">
            Share
          </h2>
          <button
            type="button"
            class="modal-close-btn"
            aria-label="Close"
            title="Close (Esc)"
            onClick={() => props.onClose()}
          >
            &times;
          </button>
        </div>

        <Show when={isLocalhost()}>
          <div class="share-warning" role="alert">
            Warning: This link points to localhost and won&apos;t work for others.
          </div>
        </Show>

        <pre class="share-snippet">
          <code>{markdown()}</code>
        </pre>

        <div class="modal-footer">
          <span class="copy-status" aria-live="polite">
            <Show when={copied()}>Copied</Show>
          </span>
          <button type="button" class="copy-btn" onClick={() => void copyToClipboard()}>
            Copy
          </button>
        </div>
      </div>
    </div>
  );
}
