import { useEffect, useRef } from "react";

const A = ({ to, children }: { to: string; children: string }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>;

export function About({ open, close }: { open: boolean; close: () => void }) {
  const d = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const e = d.current!;
    if (open && !e.open) e.showModal();
    if (!open && e.open) e.close();
  }, [open]);
  return (
    <dialog ref={d} className="about" aria-labelledby="about-title" onClose={close} onClick={(e) => e.target === d.current && close()}>
      <div className="about-in">
        <header><h2 id="about-title">About Glass Choir</h2><button type="button" className="tool" onClick={close} aria-label="Close">✕</button></header>
        <p>There are no recordings here. Lungs push air through two folds of tissue, the pulse travels up a throat, past a tongue and lips, and what comes out is a voice. All of it is worked out 48,000 times a second, on your own device, and the glass heads move with exactly what you hear.</p>
        <p>Nothing you type or sing leaves this page.</p>
        <p><A to="https://github.com/RajdipDhar2007/Glass-Choir">Source code</A> · <A to={`${import.meta.env.BASE_URL}licences.txt`}>Licences</A></p>
      </div>
    </dialog>
  );
}
