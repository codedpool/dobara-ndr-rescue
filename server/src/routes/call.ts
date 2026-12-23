import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { OrchestratorError, type Orchestrator } from "../agent/orchestrator.js";
import type { Signer } from "../console/session.js";
import { logger } from "../lib/logger.js";
import { RateLimiter } from "../lib/rateLimit.js";
import type { Store } from "../store/types.js";
import type { VoiceKit } from "../voice/index.js";
import { CallSession, type CallLimits } from "../voice/session.js";
import { readChatToken } from "./chat.js";

export interface CallDeps extends VoiceKit {
  orch: Orchestrator;
  store: Store;
  signer: Signer;
  maxCallMs?: number;
  callsPerDay?: number;
  callsPerIpPerHour?: number;
  limits?: Partial<CallLimits>;
}

/** Longest single utterance: 25 seconds of 16 kHz 16-bit audio, with a little room. */
const MAX_FRAME = 16_000 * 2 * 26;

const control = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string().max(1000) }),
  z.object({ type: z.literal("barge") }),
  z.object({ type: z.literal("unsure") }),
  z.object({ type: z.literal("language"), lang: z.enum(["en", "hinglish", "hi", "ta"]) }),
  z.object({ type: z.literal("hangup") }),
]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type App = FastifyInstance<any, any, any, any>;

/**
 * The customer's end of a call. Opening the socket answers the ringing call. The browser sends one binary frame per
 * finished utterance (16 kHz mono PCM) and small JSON messages; it gets captions as JSON and speech as 24 kHz PCM.
 */
export async function registerCallRoutes(app: App, d: CallDeps): Promise<void> {
  await app.register(websocket, { options: { maxPayload: MAX_FRAME } });
  const rl = new RateLimiter();

  await app.register(async (r: App) => {
    r.get<{ Params: { token: string } }>("/api/call/:token/ws", { websocket: true }, (socket, req) => {
      let session: CallSession | null = null;
      let gone = false;
      const send = (m: unknown) => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(m));
      };
      const refuse = (message: string) => {
        send({ type: "refused", message });
        socket.close(1008);
      };

      // listeners first: the socket is live while we are still looking things up
      socket.on("message", (data: Buffer, isBinary: boolean) => {
        if (!session) return;
        if (isBinary) return session.onAudio(data);
        let m: z.infer<typeof control>;
        try {
          m = control.parse(JSON.parse(data.toString()));
        } catch {
          return;
        }
        if (m.type === "text") session.onText(m.text);
        else if (m.type === "barge") session.onBarge();
        else if (m.type === "unsure") session.onUnsure();
        else if (m.type === "language") session.onLanguage(m.lang);
        else session.onHangup();
      });
      socket.on("close", () => {
        gone = true;
        session?.onHangup();
      });
      socket.on("error", (err: Error) => logger.warn({ err: err.message }, "call socket error"));

      void (async () => {
        const id = readChatToken(d.signer, req.params.token);
        if (!id) return refuse("this link is not valid or has expired");
        if (rl.take(`ip:${req.ip}`, d.callsPerIpPerHour ?? 12, 3_600_000) || rl.take("all", d.callsPerDay ?? 100, 86_400_000)) {
          return refuse("too many calls right now; please carry on in the chat");
        }
        const { conversation, call } = await d.orch.answerCall(id);
        const voice = d.newVoice(conversation.state.lang ?? "en");
        session = new CallSession({
          orch: d.orch, policy: d.orch.policyFor(conversation.brand), voice, stt: d.stt, send,
          audio: (pcm) => { if (socket.readyState === socket.OPEN) socket.send(pcm, { binary: true }); },
          close: () => socket.close(1000),
          limits: { ...(d.maxCallMs ? { maxMs: d.maxCallMs } : {}), ...d.limits },
        }, conversation, call);
        if (gone) return session.onHangup();
        session.start();
      })().catch((err: unknown) => {
        if (err instanceof OrchestratorError) return refuse(err.message);
        logger.error({ err }, "could not start a call");
        refuse("the call could not be connected");
      });
    });
  });
}
