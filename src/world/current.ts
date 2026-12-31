import type { Stage } from "./stage.ts";

/** The one stage on the page, if this browser could draw it. */
let stage: Stage | null = null;
export const theStage = (): Stage | null => stage;
export const setStage = (s: Stage | null): void => void (stage = s);
