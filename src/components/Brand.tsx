export function Brand({ large = false, subtitle }: { large?: boolean; subtitle?: string }) {
  return (
    <div className={'brand' + (large ? ' brand--large' : '')}>
      <span className="brand-mark" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      <div className="brand-text">
        <strong>Node Factory</strong>
        {subtitle ? <small>{subtitle}</small> : null}
      </div>
    </div>
  );
}
