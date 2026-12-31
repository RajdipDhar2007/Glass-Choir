import { useEffect, useRef } from "react";

const A = ({ to, children }: { to: string; children: string }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>;

export function Credits({ open, close }: { open: boolean; close: () => void }) {
  const d = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const e = d.current!;
    if (open && !e.open) e.showModal();
    if (!open && e.open) e.close();
  }, [open]);
  return (
    <dialog ref={d} className="credits" aria-labelledby="credits-title" onClose={close} onClick={(e) => e.target === d.current && close()}>
      <div className="credits-in">
        <header><h2 id="credits-title">About Glass Choir</h2><button type="button" className="tool" onClick={close} aria-label="Close">✕</button></header>
        <p>There are no recordings here. Lungs push air through two folds of tissue, the pulse travels up a throat, past a tongue and lips, and what comes out is a voice. All of it is worked out 48,000 times a second, on your own device, and the glass heads move with exactly what you hear.</p>
        <h3>The voice</h3>
        <p>The voice engine, its languages, animals and mouth sounds are <A to="https://github.com/jamesondh/chimera-vocal-synth">CHIMERA</A> by <b>Jameson Hodge</b> (MIT licence), first heard at <A to="https://www.chimera.audio/">chimera.audio</A>. Glass Choir is built on that work, with thanks.</p>
        <h3>New in Glass Choir</h3>
        <p>The chapel, the glass singers and animals, the four-part choir and its harmony, the rose window drum machine, the rooms, and saving to WAV: a Rajdip Dhar project.</p>
        <h3>Models, textures and letters</h3>
        <ul>
          <li>Head and mouth: <A to="https://github.com/USC-ICT/ICT-FaceKit">ICT-FaceKit</A>, USC Institute for Creative Technologies (MIT)</li>
          <li>Songbird: <A to="https://sketchfab.com/3d-models/1f38b9dfc95f4182a392ee18012aac03">Huge red robin</A> by Johan Stringer (CC BY)</li>
          <li>Seal: <A to="https://sketchfab.com/3d-models/676115a924214e8289b9e03fb9b9a4ab">Dotted White Seal</A> by Kugatsu Tsukai 3D Models Hub (CC BY)</li>
          <li>Alligator: <A to="https://sketchfab.com/3d-models/4843cb827f1c4accabc80d0b9c6da82d">An Alligator</A> by Cartawampus (CC BY)</li>
          <li>Elephant, cat, stone, floor and wood: <A to="https://polyhaven.com">Poly Haven</A> (CC0)</li>
          <li>English words: the CMU Pronouncing Dictionary; Mandarin readings: pinyin-data by mozillazg (MIT)</li>
          <li>Letters: Grenze, Grenze Gotisch, Alegreya Sans and Gentium Book Plus (SIL Open Font License)</li>
        </ul>
        <p>All the models were changed to be glass. Nothing you type or sing leaves this page.</p>
        <p><A to="https://github.com/RajdipDhar2007/Glass-Choir">Source code on GitHub</A></p>
      </div>
    </dialog>
  );
}
