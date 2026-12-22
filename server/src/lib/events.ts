import { EventEmitter } from "node:events";

/** What the console needs to know to refresh: which conversation changed, and its headline state. */
export interface ConversationChanged {
  id: string;
  awb: string;
  status: string;
  mode: string;
  needsHuman: boolean;
  source: string;
  updatedAt: string;
}

/** In-process fan-out for live updates (one server instance). */
export class ConversationEvents {
  private readonly ee = new EventEmitter();
  constructor() {
    this.ee.setMaxListeners(200);
  }
  emit(e: ConversationChanged): void {
    this.ee.emit("changed", e);
  }
  on(fn: (e: ConversationChanged) => void): () => void {
    this.ee.on("changed", fn);
    return () => this.ee.off("changed", fn);
  }
}
