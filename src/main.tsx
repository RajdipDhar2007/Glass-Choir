/** Loads the voice engine first (the panels use it as they load), then the page. */
import "./styles.css";
import { initChimera } from "./wasm/chimera.ts";

const root = document.getElementById("root")!;

async function boot(): Promise<void> {
  try {
    await initChimera();
    const [{ createRoot }, { App }, { engine }] = await Promise.all([import("react-dom/client"), import("./ui/App.tsx"), import("./audio/AudioEngine.ts")]);
    if (import.meta.env.PROD) engine.keepWorklet().catch(() => {});
    createRoot(root).render(<App />);
  } catch (e) {
    console.error(e);
    const box = document.createElement("div"), p = document.createElement("p"), b = document.createElement("button");
    box.className = "boot-error";
    p.textContent = `Glass Choir could not load: ${e instanceof Error ? e.message : String(e)}`;
    b.textContent = "Try again";
    b.className = "main-btn";
    b.onclick = () => location.reload();
    box.append(p, b);
    root.replaceChildren(box);
  }
}
void boot();
