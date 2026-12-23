import { useCallback, useEffect, useRef, useState } from "react";
import { downsample, Endpointer } from "./endpointer";

export type CallLang = "en" | "hinglish" | "hi" | "ta";
export type Mic = "asking" | "on" | "muted" | "off";
export interface CallState {
  phase: "idle" | "connecting" | "live" | "ended";
  lang: CallLang | null;
  /** What the agent is saying now, or said last. */
  line: string;
  /** What we heard the customer say last. */
  heard: string;
  doing: "speaking" | "listening" | "thinking";
  mic: Mic;
  since: number | null;
  /** Why it stopped, when it stopped for a reason worth telling. */
  notice: string | null;
}
const IDLE: CallState = { phase: "idle", lang: null, line: "", heard: "", doing: "listening", mic: "asking", since: null, notice: null };
const SPEAK_LANG: Record<CallLang, string> = { en: "en-IN", hinglish: "hi-IN", hi: "hi-IN", ta: "ta-IN" };

/** One call: microphone in, agent's voice out, captions either way. Lives outside React so audio never waits for a render. */
class Line {
  private readonly ctx = new AudioContext();
  private readonly out = this.ctx.createGain();
  private readonly meter = this.ctx.createAnalyser();
  private readonly ear = new Endpointer();
  private ws: WebSocket | null = null;
  private stream: MediaStream | null = null;
  private playing = new Set<AudioBufferSourceNode>();
  private playAt = 0;
  private closing = false;
  private muted = false;
  private rate = 24_000;
  private wave = new Uint8Array(64);
  state: CallState = { ...IDLE, phase: "connecting" };

  constructor(private readonly url: string, private readonly changed: (s: CallState) => void) {
    this.meter.fftSize = 128;
    this.out.connect(this.meter);
    this.meter.connect(this.ctx.destination);
    void this.ctx.resume();
  }

  private set(p: Partial<CallState>) {
    this.state = { ...this.state, ...p };
    this.changed(this.state);
  }

  /** Must be called from a tap, or the browser keeps the sound off. */
  async open(): Promise<void> {
    // the socket answers the call; do not make the ringing wait for a permission prompt
    void this.openMic();
    const ws = (this.ws = new WebSocket(this.url));
    ws.binaryType = "arraybuffer";
    ws.onmessage = (e) => (typeof e.data === "string" ? this.event(JSON.parse(e.data as string) as Record<string, unknown>) : this.play(e.data as ArrayBuffer));
    ws.onclose = () => this.wrapUp(this.state.phase === "connecting" ? "The call didn't connect. You can carry on in the chat." : null);
  }

  private async openMic(): Promise<void> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (this.closing) return stream.getTracks().forEach((t) => t.stop());
      this.stream = stream;
      await this.ctx.audioWorklet.addModule("/mic.js");
      const node = new AudioWorkletNode(this.ctx, "mic");
      node.port.onmessage = (e) => this.listen(e.data as Float32Array);
      this.ctx.createMediaStreamSource(stream).connect(node);
      this.set({ mic: "on" });
    } catch {
      this.set({ mic: "off" });
    }
  }

  private listen(chunk: Float32Array): void {
    if (this.muted || this.closing || this.ws?.readyState !== WebSocket.OPEN) return;
    const over = this.playing.size > 0;
    for (const h of this.ear.feed(downsample(chunk, this.ctx.sampleRate), over)) {
      if (h.kind === "start") {
        if (over) this.interrupt();
      } else this.ws.send(h.pcm.buffer as ArrayBuffer);
    }
  }

  private interrupt(): void {
    this.hushSpeaker();
    this.tell({ type: "barge" });
    this.set({ doing: "listening" });
  }

  private hushSpeaker(): void {
    for (const n of this.playing) n.stop();
    this.playing.clear();
    this.playAt = 0;
    window.speechSynthesis?.cancel();
  }

  private play(data: ArrayBuffer): void {
    const pcm = new Int16Array(data);
    if (!pcm.length || this.ctx.state === "closed") return;
    const buf = this.ctx.createBuffer(1, pcm.length, this.rate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i]! / 32768;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.out);
    // a small head start on the first chunk of a line absorbs network jitter
    this.playAt = Math.max(this.playAt, this.ctx.currentTime + (this.playing.size ? 0 : 0.08));
    src.start(this.playAt);
    this.playAt += buf.duration;
    this.playing.add(src);
    if (this.state.doing !== "speaking") this.set({ doing: "speaking" });
    src.onended = () => {
      this.playing.delete(src);
      if (!this.playing.size && this.state.doing === "speaking") this.set({ doing: "listening" });
    };
  }

  private event(m: Record<string, unknown>): void {
    switch (m.type) {
      case "ready":
        this.rate = m.rate as number;
        return this.set({ phase: "live", lang: m.lang as CallLang, since: Date.now() });
      case "say":
        return this.set({ line: m.text as string, lang: m.lang as CallLang });
      case "said":
        // no speech engine answered: let the phone itself read the line
        if (!m.audio && "speechSynthesis" in window) {
          const u = new SpeechSynthesisUtterance(this.state.line);
          u.lang = SPEAK_LANG[this.state.lang ?? "en"];
          window.speechSynthesis.speak(u);
        }
        return;
      case "heard":
        return this.set({ heard: m.text as string, doing: "thinking" });
      case "thinking":
        return this.set({ doing: "thinking" });
      case "listening":
        if (!this.playing.size) this.set({ doing: "listening" });
        return;
      case "refused":
        return this.wrapUp(`${String(m.message).replace(/^./, (c) => c.toUpperCase())}.`);
      case "ended": {
        // hear the goodbye out before the screen goes away
        this.closing = true;
        this.stopMic();
        const left = Math.max(0, this.playAt - this.ctx.currentTime);
        setTimeout(() => this.wrapUp(null), Math.min(15_000, left * 1000 + 700));
      }
    }
  }

  tell(m: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  say(text: string): void {
    this.hushSpeaker();
    this.tell({ type: "text", text });
  }

  language(lang: CallLang): void {
    this.hushSpeaker();
    this.tell({ type: "language", lang });
  }

  mute(on: boolean): void {
    this.muted = on;
    this.ear.reset();
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = !on));
    this.set({ mic: on ? "muted" : "on" });
  }

  /** 0 to 1: how loud whoever is talking is, for the moving picture. */
  loudness(): number {
    if (this.playing.size) {
      this.meter.getByteTimeDomainData(this.wave);
      let peak = 0;
      for (const v of this.wave) peak = Math.max(peak, Math.abs(v - 128));
      return Math.min(1, peak / 70);
    }
    return this.muted ? 0 : this.ear.level;
  }

  private stopMic(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  hangup(): void {
    this.tell({ type: "hangup" });
    this.wrapUp(null);
  }

  private wrapUp(notice: string | null): void {
    if (this.state.phase === "ended") return;
    this.closing = true;
    this.hushSpeaker();
    this.stopMic();
    this.ws?.close();
    if (this.ctx.state !== "closed") void this.ctx.close();
    this.set({ phase: "ended", notice });
  }
}

export function useCall(token: string) {
  const [state, setState] = useState<CallState>(IDLE);
  const line = useRef<Line | null>(null);
  useEffect(() => () => line.current?.hangup(), []);

  const answer = useCallback(() => {
    if (line.current && line.current.state.phase !== "ended") return;
    line.current = new Line(`${location.origin.replace(/^http/, "ws")}/api/call/${token}/ws`, setState);
    setState(line.current.state);
    void line.current.open();
  }, [token]);

  return {
    state, answer,
    hangup: useCallback(() => line.current?.hangup(), []),
    say: useCallback((t: string) => line.current?.say(t), []),
    language: useCallback((l: CallLang) => line.current?.language(l), []),
    mute: useCallback((on: boolean) => line.current?.mute(on), []),
    loudness: useCallback(() => line.current?.loudness() ?? 0, []),
    dismiss: useCallback(() => setState(IDLE), []),
  };
}

/** The double ring of an Indian phone. Silent if the browser will not play sound before a tap. */
export function ringTone(): () => void {
  let ctx: AudioContext;
  try {
    ctx = new AudioContext();
  } catch {
    return () => undefined;
  }
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(ctx.destination);
  const tones = [400, 425].map((f) => {
    const o = ctx.createOscillator();
    o.frequency.value = f;
    o.connect(gain);
    o.start();
    return o;
  });
  const cycle = () => {
    const t = ctx.currentTime + 0.05;
    for (const at of [0, 0.6]) {
      gain.gain.setTargetAtTime(0.06, t + at, 0.01);
      gain.gain.setTargetAtTime(0, t + at + 0.4, 0.01);
    }
  };
  cycle();
  const timer = setInterval(cycle, 3000);
  return () => {
    clearInterval(timer);
    tones.forEach((o) => o.stop());
    void ctx.close();
  };
}
