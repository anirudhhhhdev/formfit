import { useEffect, useRef, useState } from "react";

// Hands-free control with the Web Speech API (B2). Optional and off by default: Chrome and Safari send
// the microphone audio to their own speech service, so the UI says so before it is turned on.
// Firefox doesn't support it; there the keyboard, the big buttons and automatic sets do the job.

export type VoiceCommand = "next" | "pause" | "resume" | "finish";

const PHRASES: [VoiceCommand, RegExp][] = [
  ["finish", /\b(end|finish|stop)( the| my)? (session|workout)\b/],
  ["next", /\bnext set\b/],
  ["resume", /\b(resume|continue)\b/],
  ["pause", /\bpause\b/],
];

export function parseCommand(text: string): VoiceCommand | null {
  const s = text.toLowerCase();
  return PHRASES.find(([, re]) => re.test(s))?.[0] ?? null;
}

type Recognition = {
  continuous: boolean; interimResults: boolean; lang: string;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void; stop(): void;
};
type Win = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

export function useVoiceCommands(listen: boolean, onCommand: (c: VoiceCommand) => void) {
  const Ctor = typeof window === "undefined" ? undefined : (window as Win).SpeechRecognition ?? (window as Win).webkitSpeechRecognition;
  const [error, setError] = useState<string | null>(null);
  const handler = useRef(onCommand);
  useEffect(() => { handler.current = onCommand; }, [onCommand]);

  useEffect(() => {
    if (!listen || !Ctor) return;
    const rec = new Ctor();
    let on = true;
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = "en-US";
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const c = parseCommand(e.results[i][0].transcript);
        if (c) handler.current(c);
      }
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        on = false;
        setError("The microphone is blocked, so voice commands are off.");
      }
    };
    // browsers end recognition after a silence: start it again while the workout runs
    rec.onend = () => { if (on) setTimeout(() => { if (on) try { rec.start(); } catch { /* already running */ } }, 300); };
    try { rec.start(); } catch { /* already running */ }
    return () => { on = false; rec.onend = null; rec.stop(); };
  }, [listen, Ctor]);

  return { supported: !!Ctor, error };
}
