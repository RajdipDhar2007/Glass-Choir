/**
 * A film of the singer: the chapel's picture copied as it is drawn into an upright frame, with the
 * room's sound, through the browser's own recorder (MP4 where it can, else WebM).
 */
import { engine } from "../audio/AudioEngine.ts";
import { theStage } from "../world/current.ts";

const W = 720, H = 1280, TYPES = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
// the MP4 sound encoder on Windows takes 44.1 or 48 kHz only: the lighter audio a slow device gets goes to WebM
const pick = (): string | null => (typeof MediaRecorder === "undefined" || !("captureStream" in HTMLCanvasElement.prototype) ? null : (TYPES.find((t) => MediaRecorder.isTypeSupported(t) && !(engine.light && t.startsWith("video/mp4"))) ?? null));
export const canRecord = (): boolean => pick() !== null && theStage() !== null;

export class Clip {
  private readonly frame = document.createElement("canvas");
  private readonly chunks: Blob[] = [];
  private readonly rec: MediaRecorder;
  private readonly video: MediaStreamTrack[];
  private readonly ended: Promise<void>;
  private failed = false;
  private readonly draw: () => void;

  static start(): Clip {
    const audio = engine.recordStream(), type = pick();
    if (!audio || !type || !theStage()) throw new Error("this browser can't film");
    return new Clip(audio, type);
  }

  private constructor(audio: MediaStream, private readonly type: string) {
    const stage = theStage()!, c = this.frame, ctx = c.getContext("2d")!;
    c.width = W;
    c.height = H;
    this.draw = () => {
      const s = stage.canvas, k = Math.max(W / s.width, H / s.height), focus = stage.focus(), w = W / k, h = H / k;
      const x = Math.min(s.width - w, Math.max(0, focus.x * s.width - w / 2)), y = Math.min(s.height - h, Math.max(0, focus.y * s.height - h * 0.46));
      ctx.drawImage(s, x, y, w, h, 0, 0, W, H);
      const g = ctx.createLinearGradient(0, H - 190, 0, H);
      g.addColorStop(0, "rgba(8,8,10,0)");
      g.addColorStop(1, "rgba(8,8,10,.8)");
      ctx.fillStyle = g;
      ctx.fillRect(0, H - 190, W, 190);
      ctx.textAlign = "center";
      ctx.fillStyle = "#f4efe4";
      ctx.font = '500 54px "Grenze Gotisch", serif';
      ctx.fillText("Glass Choir", W / 2, H - 78);
      ctx.font = '500 22px "Alegreya Sans", sans-serif';
      ctx.fillStyle = "rgba(244,239,228,.8)";
      ctx.fillText("A Rajdip Dhar Project", W / 2, H - 40);
    };
    this.draw();
    stage.afterFrame.add(this.draw);
    this.video = c.captureStream(30).getVideoTracks();
    this.rec = new MediaRecorder(new MediaStream([...this.video, ...audio.getAudioTracks()]), { mimeType: type, videoBitsPerSecond: 7_000_000 });
    this.rec.ondataavailable = (e) => void (e.data.size && this.chunks.push(e.data));
    this.rec.onerror = () => (this.failed = true);
    this.ended = new Promise((ok) => (this.rec.onstop = () => (this.free(), ok())));
    this.rec.start(500);
  }

  async stop(name: string): Promise<File> {
    if (this.rec.state !== "inactive") this.rec.stop();
    await this.ended;
    if (this.failed || !this.chunks.length) throw new Error("the recording failed");
    const type = this.type.split(";")[0];
    return new File(this.chunks, `${name}.${type === "video/mp4" ? "mp4" : "webm"}`, { type });
  }
  cancel(): void {
    if (this.rec.state !== "inactive") this.rec.stop();
    this.free();
  }
  private free(): void {
    theStage()?.afterFrame.delete(this.draw);
    for (const t of this.video) t.stop();
  }
}
