import { useCallback, useEffect, useRef, useState } from "react";
import type { Message } from "@/hooks/use-support-session";
import type { Config } from "@/lib/support-api";
import { recognitionConstructor, recognitionError, speechChunks, speechText, type BrowserRecognition } from "@/lib/voice";

interface VoiceJob {
  id: string;
  state: "starting" | "listening" | "done" | "cancelled" | "error";
  text: string;
  error: string;
  remaining: number;
  hearing: boolean;
  silence: number;
}

function savedReadReplies() {
  try { return localStorage.getItem("orvyn-read-replies") === "true"; } catch { return false; }
}

export function useVoice(config: Config | null, messages: Message[], onTranscript: (text: string) => void) {
  const native = !!config?.nativeVoice && import.meta.env.VITE_ORVYN_DEMO !== "1";
  const inputSupported = native || (!!recognitionConstructor() && window.isSecureContext);
  const outputSupported = "AudioContext" in window;
  const [phase, setPhase] = useState<"idle" | "starting" | "recording" | "finishing">("idle");
  const [secondsLeft, setSecondsLeft] = useState(3);
  const [hearingSpeech, setHearingSpeech] = useState(false);
  const [interim, setInterim] = useState("");
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [readReplies, setReadReplies] = useState(savedReadReplies);
  const generation = useRef(0);
  const mounted = useRef(true);
  const recognition = useRef<BrowserRecognition | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const audioSource = useRef<AudioBufferSourceNode | null>(null);
  const audioRequest = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const countdown = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const restart = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const polling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingNative = useRef<Promise<VoiceJob> | null>(null);
  const nativeId = useRef("");
  const transcriptCallback = useRef(onTranscript);
  transcriptCallback.current = onTranscript;
  const seen = useRef(new Set(messages.map(message => message.id)));

  const request = useCallback(async (action: string, body: object, keepalive = false): Promise<VoiceJob> => {
    const response = await fetch("/api/voice/" + action, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Orvyn-Token": config?.token ?? "" },
      body: JSON.stringify(body), keepalive, signal: AbortSignal.timeout(10000),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Windows speech is unavailable. Try again.");
    return result;
  }, [config?.token]);

  const clearClock = useCallback(() => {
    clearTimeout(timer.current);
    clearInterval(countdown.current);
  }, []);

  const release = useCallback(async () => {
    clearClock();
    clearTimeout(restart.current); clearTimeout(polling.current);
    const previous = recognition.current;
    recognition.current = null;
    if (previous) {
      previous.onend = null; previous.onstart = null; previous.onerror = null; previous.onresult = null;
      previous.onspeechstart = null; previous.onspeechend = null;
      try { previous.abort(); } catch { /* Already stopped. */ }
    }
    audioRequest.current?.abort(); audioRequest.current = null;
    const source = audioSource.current;
    audioSource.current = null;
    if (source) { source.stop(); source.disconnect(); }
    const pending = pendingNative.current;
    const id = nativeId.current;
    pendingNative.current = null; nativeId.current = "";
    try {
      const jobId = id || (await pending)?.id;
      if (jobId) await request("stop", { id: jobId }, true);
    } catch { /* A finished or expired job is already silent. */ }
  }, [request, clearClock]);

  const stop = useCallback(() => {
    generation.current++;
    if (mounted.current) { setPhase("idle"); setHearingSpeech(false); setInterim(""); setSpeakingId(null); }
    return release();
  }, [release]);

  const unlockAudio = useCallback(() => {
    if (!outputSupported) return null;
    const context = audioContext.current ?? new AudioContext();
    audioContext.current = context;
    void context.resume().catch(() => {});
    return context;
  }, [outputSupported]);

  const silenceClock = useCallback((finish: () => void, duration = 3000) => {
    clearClock();
    setPhase("recording"); setHearingSpeech(false); setSecondsLeft(Math.ceil(duration / 1000));
    const deadline = performance.now() + duration;
    countdown.current = setInterval(() => setSecondsLeft(Math.max(0, Math.ceil((deadline - performance.now()) / 1000))), 100);
    timer.current = setTimeout(() => {
      clearInterval(countdown.current); setSecondsLeft(0); setPhase("finishing"); finish();
    }, duration);
  }, [clearClock]);

  const pollNative = useCallback((job: VoiceJob, version: number) => {
    let lastSilence = -1;
    let wasHearing = false;
    const current = () => mounted.current && generation.current === version;
    const poll = async () => {
      if (!current()) return;
      try {
        const state = await request("status", { id: job.id });
        if (!current()) return;
        if (state.state === "starting" || state.state === "listening") {
          if (state.state === "listening") {
            if (state.hearing) {
              if (!wasHearing) { clearClock(); setPhase("recording"); setHearingSpeech(true); setSecondsLeft(3); }
            } else if (state.silence !== lastSilence || wasHearing) {
              lastSilence = state.silence;
              silenceClock(() => {}, Math.max(0, state.remaining * 1000));
            }
            wasHearing = state.hearing;
          }
          // Poll separately from the recording deadline.
          polling.current = setTimeout(poll, 150);
          return;
        }
        clearClock(); nativeId.current = ""; setPhase("idle"); setHearingSpeech(false);
        if (state.error) setError(state.error);
        else if (state.state === "done" && state.text.trim()) transcriptCallback.current(state.text.trim());
      } catch (failure) {
        if (current()) {
          setError(failure instanceof Error ? failure.message : "Windows speech disconnected. Try again.");
          void stop();
        }
      }
    };
    polling.current = setTimeout(poll, 150);
  }, [request, stop, silenceClock, clearClock]);

  const startListening = useCallback(async () => {
    if (readReplies) unlockAudio();
    const version = ++generation.current;
    setError(""); setPhase("starting"); setHearingSpeech(false); setSpeakingId(null); setInterim(""); setSecondsLeft(3);
    await release();
    const current = () => mounted.current && generation.current === version;
    if (!current()) return;
    try {
      if (native) {
        const pending = request("listen", { language: navigator.language });
        pendingNative.current = pending;
        const job = await pending;
        if (!current()) return;
        pendingNative.current = null; nativeId.current = job.id;
        pollNative(job, version);
        return;
      }
      const Recognition = recognitionConstructor();
      if (!Recognition || !window.isSecureContext) throw new Error("Use Chrome or Edge over HTTPS for voice input, or use Orvyn Desktop.");
      const engine = new Recognition();
      recognition.current = engine;
      engine.lang = navigator.language || "en-US";
      engine.continuous = true; engine.interimResults = true;
      let finalText = "";
      let committed = "";
      let failed = false;
      let ending = false;
      let started = false;
      let silenceRunning = false;
      const finish = () => {
        if (!current() || ending) return;
        ending = true; silenceRunning = false; setHearingSpeech(false);
        clearTimeout(restart.current);
        engine.stop();
        timer.current = setTimeout(() => {
          if (current()) { setError("Voice input could not finish. Try again."); void stop(); }
        }, 5000);
      };
      const silence = () => {
        if (!current() || ending) return;
        silenceRunning = true;
        silenceClock(finish);
      };
      const speech = () => {
        if (!current() || ending) return;
        silenceRunning = false; clearClock();
        setPhase("recording"); setHearingSpeech(true); setSecondsLeft(3);
      };
      engine.onstart = () => {
        if (!current()) return;
        if (!started) { started = true; silence(); }
      };
      engine.onspeechstart = speech;
      engine.onspeechend = silence;
      engine.onresult = event => {
        if (!current()) return;
        const results = Array.from(event.results);
        finalText = results.filter(result => result.isFinal).map(result => result[0].transcript).join(" ");
        setInterim([committed, results.map(result => result[0].transcript).join(" ")].filter(Boolean).join(" "));
        if (!ending) {
          if (results.some(result => !result.isFinal)) speech(); else silence();
        }
      };
      engine.onerror = event => {
        if (!current()) return;
        failed = true; clearClock();
        if (event.error !== "aborted") setError(recognitionError(event.error));
        setPhase("idle"); setHearingSpeech(false); setInterim("");
      };
      engine.onend = () => {
        if (!current()) return;
        if (failed) { clearClock(); recognition.current = null; return; }
        if (!ending) {
          committed = [committed, finalText].filter(Boolean).join(" "); finalText = "";
          if (!silenceRunning) silence();
          // Some engines end an utterance before the silence window expires.
          // Keep the same recording and deadline while restarting recognition.
          restart.current = setTimeout(() => {
            if (!current() || ending) return;
            try { engine.start(); } catch { setError("Voice input stopped unexpectedly. Try again."); void stop(); }
          }, 100);
          return;
        }
        clearClock(); recognition.current = null;
        setPhase("idle"); setHearingSpeech(false); setInterim("");
        const text = [committed, finalText].filter(Boolean).join(" ").trim();
        if (text) transcriptCallback.current(text);
        else setError(recognitionError("no-speech"));
      };
      engine.start();
    } catch (failure) {
      if (current()) {
        setError(failure instanceof Error ? failure.message : "The microphone could not start. Try again.");
        void stop();
      }
    }
  }, [native, release, request, pollNative, stop, silenceClock, clearClock, readReplies, unlockAudio]);

  const speak = useCallback(async (id: string, text: string) => {
    const context = unlockAudio();
    const version = ++generation.current;
    setError(""); setPhase("idle"); setHearingSpeech(false); setInterim(""); setSpeakingId(id);
    await release();
    const current = () => mounted.current && generation.current === version;
    if (!current()) return;
    const controller = new AbortController();
    audioRequest.current = controller;
    try {
      if (!context) throw new Error("Audio playback is unavailable in this browser.");
      for (const segment of speechChunks(speechText(text))) {
        if (!current()) return;
        const response = await fetch("/api/speech", {
          method: "POST", headers: { "Content-Type": "application/json", "X-Orvyn-Token": config?.token ?? "" },
          body: JSON.stringify({ text: segment }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Sarvam voice is unavailable. Try again.");
        if (!current()) return;
        if (result.contentType !== "audio/mpeg" || typeof result.audio !== "string") throw new Error("Sarvam returned incomplete audio. Try again.");
        const bytes = Uint8Array.from(atob(result.audio), character => character.charCodeAt(0));
        const buffer = await context.decodeAudioData(bytes.buffer);
        if (!current()) return;
        if (context.state === "suspended") throw new Error("Audio is paused by your browser. Select Read aloud to play this reply.");
        const source = context.createBufferSource();
        source.buffer = buffer; source.connect(context.destination);
        audioSource.current = source;
        await new Promise<void>(resolve => { source.onended = () => resolve(); source.start(); });
        source.disconnect();
        if (audioSource.current === source) audioSource.current = null;
      }
      if (current()) { setSpeakingId(null); audioRequest.current = null; }
    } catch (failure) {
      if (current()) {
        setError(failure instanceof Error ? failure.message : "Sarvam audio could not play. Try again.");
        void stop();
      }
    }
  }, [release, config?.token, stop, unlockAudio]);

  useEffect(() => {
    const fresh = messages.filter(message => !seen.current.has(message.id) && message.author === "Orvyn");
    seen.current = new Set(messages.map(message => message.id));
    const latest = fresh.at(-1);
    if (latest && readReplies && outputSupported && !document.hidden) void speak(latest.id, latest.text);
  }, [messages, readReplies, outputSupported, speak]);

  useEffect(() => {
    mounted.current = true;
    const hide = () => { if (document.hidden) void stop(); };
    const unload = () => { void stop(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", unload);
    return () => {
      mounted.current = false; void stop();
      const context = audioContext.current; audioContext.current = null;
      if (context) void context.close();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", unload);
    };
  }, [stop]);

  function toggleReadReplies() {
    const enabled = !readReplies;
    if (enabled) unlockAudio();
    setReadReplies(enabled);
    try { localStorage.setItem("orvyn-read-replies", String(enabled)); } catch { /* Session preference still works. */ }
    if (!enabled && speakingId) void stop();
  }

  return { listening: phase !== "idle", phase, secondsLeft, hearingSpeech, interim, speakingId, error, inputSupported, outputSupported, readReplies,
    startListening, stop, speak, toggleReadReplies, clearError: () => setError("") };
}
