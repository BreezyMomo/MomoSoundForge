import { createContext } from "react";
import type { ConnectionStatus, ModelRequest } from "../aiConnection";

type Brief = { requestId: string; count: number };
type Offer = {
  brief: Brief;
  submit: (raw: unknown, active: () => boolean) => Promise<void>;
};

// A composer explicitly opens one submission slot. No access to the live project.
export class MusicExchange {
  private open?: Offer;
  private processing?: Offer;

  offer(brief: Brief, submit: Offer["submit"]) {
    const slot = { brief, submit };
    this.open = slot;
    return () => {
      if (this.open === slot) this.clear();
    };
  }

  clear() {
    this.open = undefined;
  }

  async handle(
    op: string,
    args: Record<string, unknown>,
    active: () => boolean,
  ) {
    const slot = this.open;
    if (!slot || !active()) throw Error("aiMusic.closed");
    if (op === "music_brief") return slot.brief;
    if (
      op !== "music_submit" ||
      args.requestId !== slot.brief.requestId ||
      this.processing === slot
    )
      throw Error("ai.stale");
    const { candidates } = args;
    if (!Array.isArray(candidates) || candidates.length !== slot.brief.count)
      throw Error("aiScore.invalid");
    const current = () => this.open === slot && active();
    this.processing = slot;
    try {
      await slot.submit({ candidates }, current);
      if (!current()) throw Error("ai.stale");
      this.clear();
      return { accepted: candidates.length, projectChanged: false };
    } finally {
      if (this.processing === slot) this.processing = undefined;
    }
  }
}

export type MusicBridge = {
  status: ConnectionStatus;
  connect: (origin: string) => Promise<void>;
  disconnect: () => Promise<void>;
  settings?: { baseUrl: string; model: string };
  model: (body: ModelRequest, signal?: AbortSignal) => Promise<unknown>;
  exchange: MusicExchange;
};
export const MusicContext = createContext<MusicBridge | null>(null);
