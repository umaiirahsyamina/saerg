/**
 * EventBus.ts — a tiny "publish / subscribe" helper.
 *
 * The game logic announces that something happened ("outcome", "ended", ...)
 * without knowing who is listening. The HUD, audio and analytics each subscribe
 * to the events they care about. This keeps the rules separate from the screen.
 *
 * `Events` is a list of event names and the data each one carries, so
 * TypeScript checks every `emit` and `on` call.
 */
export class EventBus<Events extends object> {
  private readonly listeners = new Map<keyof Events, Set<(payload: never) => void>>();

  /**
   * Start listening to an event.
   * @returns a function that stops listening when called.
   */
  on<Name extends keyof Events>(
    event: Name,
    listener: (payload: Events[Name]) => void,
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as (payload: never) => void);
    return () => set.delete(listener as (payload: never) => void);
  }

  /** Tell every listener of `event` that it happened. */
  emit<Name extends keyof Events>(event: Name, payload: Events[Name]): void {
    // Copy first, so a listener may safely unsubscribe while we are looping.
    for (const listener of [...(this.listeners.get(event) ?? [])]) {
      (listener as (payload: Events[Name]) => void)(payload);
    }
  }
}
