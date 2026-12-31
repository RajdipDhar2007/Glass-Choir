/** The songbook: every tune and song, by language, with a search across names, scripts and first lines. */
import { useEffect, useMemo, useRef, useState } from "react";
import { findTune, isOwn, useOwn, type OwnSong } from "../song/own.ts";
import { TUNE_MENU, TUNES, type Tune } from "../song/tunes.ts";
import { OwnSongForm, OwnTools } from "./OwnSong.tsx";
import { Chip } from "./parts.tsx";

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, "");
const TABS = [
  { id: "all", label: "All", has: () => true },
  { id: "en", label: "English", has: (t: Tune) => t.lang === "en" },
  { id: "hi", label: "हिन्दी", name: "Hindi", has: (t: Tune) => t.lang === "hi" },
  { id: "bn", label: "বাংলা", name: "Bengali", has: (t: Tune) => t.lang === "bn" },
  { id: "more", label: "More", has: (t: Tune) => t.lang !== undefined && !["en", "hi", "bn"].includes(t.lang) },
  { id: "any", label: "Tunes for any words", has: (t: Tune) => t.lang === undefined },
  { id: "own", label: "Yours", has: (t: Tune) => isOwn(t.id) },
];
const YOURS = "Your songs";
const count = new Map(TABS.map((t) => [t.id, TUNES.filter(t.has).length]));
const about = (t: Tune) => [t.native ? t.name : null, t.by].filter(Boolean).join(" · ");
const searched = (e: { tune: Tune; group: string }) => ({ ...e, text: plain([e.tune.name, e.tune.native, e.tune.by, e.tune.lyrics].filter(Boolean).join(" ")) });
const found = TUNE_MENU.map(searched);

export function Songbook({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false), [tab, setTab] = useState("all"), [q, setQ] = useState(""), d = useRef<HTMLDialogElement>(null), list = useRef<HTMLDivElement>(null);
  /** the form for the player's own song: a new one, or one being changed */
  const [form, setForm] = useState<"new" | OwnSong | null>(null), own = useOwn((s) => s.songs);
  const tune = findTune(value) ?? TUNES[0], many = (t: (typeof TABS)[number]) => count.get(t.id)! + own.filter(t.has).length;
  useEffect(() => {
    if (!open) return;
    d.current!.showModal();
    list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "center" });
  }, [open]);
  const groups = useMemo(() => {
    const has = TABS.find((t) => t.id === tab)!.has, words = plain(q).split(/\s+/).filter(Boolean), out = new Map<string, Tune[]>();
    for (const e of [...own.map((tune) => searched({ tune, group: YOURS })), ...found]) if (has(e.tune) && words.every((w) => e.text.includes(w))) out.set(e.group, [...(out.get(e.group) ?? []), e.tune]);
    return [...out];
  }, [tab, q, own]);
  const close = () => d.current?.close();
  return (
    <>
      <button type="button" className="song-btn" aria-haspopup="dialog" aria-label={`Song: ${tune.name}. Open the songbook`} onClick={() => (setQ(""), setForm(null), setOpen(true))}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 18.5a3 3 0 1 1-2-2.8V5l12-2v12.5a3 3 0 1 1-2-2.8V7.3L9 8.7z" fill="currentColor" /></svg>
        <b>{tune.native ?? tune.name}</b>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <dialog ref={d} className="book" aria-labelledby="book-title" onClose={() => setOpen(false)} onClick={(e) => e.target === d.current && !form && close()}>
          {form ? (
            <div className="book-in form">
              <header><h2 id="book-title">Songbook</h2><button type="button" className="tool" onClick={close} aria-label="Close">✕</button></header>
              <OwnSongForm old={form === "new" ? undefined : form} onBack={() => setForm(null)} onDone={(id) => (onChange(id), close())} />
            </div>
          ) : (
          <div className="book-in">
            <header><h2 id="book-title">Songbook</h2><Chip className="book-add" onClick={() => setForm("new")} label="Add your own song">Add your own</Chip><button type="button" className="tool" onClick={close} aria-label="Close">✕</button></header>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, writer or words" aria-label="Search the songbook" />
            <div className="book-tabs" role="group" aria-label="Language">
              {TABS.map((t) => <Chip key={t.id} on={tab === t.id} label={`${t.name ?? t.label}, ${many(t)}`} onClick={() => (setTab(t.id), list.current?.scrollTo(0, 0))}>{t.label}<small>{many(t)}</small></Chip>)}
            </div>
            <div className="book-list" ref={list}>
              {groups.map(([name, tunes]) => (
                <section key={name} aria-label={name}>
                  <h3>{name}</h3>
                  <ul>
                    {tunes.map((t) => (
                      <li key={t.id} className={isOwn(t.id) ? "yours" : undefined}>
                        <button type="button" className="book-song" aria-current={t.id === value || undefined} onClick={() => (onChange(t.id), close())}>
                          <b lang={t.lang}>{t.native ?? t.name}</b>
                          {about(t) && <small>{about(t)}</small>}
                        </button>
                        {isOwn(t.id) && <OwnTools song={t as OwnSong} onChange={() => setForm(t as OwnSong)} />}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {!groups.length && <p className="hint" role="status">{tab === "own" && !q ? "Songs you add from a tune file show up here, on this device only." : `No song matches “${q}”. Try fewer words, or All.`}</p>}
            </div>
          </div>
          )}
        </dialog>
      )}
    </>
  );
}
