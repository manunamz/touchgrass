import * as THREE from 'three';

import { Mode, Player } from './player';
import { Bloom } from './world/bloom';
import { Fireflies } from './world/fireflies';
import { makeGrass } from './world/grass';
import { makeGround } from './world/ground';
import { applyPalette, makeShared, PALETTES } from './world/light';
import { Pollen } from './world/pollen';
import { makeSky } from './world/sky';
import { Stars } from './world/stars';
import { heightAt } from './world/terrain';
import { Trail } from './world/trail';

const BLADES_PER_M2 = 90;
const FADE_KEY = 'touch-grass:fade';
const LIGHT_KEY = 'touch-grass:light';
const GAME_KEY = 'touch-grass:game';
const VALLEY_KEY = 'touch-grass:valley';
// paths regrow this many times slower than pressed grass stands back up
const WEAR_SLOWER = 15;
// the title view: a still camera framing the big hill, where you also start out
const TITLE = { x: 0, z: 0, lift: 3, yaw: 0, pitch: 0.03, fov: 45 };
// colorify: how much of the valley counts as all of it, and how often to measure and save it
const WHOLE = 0.985;
const MEASURE_SECONDS = 2;
const SAVE_SECONDS = 15;
const COSY_INTRO = 'A rolling meadow. Every step and every touch leaves a trace in the grass, like an angel in snow, '
                 + 'and the grass slowly stands back up behind you. Walk the same way enough times and you\'ll wear a real path.';
const COLORIFY_INTRO = 'The valley has gone gray under a heavy sky. Touch it back to life: every step, every touch, '
                     + 'every roll and grass angel brings the color back, and it spreads. Bring back the whole valley '
                     + 'and the clouds will part.';
const MODE_NAMES: { [mode in Mode]: string } = {
  walk: 'on foot',
  fly: 'flying',
  lying: 'lying in the grass',
};

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = el<HTMLCanvasElement>('view');
const veil = el<HTMLDivElement>('veil');
const hud = el<HTMLDivElement>('hud');
const crosshair = el<HTMLDivElement>('crosshair');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 2000);
const titleCamera = new THREE.PerspectiveCamera(TITLE.fov, 1, 0.05, 2000);
titleCamera.rotation.set(TITLE.pitch, TITLE.yaw, 0, 'YXZ');
titleCamera.position.set(TITLE.x, heightAt(TITLE.x, TITLE.z) + TITLE.lift, TITLE.z);
let titled = true;
const shared = makeShared();
const trail = new Trail(renderer, shared.uWorld.value as number);
const bloom = new Bloom(renderer, shared.uWorld.value as number);

// a phone gets half the blades
const light = window.matchMedia('(pointer: coarse)').matches ? 0.7 : 1;
const sky = makeSky(shared);
scene.add(sky);
scene.add(makeGround(900, shared));
scene.add(makeGrass({
  size: 38, across: Math.round(340 * light), segments: 5, height: 0.42, width: 0.11,
  inner: 0, outer: 18, fade: 5, seed: 7,
}, shared));
scene.add(makeGrass({
  size: 170, across: Math.round(380 * light), segments: 3, height: 0.5, width: 0.26,
  inner: 16, outer: 84, fade: 5, seed: 11,
}, shared));
const pollen = new Pollen();
scene.add(pollen.points);
const stars = new Stars(shared);
scene.add(stars.group);
const fireflies = new Fireflies(shared);
scene.add(fireflies.points);
// stepping in leaves the title view for your own
const leaveTitle = (): void => {
  titled = false;
  started = true;
  veil.classList.remove('opening');
};

let blades = 0;
let seconds = 0;
let colorify = false;
let progress = 0;
let unsaved = false;
const player = new Player(camera, (stamp, area, at) => {
  trail.add(stamp);
  blades += area * BLADES_PER_M2;
  // pollen is for daylight; at night it would glow like stars
  if (area > 0 && shared.uNight.value === 0 && Math.random() < 0.5) {
    pollen.puff(at, Math.ceil(Math.min(area * 6, 4)), stamp.radius * 2);
  }
  // color comes back a little wider than you pressed, and only from the ground: touch, not paint
  if (colorify && player.mode !== 'fly') {
    bloom.add({ ...stamp, radius: stamp.radius * 2.2 + 0.6, strength: 1 });
    unsaved = true;
  }
});
// a finished angel blooms a wide circle, the reward for lying still
player.onAngel = (at) => {
  if (!colorify) return;
  bloom.add({ ax: at.x, az: at.y, bx: at.x, bz: at.y, radius: 6, strength: 1, dx: 0, dz: 0, wear: 0 });
  unsaved = true;
};

// the card's choices: how long traces last, as a half-life in seconds, and the time of day
const remember = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    console.warn(`could not save ${key}`, err);
  }
};
const recall = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch (err) {
    console.warn(`could not read ${key}`, err);
    return null;
  }
};
const forget = (key: string): void => {
  try {
    localStorage.removeItem(key);
  } catch (err) {
    console.warn(`could not clear ${key}`, err);
  }
};

// the colorify valley is saved as its life map, one byte a texel, in base64
const toBase64 = (bytes: Uint8Array): string => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const saveValley = (): void => {
  if (!unsaved) return;
  remember(VALLEY_KEY, JSON.stringify({ v: 1, life: toBase64(bloom.read(renderer)) }));
  unsaved = false;
};
const loadValley = (): void => {
  const saved = recall(VALLEY_KEY);
  if (!saved) return;
  try {
    const valley = JSON.parse(saved) as { v: number; life: string };
    if (valley.v !== 1) throw new Error(`unknown valley version ${valley.v}`);
    const life = fromBase64(valley.life);
    bloom.load(renderer, life);
    progress = Bloom.progress(life);
  } catch (err) {
    console.warn('could not load the saved valley; starting gray', err);
  }
};
loadValley();

const valleyWords = (p: number): string =>
  p >= WHOLE ? 'The valley is green again, all of it, and the clouds have parted.'
  : p >= 0.9 ? 'Only a few gray corners left.'
  : p >= 0.6 ? 'Most of the valley is green, and the sun is coming through.'
  : p >= 0.3 ? 'The green is spreading, and the clouds are starting to break.'
  : p >= 0.03 ? 'A few patches of green so far.'
  : p > 0 ? 'The first patch of green is back.'
  : 'The valley is all gray, waiting for you.';
const overcastFor = (p: number): number => (!colorify || p >= WHOLE ? 0 : 1 - p);

const choices = (attr: string, initial: string, pick: (value: string) => void): void => {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(`[data-${attr}]`));
  const choose = (value: string): void => {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === value)));
    pick(value);
  };
  buttons.forEach((b) => b.addEventListener('click', () => {
    choose(b.dataset[attr] as string);
    remember(`touch-grass:${attr}`, b.dataset[attr] as string);
  }));
  choose(initial);
};

let fade = 45;
const savedFade = recall(FADE_KEY);
choices('fade', savedFade && Number(savedFade) > 0 ? savedFade : '45', (v) => {
  fade = Number(v);
});
const savedLight = recall(LIGHT_KEY);
choices('light', savedLight && PALETTES[savedLight] ? savedLight : 'clear day', (v) => applyPalette(PALETTES[v], shared));

// the card's words follow the game and whether you have stepped in yet
let started = false;
const showCard = (): void => {
  const paused = colorify ? 'Paused. The color you brought back stays.'
                          : 'Paused. The grass keeps standing back up while you are away.';
  el<HTMLParagraphElement>('lede').textContent = started ? paused : colorify ? COLORIFY_INTRO : COSY_INTRO;
  const words = el<HTMLParagraphElement>('progress');
  words.hidden = !colorify;
  words.textContent = valleyWords(progress);
  el<HTMLButtonElement>('restart').hidden = !colorify || progress === 0;
};
const savedGame = recall(GAME_KEY);
choices('game', savedGame === 'colorify' ? 'colorify' : 'cosy', (v) => {
  colorify = v === 'colorify';
  shared.uColorify.value = colorify ? 1 : 0;
  showCard();
});
shared.uOvercast.value = overcastFor(progress);
el<HTMLButtonElement>('restart').addEventListener('click', () => {
  if (!window.confirm('Turn the whole valley gray again and start over?')) return;
  bloom.clear(renderer);
  forget(VALLEY_KEY);
  progress = 0;
  unsaved = false;
  showCard();
});

// pointer lock holds the mouse for looking; losing it (Esc) pauses into the card. A browser that
// will not lock still plays, looking while a button is held, and Esc pauses by hand.
let playing = false;
let locked = false;
const setPlaying = (on: boolean): void => {
  playing = on;
  veil.hidden = on;
  hud.hidden = !on;
  crosshair.hidden = !on;
  if (on) return;
  player.releaseAll();
  saveValley();
  el<HTMLButtonElement>('go').textContent = 'Back to the meadow';
  showCard();
};
const playUnlocked = (err: unknown): void => {
  console.warn('no pointer lock, looking by dragging instead', err);
  setPlaying(true);
};
el<HTMLButtonElement>('go').addEventListener('click', () => {
  leaveTitle();
  try {
    // newer browsers return a promise and reject it; older ones fire pointerlockerror
    const asked = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
    if (asked instanceof Promise) asked.catch(playUnlocked);
  } catch (err) {
    playUnlocked(err);
  }
});
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  setPlaying(locked);
});
document.addEventListener('pointerlockerror', playUnlocked);
let held = false;
document.addEventListener('mousemove', (e) => {
  if (playing && (locked || held)) player.look(e.movementX, e.movementY);
});
canvas.addEventListener('mousedown', (e) => {
  held = true;
  if (playing && e.button === 0) player.brushing = true;
});
document.addEventListener('mouseup', (e) => {
  held = false;
  if (e.button === 0) player.brushing = false;
});
document.addEventListener('keydown', (e) => {
  if (playing && !locked && e.code === 'Escape') setPlaying(false);
  else if (playing && player.press(e.code, e.repeat)) e.preventDefault();
});
document.addEventListener('keyup', (e) => player.release(e.code));
window.addEventListener('blur', () => player.releaseAll());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveValley();
});
window.addEventListener('pagehide', saveValley);

const resize = (): void => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  [camera, titleCamera].forEach((c) => {
    c.aspect = w / h;
    c.updateProjectionMatrix();
  });
  pollen.resize(h * renderer.getPixelRatio());
  fireflies.resize(h * renderer.getPixelRatio());
  stars.resize(renderer.getPixelRatio());
};
window.addEventListener('resize', resize);
resize();

const bladesOut = el<HTMLSpanElement>('blades');
const timeOut = el<HTMLSpanElement>('time');
const modeOut = el<HTMLSpanElement>('mode');
const showHud = (): void => {
  bladesOut.textContent = Math.round(blades).toLocaleString();
  const m = Math.floor(seconds / 60);
  timeOut.textContent = `${m}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  const gait = player.rolling ? 'rolling' : player.sprinting ? 'sprinting' : '';
  modeOut.textContent = gait ? `${MODE_NAMES[player.mode]}, ${gait}` : MODE_NAMES[player.mode];
  crosshair.classList.toggle('touching', player.brushing);
};

const clock = new THREE.Clock();
let sinceMeasure = 0;
let sinceSave = 0;
const frame = (): void => {
  const dt = Math.min(clock.getDelta(), 0.05);
  shared.uTime.value += dt;
  if (playing) {
    seconds += dt;
    player.update(dt);
  }
  trail.update(renderer, dt, fade, fade * WEAR_SLOWER);
  shared.uTrail.value = trail.texture;
  bloom.update(renderer, dt);
  shared.uBloom.value = bloom.texture;
  if (colorify && (sinceMeasure += dt) > MEASURE_SECONDS) {
    sinceMeasure = 0;
    progress = Bloom.progress(bloom.read(renderer));
  }
  if ((sinceSave += dt) > SAVE_SECONDS) {
    sinceSave = 0;
    saveValley();
  }
  // the overcast lifts slowly toward how much of the valley is green
  shared.uOvercast.value += (overcastFor(progress) - (shared.uOvercast.value as number)) * (1 - Math.exp(-dt * 0.5));
  const view = titled ? titleCamera : camera;
  (shared.uCam.value as THREE.Vector3).copy(view.position);
  sky.position.copy(view.position);
  pollen.update(dt, shared.uTime.value as number, shared.uWind.value as THREE.Vector2);
  const night = shared.uNight.value === 1;
  stars.update(dt, view.position, !titled && player.mode === 'lying' && !player.rolling);
  fireflies.update(dt, shared.uTime.value as number, view.position, night);
  renderer.render(scene, view);
  showHud();
  requestAnimationFrame(frame);
};
player.update(0);
frame();
