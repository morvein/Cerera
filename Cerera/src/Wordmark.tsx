export function Wordmark({ onHome, title }: { onHome?: () => void; title?: string }) {
  const lettering = <>
    <svg className="wordmark-initial" viewBox="269 260 688 737" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M622 261A369 369 0 0 0 270 597H401A243 243 0 0 1 622 386Z" />
      <path d="M663 261A369 369 0 0 1 956 445L836 508A243 243 0 0 0 663 386Z" />
      <path d="M269 640A369 369 0 0 0 622 996V870A243 243 0 0 1 401 640Z" />
      <path d="M663 996A369 369 0 0 0 956 810L836 747A243 243 0 0 1 663 870Z" />
    </svg>
    <span aria-hidden="true">ere<span className="wordmark-cut-letter">r</span>a</span>
  </>;

  return onHome
    ? <button type="button" className="wordmark sidebar-home" title={title} aria-label="Cerera" onClick={onHome}>{lettering}</button>
    : <span className="wordmark" role="img" aria-label="Cerera">{lettering}</span>;
}
