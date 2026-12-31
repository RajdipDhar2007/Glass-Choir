/** Before the doors open: a rose window that fills as the chapel loads, then the way in. */
const PETALS = 12;
const petal = "M0 -20C9 -28 10 -44 0 -52C-10 -44 -9 -28 0 -20Z";
const HUE = ["#1f4fbf", "#b3182b", "#f2a51e", "#1e8a5a", "#6b3fa0", "#b3182b"];

export function Opening(p: { progress: number; ready: boolean; gone: boolean; shared: boolean; enter: () => void; choir: () => void }) {
  return (
    <div className={`opening${p.ready ? " ready" : ""}${p.gone ? " gone" : ""}`} inert={p.gone}>
      <div className="loading" role="progressbar" aria-label="Loading the chapel" aria-valuenow={Math.round(p.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-hidden={p.ready}>
        <svg viewBox="-70 -70 140 140" aria-hidden="true">
          <circle r="62" fill="#0d0d10" stroke="#2a2a30" strokeWidth="4" />
          {Array.from({ length: PETALS }, (_, i) => {
            const lit = Math.min(1, Math.max(0, p.progress * PETALS - i));
            return <path key={i} d={petal} transform={`rotate(${(i * 360) / PETALS})`} fill={HUE[i % HUE.length]} fillOpacity={0.12 + 0.88 * lit} stroke="#000" strokeWidth="2" />;
          })}
          <circle r="14" fill="#f2a51e" fillOpacity={0.12 + 0.88 * p.progress} stroke="#000" strokeWidth="2.500" />
        </svg>
      </div>
      <div className="welcome">
        <div className="big-name"><p className="big-mark" aria-hidden="true">Glass Choir</p><p className="by">A Rajdip Dhar Project</p></div>
        <p className="pitch">Singers made of glass, in a chapel full of sun. Give them words and they sing, with nothing recorded: only air moving through a throat.</p>
        <div className="row wrap">
          {p.shared
            ? <button type="button" className="main-btn" onClick={p.enter} disabled={!p.ready}><span>Open what was shared</span></button>
            : <><button type="button" className="main-btn" onClick={p.choir} disabled={!p.ready}><span>Hear the choir</span></button><button type="button" className="ghost-btn" onClick={p.enter} disabled={!p.ready}>Go in quietly</button></>}
        </div>
      </div>
    </div>
  );
}
