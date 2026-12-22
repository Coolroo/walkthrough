import type { ProgressSnapshot, Tour } from "./types.js";

/** What the walkthrough tells a listener, by event type. */
export type WalkthroughEvents = {
  start: { tour: Tour; restarted: boolean };
  step: { tour: Tour; index: number; stepId: string };
  skip: { tour: Tour; index: number; stepId: string };
  finish: { tour: Tour };
  close: { tour: Tour | null };
  decline: { tour: Tour };
  rate: { tour: Tour; helpful: boolean };
  timeout: { tour: Tour; index: number; stepId: string };
  progress: { progress: ProgressSnapshot };
  error: { error: unknown; where: string };
};

export type EventType = keyof WalkthroughEvents;
export type Listener<K extends EventType> = (e: WalkthroughEvents[K]) => void;

/** A small typed event bus. A listener that throws does not stop others. */
export class Emitter {
  private listeners = new Map<EventType, Set<(e: unknown) => void>>();

  on<K extends EventType>(type: K, fn: Listener<K>): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    const f = fn as (e: unknown) => void;
    set.add(f);
    return () => {
      set.delete(f);
    };
  }

  emit<K extends EventType>(type: K, e: WalkthroughEvents[K]): void {
    for (const fn of this.listeners.get(type) ?? []) {
      try {
        fn(e);
      } catch (error) {
        if (type !== "error") this.emit("error", { error, where: `on ${type}` });
      }
    }
  }
}
