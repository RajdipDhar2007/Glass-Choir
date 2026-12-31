/**
 * Drives the real page in Chrome: `bun tools/e2e.ts [group…]` (all groups when none is named).
 * It needs a server: `bun run dev`, or `bun run build && bun run preview` with URL=http://127.0.0.1:5328/.
 */
import { chromium, type BrowserContextOptions, type Page } from "playwright-core";
import { readFileSync } from "node:fs";
import { meta, midi, notes, tempo } from "../tests/midi-maker.ts";

const URL_ = process.env.URL ?? "http://127.0.0.1:5327/";
const args = ["--ignore-gpu-blocklist", "--enable-gpu", "--autoplay-policy=no-user-gesture-required", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])];
const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 810 }, permissions: ["clipboard-read", "clipboard-write"] }, PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
let failed = 0;
const ok = (name: string, good: unknown, more?: unknown) => {
  if (!good) failed++;
  console.log(`${good ? "  ok  " : " FAIL "} ${name}${more !== undefined && !good ? ` — ${JSON.stringify(more)}` : ""}`);
};
type W = { stage: any; store: any; choir: any; sing: any; engine: any; choirTake: any };
const w = globalThis as unknown as W;

async function open(o: BrowserContextOptions, f: (p: Page, errors: string[]) => Promise<void>, hash = "", extra: string[] = []): Promise<void> {
  const b = await chromium.launch({ channel: "chrome", headless: true, args: [...args, ...extra] }), c = await b.newContext(o), p = await c.newPage(), errors: string[] = [];
  p.setDefaultTimeout(9000);
  // the page's own handles (?debug puts them on window), under the short name used here
  await p.addInitScript("globalThis.w = globalThis");
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  try {
    await p.goto(`${URL_}?debug${hash}`);
    await p.waitForSelector(".opening.ready", { timeout: 40000 });
    await f(p, errors);
  } catch (e) {
    ok("runs to the end", false, String(e).slice(0, 400));
  }
  ok("no errors in the console", errors.length === 0, errors);
  await b.close();
}
const nav = (p: Page, name: string) => p.locator(".nav button", { hasText: name }).click();
const quiet = (p: Page) => p.getByRole("button", { name: "Go in quietly" }).click();
/** the loudest the speakers get in the next while */
const loudness = (p: Page, ms: number) => p.evaluate(async (ms) => {
  const an = w.engine.analyserFast as AnalyserNode, b = new Float32Array(an.fftSize), t = performance.now();
  let top = 0;
  while (performance.now() - t < ms) {
    an.getFloatTimeDomainData(b);
    for (const v of b) top = Math.max(top, Math.abs(v));
    await new Promise((r) => setTimeout(r, 15));
  }
  return top;
}, ms);
const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

const GROUPS: Record<string, () => Promise<void>> = {
  sing: () => open(WIDE, async (p) => {
    await quiet(p);
    await p.waitForFunction(() => (globalThis as unknown as W).store.getState().started);
    await p.getByRole("button", { name: "Sing", exact: true }).last().click();
    ok("a song is heard", (await loudness(p, 2500)) > 0.02);
    ok("its words light up", await p.locator(".syl.sung").count());
    await p.keyboard.press("Escape");
    await p.locator(".rail .main-btn").click();
    ok("it stops", (await p.evaluate(() => w.sing.getState().playing)) === null);
    await p.getByLabel("Words to sing").fill("Kar yağıyor");
    await p.locator(".chip", { hasText: "Türkçe" }).click();
    ok("other languages make syllables", (await p.locator(".syl").count()) >= 4, await p.locator(".syls").innerText());
    await p.locator("h2").first().click();
    await p.keyboard.down("d");
    ok("the computer's keys sing", (await loudness(p, 700)) > 0.02);
    await p.keyboard.up("d");
    const key = p.locator('.key.white').nth(4), box = (await key.boundingBox())!;
    await p.mouse.move(box.x + 8, box.y + 70);
    await p.mouse.down();
    ok("a glass key goes down", await p.locator(".key.down").count());
    await p.mouse.move(box.x + box.width * 1.5, box.y + 70, { steps: 4 });
    await p.mouse.up();
    ok("and comes up", !(await p.locator(".key.down").count()) && !(await p.evaluate(() => w.store.getState().heldNotes.length)));
    const knob = p.getByRole("slider", { name: "Tempo" });
    await knob.focus();
    await p.keyboard.press("ArrowUp");
    ok("a dial turns from the keyboard", (await p.evaluate(() => w.sing.getState().tempo)) > 1);
    await knob.dblclick();
    ok("and resets", (await p.evaluate(() => w.sing.getState().tempo)) === 1);
  }),
  film: () => open({ ...WIDE, acceptDownloads: true }, async (p) => {
    await quiet(p);
    await p.getByLabel("Words to sing").fill("One line");
    await p.getByRole("button", { name: "Film it" }).click();
    await p.getByRole("link", { name: "Save the film" }).waitFor({ timeout: 40000 });
    const [d] = await Promise.all([p.waitForEvent("download"), p.getByRole("link", { name: "Save the film" }).click()]), b = readFileSync((await d.path())!);
    ok("a film is saved", b.length > 200_000, [d.suggestedFilename(), b.length]);
  }),
  slow: async () => {
    // a device that can't keep up gets lighter audio in the middle of things, and they begin again
    await open(WIDE, async (p) => {
      await quiet(p);
      await p.getByLabel("Words to sing").fill("One line");
      await p.getByRole("button", { name: "Film it" }).click();
      await p.getByRole("button", { name: "Filming" }).waitFor();
      await p.evaluate(() => w.engine.rebuildLighter());
      ok("the audio is lighter", (await p.evaluate(() => w.engine.sampleRate)) === 32000);
      await p.getByRole("button", { name: "Filming" }).waitFor();
      await p.getByRole("link", { name: "Save the film" }).waitFor({ timeout: 30000 });
      ok("the film is made all the same", true);
    });
    await open(WIDE, async (p) => {
      await p.getByRole("button", { name: "Hear the choir" }).click();
      await p.waitForFunction(() => w.choir.getState().status === "playing", null, { timeout: 30000 });
      await p.evaluate(() => w.engine.rebuildLighter());
      await p.waitForFunction(() => w.choir.getState().status === "playing", null, { timeout: 30000 });
      ok("the choir begins again", (await loudness(p, 1500)) > 0.05);
      await p.locator(".rail .main-btn").first().click();
      await nav(p, "Sing");
      await p.locator(".rail .main-btn").click();
      await p.waitForFunction(() => w.sing.getState().playing);
      await p.getByLabel("Words to sing").fill("Other words");
      await p.waitForTimeout(300);
      ok("new words still stop a song", !(await p.evaluate(() => w.sing.getState().playing)));
    });
  },
  speak: () => open(WIDE, async (p) => {
    await quiet(p);
    await nav(p, "Speak");
    for (const [text, lang] of [["Hello. Can you hear me?", "English"], ["Merhaba, nasılsın?", "Türkçe"], ["你好世界", null], ["Привет, мир", null], ["안녕하세요?", null], ["こんにちは", null]] as const) {
      if (lang) await p.locator(".chip", { hasText: lang }).click();
      await p.getByLabel("Text to speak").fill(text);
      await p.locator(".rail .main-btn").click();
      await p.waitForFunction(() => document.querySelector(".main-btn.playing"));
      ok(`says “${text}”`, (await loudness(p, 1200)) > 0.02);
      await p.waitForFunction(() => !document.querySelector(".main-btn.playing"));
      ok("and writes how it sounded", (await p.locator(".reading").innerText()).length > 3);
    }
    await p.locator(".chart button", { hasText: "ʃ" }).click();
    ok("a consonant plays", (await loudness(p, 700)) > 0.01);
    for (const t of ["Airway", "Folds"]) await p.getByRole("button", { name: t, exact: true }).click();
  }),
  play: () => open(WIDE, async (p) => {
    await quiet(p);
    await nav(p, "Play");
    await p.waitForTimeout(2600);
    const jaw = p.getByRole("button", { name: /^Jaw/ }), b = (await jaw.boundingBox())!, before = await p.evaluate(() => w.store.getState().artic.jaw);
    await p.mouse.move(b.x + 21, b.y + 21);
    await p.mouse.down();
    await p.mouse.move(b.x + 21, b.y + 61, { steps: 6 });
    ok("holding a bead breathes", (await loudness(p, 900)) > 0.02);
    await p.mouse.up();
    ok("pulling the jaw down opens it", (await p.evaluate(() => w.store.getState().artic.jaw)) > before + 0.2, before);
    ok("letting go ends the breath", !(await p.evaluate(() => w.store.getState().hold)));
    for (const [n, k, key] of [["Tongue.", "tbY", "ArrowUp"], ["Lips", "lipAp", "ArrowDown"], ["Soft palate", "velum", "ArrowDown"], ["Larynx", "larynx", "ArrowUp"]] as const) {
      const v = await p.evaluate((k) => w.store.getState().artic[k], k);
      await p.getByRole("button", { name: new RegExp(`^${n.replace(".", "\\.")}`) }).focus();
      for (let i = 0; i < 3; i++) await p.keyboard.press(key);
      ok(`${n} moves by arrow keys`, (await p.evaluate((k) => w.store.getState().artic[k], k)) !== v);
    }
    const c = (await p.locator(".vowels").boundingBox())!;
    await p.mouse.click(c.x + 30, c.y + 30);
    await p.waitForTimeout(200);
    const i = await p.locator(".readout .ipa").innerText();
    await p.mouse.click(c.x + c.width * 0.5, c.y + c.height - 14);
    await p.waitForTimeout(200);
    ok("the vowel chart changes the vowel", i !== (await p.locator(".readout .ipa").innerText()), i);
    await p.locator("h2").first().click();
    await p.keyboard.press("Space");
    ok("Space breathes", await p.evaluate(() => w.store.getState().hold));
    await p.keyboard.press("Space");
  }),
  book: async () => {
    for (const [name, size] of [["wide", WIDE], ["phone", PHONE]] as const) await open(size, async (p) => {
      await quiet(p);
      await nav(p, "Sing");
      await p.locator(".song-btn").click();
      for (const [tab, least] of [["English", 51], ["Hindi", 23], ["Bengali", 51]] as const) {
        await p.getByRole("button", { name: new RegExp(`^${tab}, `) }).click();
        ok(`${name}: a full book in ${tab}`, (await p.locator(".book-song").count()) >= least);
        const cut = await p.locator(".book-song").evaluateAll((es) => es.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent));
        ok(`${name}: no name is cut off`, !cut.length, cut);
        if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/book-${name}-${tab}.png` });
      }
      ok(`${name}: the book fits sideways`, (await overflow(p)) <= 0);
      await p.getByRole("button", { name: /^All, / }).click();
      const find = async (q: string) => (await p.getByLabel("Search the songbook").fill(q), p.locator(".book-song").allInnerTexts());
      ok(`${name}: found by name`, (await find("jingle"))[0]?.includes("Jingle Bells"));
      ok(`${name}: found in its own script`, (await find("एकला")).length === 0 && (await find("একলা")).length >= 1);
      ok(`${name}: found by writer`, (await find("tulsidas")).length >= 2);
      ok(`${name}: and says when there is nothing`, (await find("zzzz")).length === 0 && (await p.locator(".book-list [role=status]").isVisible()));
      await find("raghupati");
      await p.keyboard.press("Tab");
      for (let i = 0; i < 12 && !(await p.evaluate(() => document.activeElement?.classList.contains("book-song"))); i++) await p.keyboard.press("Tab");
      await p.keyboard.press("Enter");
      ok(`${name}: the keyboard picks a song`, (await p.evaluate(() => w.sing.getState().tune)) === "hi:raghupati" && !(await p.locator("dialog[open]").count()));
      await p.locator(".song-btn").click();
      await p.keyboard.press("Escape");
      ok(`${name}: Escape closes the book`, !(await p.locator("dialog[open]").count()));
      if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/book-${name}-closed.png` });
    });
  },
  // a tune file and words of the player's own: added, sung, changed, kept over a reload, removed
  own: async () => {
    const mary: [number, number, number][] = [[64, 0, 1], [62, 1, 1], [60, 2, 1], [62, 3, 1], [64, 4, 1], [64, 5, 1], [64, 6, 1], [62, 8, 1], [62, 9, 1], [62, 10, 2], [64, 12, 1], [67, 13, 1], [67, 14, 2]];
    const file = { name: "mary_lamb.mid", mimeType: "audio/midi", buffer: Buffer.from(midi([[tempo(0, 110)], [meta(0, 3, "Bass"), ...notes(mary.map(([m, t, d]) => [m - 28, t, d]), 1)], [meta(0, 3, "Vocals"), ...notes(mary)]])) };
    for (const [name, size] of [["wide", WIDE], ["phone", PHONE]] as const) await open(size, async (p) => {
      const sent: string[] = [];
      await quiet(p);
      await nav(p, "Sing");
      const book = () => p.locator(".song-btn").click(), add = () => p.getByRole("button", { name: "Add your own song" }).click();
      await book();
      await add();
      p.on("request", (r) => /^https?:/.test(r.url()) && !r.url().startsWith(URL_) && sent.push(r.url()));
      p.on("request", (r) => r.method() !== "GET" && sent.push(r.url()));
      const input = p.getByLabel("Tune file");
      await input.setInputFiles({ name: "song.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("ID3 this is not a midi file at all") });
      ok(`${name}: a file that isn't a tune is refused kindly`, (await p.locator(".own [role=alert]").innerText()).includes("isn’t a MIDI file"));
      await input.setInputFiles(file);
      ok(`${name}: the sung part is picked`, (await p.getByLabel("Melody").locator("option:checked").innerText()).startsWith("Vocals"));
      ok(`${name}: it is named from the file`, (await p.getByLabel("Name").inputValue()) === "Mary lamb");
      ok(`${name}: it can't be added without words`, await p.getByRole("button", { name: "Add to my songs" }).isDisabled());
      await p.getByRole("button", { name: "Listen" }).click();
      ok(`${name}: the tune can be heard first`, await p.locator(".own-tune").getByRole("button", { name: "Stop" }).isVisible());
      await p.getByLabel("Words, one line").fill("Mary had a little lamb\nLittle lamb, little lamb");
      await p.keyboard.press("Escape");
      await book();
      await add();
      ok(`${name}: closing by accident loses nothing`, (await p.getByLabel("Words, one line").inputValue()).startsWith("Mary had"));
      await p.locator(".own-fit summary").click();
      ok(`${name}: each line shows its fit`, (await p.locator(".own-fit li small").allInnerTexts()).join() === "7 syllables, 7 notes,6 syllables, 6 notes", await p.locator(".own-fit li small").allInnerTexts());
      ok(`${name}: the form fits`, (await overflow(p)) <= 0 && (await p.locator(".own").evaluate((e) => e.scrollWidth - e.clientWidth)) <= 0);
      if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/own-${name}.png` });
      await p.getByRole("button", { name: "Add to my songs" }).click();
      ok(`${name}: it is chosen, with its words`, (await p.locator(".song-btn b").innerText()) === "Mary lamb" && (await p.evaluate(() => w.sing.getState().lyrics)).startsWith("Mary had"));
      await p.locator(".rail .main-btn, .main-btn").first().click();
      ok(`${name}: it is sung`, await p.waitForFunction(() => w.sing.getState().at >= 3, null, { timeout: 15000 }).then(() => true, () => false));
      ok(`${name}: and heard`, (await loudness(p, 1200)) > 0.02);
      await p.reload();
      await p.waitForSelector(".opening.ready", { timeout: 40000 });
      await quiet(p);
      await nav(p, "Sing");
      ok(`${name}: it is still here after a reload`, (await p.locator(".song-btn b").innerText()) === "Mary lamb");
      await book();
      await p.getByRole("button", { name: /^Yours, 1/ }).click();
      if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/own-${name}-list.png` });
      await p.getByRole("button", { name: "Change Mary lamb" }).click();
      await p.getByLabel("Name").fill("My lamb");
      await p.getByRole("button", { name: "Save changes" }).click();
      ok(`${name}: it can be changed`, (await p.locator(".song-btn b").innerText()) === "My lamb");
      await book();
      await p.getByRole("button", { name: "Remove My lamb" }).click();
      await p.getByRole("button", { name: "Remove My lamb for good" }).click();
      ok(`${name}: and removed`, (await p.getByRole("button", { name: /^Yours, 0/ }).count()) === 1 && (await p.evaluate(() => localStorage.getItem("glass-choir-own-songs"))) === "[]");
      ok(`${name}: nothing was sent anywhere`, !sent.length, sent);
    });
  },
  // every song picked by hand from the book, heard, and its words lit: four pages at once
  songs: async () => void (await Promise.all([0, 1, 2, 3].map((k) => open(WIDE, async (p) => {
    await quiet(p);
    await nav(p, "Sing");
    await p.locator(".rail .main-btn").click();
    await p.locator(".song-btn").click();
    const all = await p.locator(".book-song").count(), bad: string[] = [];
    await p.keyboard.press("Escape");
    for (let i = k; i < all; i += 4) {
      await p.locator(".song-btn").click();
      const b = p.locator(".book-song").nth(i), name = (await b.innerText()).split("\n")[0];
      await b.click();
      const heard = await p.waitForFunction(() => { const s = w.sing.getState(), a = w.engine.analyserFast as AnalyserNode, x = new Float32Array(a.fftSize); a.getFloatTimeDomainData(x); return s.playing === s.tune && s.at >= 2 && x.some((v) => Math.abs(v) > 0.02); }, null, { timeout: 12000 }).then(() => true, () => false);
      if (!heard || !(await p.locator(".song-btn b").innerText()).includes(name) || !(await p.locator(".syl.mark").count())) bad.push(name);
    }
    ok(`songs ${k + 1} of 4: ${Math.ceil((all - k) / 4)} picked, heard and lit`, !bad.length, bad);
  })))),
  choir: () => open({ ...WIDE, acceptDownloads: true }, async (p) => {
    await p.getByRole("button", { name: "Hear the choir" }).click();
    await p.waitForFunction(() => w.choir.getState().status === "playing", null, { timeout: 30000 });
    ok("four voices are heard", (await loudness(p, 2000)) > 0.05);
    ok("four lines of notes", await p.evaluate(() => w.choir.getState().notes.filter((n: unknown[]) => n.length > 3).length === 4));
    await p.locator(".part-name").nth(1).click();
    ok("a part can be hushed", await p.evaluate(() => !w.choir.getState().parts[1].on));
    await p.locator(".solo").nth(1).click();
    await p.locator(".solo").nth(1).click();
    ok("and all brought back", await p.evaluate(() => w.choir.getState().parts.every((q: { on: boolean }) => q.on)));
    const [d] = await Promise.all([p.waitForEvent("download", { timeout: 40000 }), p.getByRole("button", { name: "Save WAV" }).click()]), b = readFileSync((await d.path())!);
    let peak = 0, sum = 0;
    for (let i = 44; i + 2 < b.length; i += 3) {
      const v = b.readIntLE(i, 3) / 8388607;
      peak = Math.max(peak, Math.abs(v));
      sum += v * v;
    }
    ok("the WAV is whole, stereo and full", b.toString("latin1", 0, 4) === "RIFF" && b.readUInt16LE(22) === 2 && b.readUInt32LE(40) === b.length - 44 && peak > 0.85 && peak < 0.9, { peak, rms: Math.sqrt(sum / (b.length / 3)) });
    const [z] = await Promise.all([p.waitForEvent("download", { timeout: 40000 }), p.getByRole("button", { name: "Save parts" }).click()]);
    ok("the parts come as a zip", readFileSync((await z.path())!).toString("latin1", 0, 2) === "PK");
    await p.getByRole("button", { name: "Round" }).click();
    await p.waitForFunction(() => w.choir.getState().style === "round");
    await nav(p, "Sing");
    ok("leaving stops the choir", await p.evaluate(() => w.choir.getState().status === "idle"));
  }),
  beasts: () => open(WIDE, async (p) => {
    await quiet(p);
    await nav(p, "Bestiary");
    for (const id of ["songbird", "seal", "alligator", "elephant", "cat", "spermwhale"]) {
      await p.evaluate((id) => w.store.getState().setCreature(id), id);
      const n = await p.locator(".calls button").count();
      await p.locator(".calls button").nth(n > 1 ? 1 : 0).click();
      ok(`${id} calls`, (await loudness(p, 1300)) > 0.005);
    }
    await p.waitForTimeout(1500);
    const at = await p.evaluate(() => { const a = w.stage.animals.get("cat"); return w.stage.screen(a.group.position.clone().setY(a.group.position.y + 9)); });
    await p.mouse.click(at.x, at.y);
    ok("an animal can be picked in the picture", (await p.evaluate(() => w.store.getState().creature)) === "cat", at);
  }),
  beatbox: () => open(WIDE, async (p) => {
    await quiet(p);
    await nav(p, "Beatbox");
    await p.waitForTimeout(3500);
    const cell = (r: number, s: number) => p.evaluate(([r, s]) => {
      const R = w.stage.rose, rad = R.radius, q = 0.2 + ((r + 0.5 + 0.38) / 10) * 0.755, a = (s / 16) * Math.PI * 2, v = R.mesh.position.clone().set(Math.sin(a) * q * rad, Math.cos(a) * q * rad, 0);
      return w.stage.screen(R.mesh.localToWorld(v));
    }, [r, s] as const);
    for (const [r, s] of [[2, 3], [9, 13], [5, 8]] as const) {
      const at = await cell(r, s), was = await p.evaluate((s) => w.store.getState().beat.steps[s]?.id ?? null, s);
      await p.mouse.click(at.x, at.y);
      const now = await p.evaluate((s) => w.store.getState().beat.steps[s]?.id ?? null, s);
      ok(`a petal of ring ${r + 1} sets step ${s + 1}`, now && now !== was, { at, was, now });
    }
    const hub = await p.evaluate(() => w.stage.screen(w.stage.rose.mesh.position));
    await p.mouse.click(hub.x, hub.y);
    await p.waitForFunction(() => w.store.getState().beat.playing);
    ok("the heart starts the beat", (await loudness(p, 1500)) > 0.05);
    await p.mouse.click(hub.x, hub.y);
    ok("and stops it", !(await p.evaluate(() => w.store.getState().beat.playing)));
    await p.getByRole("button", { name: "Steps", exact: true }).click();
    ok("the grid shows the same beat", (await p.locator(".steps button.on").count()) === (await p.evaluate(() => w.store.getState().beat.steps.filter(Boolean).length)));
    await p.keyboard.press("4");
    ok("a number key hits a sound", (await loudness(p, 400)) > 0.05);
  }),
  page: () => open(WIDE, async (p) => {
    const under = async (name: string, by: string) => { const a = (await p.locator(name).boundingBox())!, b = (await p.locator(by).boundingBox())!; return b.y >= a.y + a.height * 0.6 && b.y < a.y + a.height + 30 && Math.abs(a.x - b.x) < 12; };
    ok("the maker is written under the name", await under(".opening .big-mark", ".opening .by"));
    await quiet(p);
    await p.getByRole("button", { name: "Change to candlelight" }).click();
    await p.waitForFunction(() => w.stage.chapel.day.value === 0);
    ok("candlelight comes", true);
    await p.getByRole("button", { name: "Sound and room" }).click();
    await p.getByRole("button", { name: "Cathedral" }).click();
    ok("the room changes", (await p.evaluate(() => w.engine.room)) === "nave");
    await p.keyboard.press("Escape");
    await p.getByRole("button", { name: "What is shown" }).click();
    await p.locator(".pop-box .chip", { hasText: "Glass" }).click();
    ok("the glass can be hidden", await p.evaluate(() => !w.store.getState().view.face));
    await p.locator(".pop-box .chip", { hasText: "Only the chapel" }).click();
    await p.waitForTimeout(1000);
    ok("the panels can be put away", !(await p.locator(".rail").isVisible()));
    await p.getByRole("button", { name: "Bring back the panels" }).click();
    await p.getByRole("button", { name: "About", exact: true }).click();
    ok("about opens", await p.locator("dialog[open]").isVisible());
    await p.keyboard.press("Escape");
    ok("and close", !(await p.locator("dialog[open]").count()));
    await p.getByLabel("Words to sing").fill("Shared words");
    await p.getByRole("button", { name: "Copy a link to this" }).click();
    const link = await p.evaluate(() => navigator.clipboard.readText());
    ok("a link is copied", link.includes("#s="), link);
    await open(WIDE, async (q) => {
      await q.getByRole("button", { name: "Open what was shared" }).click();
      ok("a shared link opens with its words", (await q.getByLabel("Words to sing").inputValue()) === "Shared words");
      ok("in its room", (await q.evaluate(() => w.engine.room)) === "nave");
    }, link.slice(link.indexOf("#")));
  }),
  phone: () => open(PHONE, async (p) => {
    await quiet(p);
    for (const n of ["Sing", "Choir", "Speak", "Play", "Bestiary", "Beatbox"]) {
      await nav(p, n);
      await p.waitForTimeout(350);
      ok(`${n}: nothing sticks out sideways`, (await overflow(p)) <= 0, await overflow(p));
      const small = await p.evaluate(() => [...document.querySelectorAll<HTMLElement>("button, select, a, [role=slider]")].filter((e) => e.offsetParent && !e.closest(".keys, .steps, .chart, dialog, .opening, .syls")).map((e) => ({ t: (e.getAttribute("aria-label") ?? e.innerText).slice(0, 24), h: e.getBoundingClientRect().height, w: e.getBoundingClientRect().width })).filter((r) => r.h < 32 || r.w < 24));
      ok(`${n}: everything is big enough to touch`, !small.length, small);
      const by = await p.locator(".top .by").boundingBox(), h1 = await p.locator("h1").boundingBox();
      ok(`${n}: the maker is under the name`, by && h1 && by.y > h1.y + 15 && by.y < h1.y + 50);
      const covered = await p.evaluate(() => { const b = document.querySelector(".sec-lead .main-btn, .calls .main-btn")!; b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return b.contains(e); });
      ok(`${n}: its main button can be reached`, covered);
    }
  }),
  small: async () => {
    for (const [width, height] of [[1024, 700], [768, 1024], [844, 390], [320, 640], [1920, 1080]]) await open({ viewport: { width, height } }, async (p) => {
      await quiet(p);
      await p.waitForTimeout(500);
      for (const n of ["Speak", "Beatbox"]) {
        await nav(p, n);
        await p.waitForTimeout(200);
        ok(`${width}×${height} ${n}: fits sideways`, (await overflow(p)) <= 0, await overflow(p));
      }
      if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/size-${width}.png` });
    });
  },
  plain: async () => {
    // no 3D at all: the voice still works (three.js says why in the console: that is expected)
    await open(WIDE, async (p, errors) => {
      await quiet(p);
      await p.locator(".rail .main-btn").click();
      await p.waitForTimeout(1200);
      errors.splice(0, 99, ...errors.filter((e) => !/WebGL/.test(e)));
      ok("without WebGL the panels work", await p.locator(".view.still").count() && (await p.locator(".main-btn.playing").count()));
      if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/no-webgl.png` });
    }, "", ["--disable-gpu", "--disable-3d-apis"]);
    await open({ ...WIDE, reducedMotion: "reduce" }, async (p) => {
      await quiet(p);
      await p.waitForTimeout(400);
      const a = await p.evaluate(() => w.stage.camera.position.toArray());
      await p.waitForTimeout(400);
      ok("with reduced motion the camera is there at once and stays", JSON.stringify(a.map(Math.round)) === JSON.stringify((await p.evaluate(() => w.stage.camera.position.toArray())).map(Math.round)));
    });
  },
};

const want = process.argv.slice(2);
for (const [name, run] of Object.entries(GROUPS)) if (!want.length || want.includes(name)) {
  console.log(name);
  await run();
}
console.log(failed ? `${failed} failed` : "all good");
process.exit(failed ? 1 : 0);
