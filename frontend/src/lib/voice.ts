export interface RecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

export interface BrowserRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export function recognitionConstructor() {
  const browser = window as Window & {
    SpeechRecognition?: new () => BrowserRecognition;
    webkitSpeechRecognition?: new () => BrowserRecognition;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export function recognitionError(code: string) {
  switch (code) {
    case "not-allowed": case "service-not-allowed":
      return "Microphone access was denied. Allow it in your browser’s site settings and try again.";
    case "audio-capture":
      return "No microphone is available. Connect one or check your input device.";
    case "network":
      return "Voice recognition could not connect. Check your internet connection and try again.";
    case "no-speech":
      return "No speech was recognized. Try speaking a little closer to your microphone.";
    case "language-not-supported":
      return "Your speech language is unavailable. Check your browser’s language settings.";
    default:
      return "Voice input could not finish. Try again or type your message.";
  }
}

export function speechText(text: string) {
  const plain = text.replace(/```[\s\S]*?```/g, " Code example is available on screen. ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^[\s]*#{1,6}\s+/gm, "")
    .replace(/[*_`~]/g, "").replace(/\s+/g, " ").trim();
  return plain.length > 12000 ? plain.slice(0, 11900) + ". The rest of this reply is available on screen." : plain;
}

export function speechChunks(text: string) {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest) {
    // Start playback quickly and keep every segment within Sarvam's 2,500-character limit.
    const limit = chunks.length ? 2000 : 450;
    let end = Math.min(rest.length, limit);
    if (end < rest.length) {
      const sentence = Math.max(rest.lastIndexOf(". ", end), rest.lastIndexOf("? ", end), rest.lastIndexOf("! ", end));
      const space = rest.lastIndexOf(" ", end);
      end = sentence >= limit / 2 ? sentence + 1 : space > 0 ? space : end;
    }
    chunks.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  return chunks;
}
