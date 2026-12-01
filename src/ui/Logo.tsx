/** Wokhardt mark: the Lean-violet dotted bottle, labelled Wokhardt. */
export function Wordmark({ large = false }: { large?: boolean }) {
  return (
    <a className={`brand ${large ? "brand-lg" : ""}`} href="/" aria-label="Wokhardt home">
      <img className="brand-mark" src="/icon-dots-64.png" width={large ? 40 : 28} height={large ? 40 : 28} alt="" />
      <span className="brand-word">Wokhardt</span>
    </a>
  );
}
