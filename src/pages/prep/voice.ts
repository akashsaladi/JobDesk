// Practice interview, the spoken side: reading a question aloud, recording an answer, and
// what can be told about an answer without AI. Everything here stays on this device.
import { useEffect, useRef, useState } from "react";
import { os } from "../../os";

/* ===== Reading a question aloud ===== */

// Voices of the system itself. Others send the words to a server.
const voices = () => ("speechSynthesis" in window ? speechSynthesis.getVoices().filter((v) => v.localService) : []);
const ACCENTS = ["en-IN", "en-GB", "en-US"];
/** Whether this window has a voice. The list can come a moment after the page. */
export function useVoice() {
  const [has, setHas] = useState(() => voices().length > 0);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const look = () => setHas(voices().length > 0);
    look();
    speechSynthesis.onvoiceschanged = look;
    return () => { speechSynthesis.onvoiceschanged = null; };
  }, []);
  return has;
}
export function hush() { if ("speechSynthesis" in window) speechSynthesis.cancel(); }
export function sayAloud(text: string) {
  const all = voices();
  if (!all.length) return;
  hush();
  const u = new SpeechSynthesisUtterance(text);
  const lang = (v: SpeechSynthesisVoice) => v.lang.replace("_", "-");
  const voice = ACCENTS.map((a) => all.find((v) => lang(v) === a)).find(Boolean) ?? all.find((v) => lang(v).startsWith("en"));
  if (voice) { u.voice = voice; u.lang = lang(voice); }
  u.rate = 0.97;
  speechSynthesis.speak(u);
}

/* ===== Recording an answer ===== */

/** A recording, in this window's memory only. */
export type Take = { url: string; secs: number };

/** Turning speech into words is left to the system: web views have no speech recognition that works everywhere and stays on the device. */
export const dictation = os === "win" ? "Press the Windows key and H, then speak: your words are typed into the box."
  : os === "mac" ? "Press the microphone key, or Fn twice, then speak: your words are typed into the box."
  : os === "android" ? "Tap the microphone on your keyboard, then speak: your words are typed into the box." : null;
/** A phone gives the microphone to one app at a time, so there it is the recording or the keyboard. */
export const bothAtOnce = os === "win" || os === "mac";

// Why the microphone did not open, until the app is closed or it is tried again.
let blocked = "";
const canRecord = () => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
function why(e: unknown) {
  const name = e instanceof Error ? e.name : "";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found.";
  if (name === "NotReadableError") return "The microphone could not be opened. Another app may be using it.";
  return `Job Desk may not use the microphone.${os === "win" ? " Look in Windows Settings, Privacy, Microphone." : os === "mac" ? " Look in System Settings, Privacy, Microphone." : ""}`;
}
const FORMATS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const LONGEST = 5 * 60;

/** One recording at a time. `done` gets each one; leaving the page ends it. `meter` is drawn wider as the voice gets louder. */
export function useRecorder(done: (t: Take) => void) {
  const [state, setState] = useState<"off" | "asking" | "on">("off");
  const [secs, setSecs] = useState(0);
  const [silent, setSilent] = useState(false);
  const [problem, setProblem] = useState(blocked);
  const meter = useRef<HTMLSpanElement>(null);
  const live = useRef<MediaRecorder | null>(null);
  const gone = useRef(false);
  const give = useRef(done);
  give.current = done;

  const stop = () => { if (live.current && live.current.state !== "inactive") live.current.stop(); };
  useEffect(() => { gone.current = false; return () => { gone.current = true; stop(); }; }, []);

  const start = async () => {
    if (live.current || state !== "off") return;
    hush(); // or the question is on the recording too
    setState("asking"); setSecs(0); setSilent(false); setProblem(blocked = "");
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { setProblem(blocked = why(e)); setState("off"); return; }
    const close = () => stream.getTracks().forEach((t) => t.stop());
    if (gone.current) { close(); return; }
    try {
      const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
      const rec = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32_000 } : undefined);
      const parts: Blob[] = [];
      const from = Date.now();
      let ctx: AudioContext | null = null, listen: AnalyserNode | null = null;
      try { ctx = new AudioContext(); listen = ctx.createAnalyser(); ctx.createMediaStreamSource(stream).connect(listen); } catch { /* no level then */ }
      const wave = new Float32Array(listen?.fftSize ?? 0);
      let heard = false;
      const timer = window.setInterval(() => {
        const s = (Date.now() - from) / 1000;
        setSecs(Math.floor(s));
        if (listen) {
          listen.getFloatTimeDomainData(wave);
          const loud = wave.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
          if (loud > 0.015) heard = true;
          if (meter.current) meter.current.style.transform = `scaleX(${Math.min(1, loud * 2.5).toFixed(2)})`;
          setSilent(!heard && s > 5);
        }
        if (s >= LONGEST) stop();
      }, 200);
      rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      rec.onstop = () => {
        window.clearInterval(timer); close(); ctx?.close().catch(() => {});
        live.current = null;
        if (!gone.current) setState("off");
        if (parts.length) give.current({ url: URL.createObjectURL(new Blob(parts, { type: rec.mimeType })), secs: Math.max(1, Math.round((Date.now() - from) / 1000)) });
      };
      live.current = rec;
      rec.start(1000);
      setState("on");
    } catch (e) { close(); setProblem(blocked = why(e)); setState("off"); }
  };
  return { can: canRecord() && !problem, possible: canRecord(), state, secs, silent, problem, start, stop, meter };
}

/** 95 as "1:35". */
export const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;

/* ===== How an answer was said, without AI ===== */

type Kind = "you" | "story" | "project" | "design" | "why" | "idea";
/** What a question asks for, by its words. */
export function kindOf(q: string): Kind {
  if (/\b(?:a|one|the last) time\b|\b(?:conflict|disagree|mistake|failure)\b/i.test(q)) return "story";
  if (/^design\b|\bdesign (?:a|an|the)\b|\barchitect|how would you (?:build|scale)/i.test(q)) return "design";
  if (/about yourself|introduce yourself|your background|through your (?:cv|resume)/i.test(q)) return "you";
  if (/\bwhy (?:do you want|this (?:role|job|company)|us\b|our\b)/i.test(q)) return "why";
  if (/^(?:what (?:is|are)|explain|how does|your resume lists)\b/i.test(q)) return "idea";
  if (/\b(?:your|you) (?:project|build|built|resume|model|work|choose|use|used|measure|do)\b|\bwhat did(?:n't| not) work\b|started .* again|did you (?:do|use|choose|try)/i.test(q)) return "project";
  return "idea";
}

const FILLERS = /\b(?:u+m+|u+h+|e+r+m*|hmm+|basically|actually|literally|you know|i mean|sort of|(?<!\b(?:what|a|this|that|some|any|every|each|different|same|right|the) )kind of|or something|and stuff)\b|(?:^|[,.] )like,/gi;
const WIND_UP = /^(?:(?:so|well|okay|ok|yeah|basically|actually|right)\b[\s,.]+)*(?:so basically|(?:that'?s|this is) (?:a|an) (?:really |very )?(?:good|great|interesting|nice) question|let me (?:think|start)|before i answer|to be honest|to give (?:you )?some (?:context|background)|i (?:think|guess) (?:that )?(?:it depends|maybe))/i;
const NUMBER = /\d|\b(?:two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|fifty|hundred|thousand|half|double|twice|percent)\b/i;
const RESULT = /\b(?:result|so that|in the end|ended up|which meant|led to|reduc|increas|improv|faster|slower|saved|cut|grew|won|finished|shipped|launched|passed|learned|learnt|now (?:it|they|we|people|users))/i;
const WORDS_A_MINUTE = 135;

const howLong = (s: number) => (s < 55 ? `${Math.max(5, Math.round(s / 5) * 5)} seconds` : s < 90 ? "a minute" : `${Math.round(s / 30) / 2} minutes`);
const wordsIn = (text: string) => text.match(/[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}'’.+#-]*/gu) ?? [];
/** Words so far and the time they take to say, for under the box. */
export function sizeOf(text: string) {
  const n = wordsIn(text).length;
  return n ? `${n} ${n === 1 ? "word" : "words"}, about ${howLong((n / WORDS_A_MINUTE) * 60)} to say` : "";
}
/** One line on how it was said, and one tip. `secs`: how long it took out loud, when it was recorded. */
export function howSaid(text: string, q: string, secs?: number) {
  const n = wordsIn(text).length;
  const count = (re: RegExp) => text.match(re)?.length ?? 0;
  const pace = secs && secs >= 15 && n >= 20 ? Math.round(n / (secs / 60)) : 0;
  const long = secs || (n / WORDS_A_MINUTE) * 60;
  const facts = [secs ? `${n} words, said in ${clock(secs)}` : sizeOf(text)];
  // The rest reads English words.
  const english = (text.match(/[a-z]/gi)?.length ?? 0) > text.length * 0.5;
  if (!english || !n) return { line: `${facts[0]}.`, tip: "" };
  const fillers = count(FILLERS), we = count(/\b(?:[Ww]e|[Oo]ur|us)\b/g), me = count(/\b(?:I|i|[Mm]y|me)\b/g);
  const first = wordsIn(text.split(/[.!?\n]/)[0] ?? "").length;
  // Dictated text can come without a single full stop: then nothing is said about its first sentence.
  const late = WIND_UP.test(text.trim()) || (/[.!?]/.test(text) && first > 40);
  const kind = kindOf(q), proof = kind === "story" || kind === "project";
  const hasNumber = NUMBER.test(text), hasResult = RESULT.test(text);
  if (fillers) facts.push(`${fillers} filler ${fillers === 1 ? "word" : "words"}`);
  if (we + me > 2) facts.push(`"we" ${we}, "I" ${me}`);
  if (proof) facts.push(hasNumber ? "has a number" : "no number");
  const tip = long < 20 && kind !== "you" ? "This is very short. Add one example: what you did, and what came of it."
    : long > 150 ? "Interviewers stop listening after about two minutes. Say the main point first, then one example."
    : we >= 3 && we > me ? "Say what you did yourself. \"We\" hides your part."
    : late ? "Start with the answer itself, then explain."
    : proof && !hasResult ? "Say how it ended: what changed, or what you learned."
    : proof && !hasNumber ? "One number makes it easier to believe: how many, how fast, how long."
    : fillers >= 3 ? "Try a short pause where you would say a filler word."
    : pace > 170 ? `About ${pace} words a minute is fast. Slow down a little, most of all at the start.`
    : pace && pace < 95 ? `About ${pace} words a minute is slow. Practise it once more, so the words come easier.`
    : proof ? "Good shape: a clear start, your own part, and how it ended." : "Good length, and it starts with the point.";
  return { line: `${facts.join(", ")}.`, tip };
}

/** How to build an answer to this question. Never what to say. */
export function hint(q: string): string[] {
  switch (kindOf(q)) {
    case "story": return ["Say in one sentence where you were and what was wrong.", "Then what you did yourself, in two or three steps.", "End with what changed, and one thing you would do differently."];
    case "project": return ["Start with the answer in one sentence.", "Then the reason: what else you could have done, and why you did not.", "Give one fact you can prove, such as a number and how you got it. If something went wrong, say it plainly."];
    case "design": return ["Ask first: who uses it, how many, and what must never go wrong.", "Name the main parts, then follow one request through them.", "Pick the weakest part and say how you would protect it."];
    case "you": return ["Now, before, next: what you do now, one thing you did that fits this job, and why you are here.", "Leave out school marks and family unless they ask.", "Stop after a minute."];
    case "why": return ["One thing about their work that you looked up yourself.", "One thing you did that is close to it.", "What you want to get better at there."];
    default: return ["Say what it is in one sentence a friend would understand.", "Then how it works, with one small example.", "Say when it is the wrong choice. If you don't know a part, say so and reason aloud."];
  }
}
