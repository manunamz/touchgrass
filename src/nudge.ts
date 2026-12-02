// The real point of all this: getting you to go and touch actual grass. A repeating timer that
// chimes, notifies and starts over, and nag lines that drift up while you are in the meadow,
// more often and more pointedly the longer you stay.

/** How hard to push: not at all, now and then, or more and more. */
export type Nag = 'off' | 'gently' | 'relentlessly';

/** What the nudges need to know about the meadow. */
export type NudgeOptions = {
  /** the line along the bottom of the meadow where nags appear */
  line: HTMLElement;
  /** seconds spent in the meadow this visit */
  seconds: () => number;
  /** blades touched this visit */
  blades: () => number;
  /** true while you are in the meadow, not on the card */
  playing: () => boolean;
};

// nag lines by how pushy they are; {blades} and {minutes} are filled in from this visit
const LINES: string[][] = [
  [
    'there\'s a real one of these outside, you know',
    'this grass is made of triangles. the real stuff smells better',
    'psst. the sun is still out there',
    'real grass has bugs in it. good bugs',
    'imagine this, but with actual wind on your face',
  ],
  [
    'no, really, go outside and get some sunshine',
    'seriously, breathe some air without dust particles in it',
    'your houseplant is judging you',
    'the sky outside has a better frame rate',
    'a real meadow doesn\'t need a graphics card',
    'go find a tree. hugging optional',
  ],
  [
    'ok. shoes. door. go',
    'you\'ve touched {blades} pretend blades. touch one real one',
    'you have been looking at pixel grass for {minutes} minutes',
    'this is an intervention. go outside',
    'the grass outside misses you. it told us',
    'close the laptop. this meadow will wait. it isn\'t even real',
  ],
];

const SHOW_SECONDS = 7;
const TIME_UP = 'time to go touch grass! 🌱';

/** A soft three-note chime, made in the browser so there is no sound file to load. */
const chime = (audio: AudioContext): void => {
  const start = audio.currentTime + 0.02;
  // C6, E6, G6, each a bell: a sine plus a quiet inharmonic overtone, struck and left to ring
  [1046.5, 1318.5, 1568].forEach((pitch, i) => {
    const at = start + i * 0.22;
    [[pitch, 0.22], [pitch * 2.76, 0.05]].forEach(([frequency, loudness]) => {
      const tone = audio.createOscillator();
      tone.frequency.value = frequency;
      const level = audio.createGain();
      level.gain.setValueAtTime(0, at);
      level.gain.linearRampToValueAtTime(loudness, at + 0.008);
      level.gain.exponentialRampToValueAtTime(0.0001, at + 2.2);
      tone.connect(level).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 2.3);
    });
  });
};

const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
};

/** The timer and the nag lines. */
export class Nudges {
  private nag: Nag = 'gently';
  private minutes = 0;
  private due = 0;
  private audio: AudioContext | null = null;
  private opts: NudgeOptions;
  private nextNag = 0;
  private hideAt = 0;
  private recent: string[] = [];
  private title = document.title;

  constructor(opts: NudgeOptions) {
    this.opts = opts;
    // the timer counts by the wall clock, so it keeps going on the card and in a background tab
    window.setInterval(() => this.tick(), 1000);
  }

  /** Sets how hard to push, starting the count to the next nag over. */
  push(nag: Nag): void {
    this.nag = nag;
    this.nextNag = 0;
  }

  /** Lets the chime play: browsers allow sound only after a click or key press. */
  wake(): void {
    if (!this.audio) {
      const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audio = new Audio();
    }
    if (this.audio.state === 'suspended') {
      this.audio.resume().catch((err: unknown) => console.warn('could not start sound', err));
    }
  }

  /** Sets the timer to go off every `minutes`, starting now; 0 turns it off. */
  every(minutes: number): void {
    this.minutes = minutes;
    this.due = minutes ? Date.now() + minutes * 60000 : 0;
    this.tick();
  }

  /** Asks once for leave to show a notification when the time is up. */
  askToNotify(): void {
    if (!('Notification' in window) || Notification.permission !== 'default') return;
    Notification.requestPermission().catch((err: unknown) => console.warn('could not ask to notify', err));
  }

  /** Time left on the timer, as m:ss, or null when it is off. */
  get left(): string | null {
    return this.due ? clock(this.due - Date.now()) : null;
  }

  private tick(): void {
    document.title = this.due ? `🌱 ${this.left} · ${this.title}` : this.title;
    if (!this.due || Date.now() < this.due) return;
    this.due = Date.now() + this.minutes * 60000;
    this.timeUp();
  }

  private timeUp(): void {
    if (this.audio) chime(this.audio);
    this.say(TIME_UP, 12);
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const nudge = LINES[1][Math.floor(Math.random() * LINES[1].length)];
    try {
      new Notification(TIME_UP, { body: nudge, tag: 'touch-grass', silent: true });
    } catch (err) {
      console.warn('could not notify', err);
    }
  }

  private say(text: string, seconds: number): void {
    const line = this.opts.line;
    line.textContent = text;
    line.classList.add('shown');
    this.hideAt = performance.now() + seconds * 1000;
  }

  /** Shows and hides nag lines; called every frame. */
  update(): void {
    const now = performance.now();
    if (this.hideAt && now > this.hideAt) {
      this.opts.line.classList.remove('shown');
      this.hideAt = 0;
    }
    if (this.nag === 'off' || !this.opts.playing() || this.hideAt) return;
    const seconds = this.opts.seconds();
    const minutes = seconds / 60;
    if (!this.nextNag) this.nextNag = this.nag === 'gently' ? 240 : 30;
    if (seconds < this.nextNag) return;
    // gently: now and then, and never pushy; relentlessly: closer together, pushier as you stay
    const tier = this.nag === 'gently' ? (minutes < 15 ? 0 : 1) : minutes < 3 ? 0 : minutes < 8 ? 1 : 2;
    const gap = this.nag === 'gently' ? 240 + Math.random() * 120 : Math.max(15, 90 - minutes * 10);
    this.nextNag = seconds + gap;
    const fresh = LINES[tier].filter((l) => !this.recent.includes(l));
    const pick = fresh[Math.floor(Math.random() * fresh.length)] ?? LINES[tier][0];
    this.recent = [pick, ...this.recent].slice(0, 4);
    const text = pick.replace('{blades}', Math.round(this.opts.blades()).toLocaleString())
                     .replace('{minutes}', String(Math.max(1, Math.floor(minutes))));
    this.say(text, SHOW_SECONDS);
  }
}
