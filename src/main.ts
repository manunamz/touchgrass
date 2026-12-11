import * as THREE from 'three';

import { Dial } from './dial';
import { Nag, Nudges } from './nudge';
import { Mode, Player } from './player';
import { Thumbs } from './thumbs';
import { Bloom } from './world/bloom';
import { Fireflies } from './world/fireflies';
import { makeGrass } from './world/grass';
import { makeGround } from './world/ground';
import { applyPalette, makeShared, PALETTES } from './world/light';
import { Pollen } from './world/pollen';
import { makeSky } from './world/sky';
import { Snowballs } from './world/snowballs';
import { Snowfall } from './world/snowfall';
import { Stars } from './world/stars';
import { heightAt } from './world/terrain';
import { Trail } from './world/trail';

const BLADES_PER_M2 = 90;
const FADE_KEY = 'touch-grass:fade';
const LIGHT_KEY = 'touch-grass:light';
const GAME_KEY = 'touch-grass:game';
const GROUND_KEY = 'touch-grass:ground';
const NAG_KEY = 'touch-grass:nag';
const TIMER_KEY = 'touch-grass:timer';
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
const SNOW_INTRO = 'A snowy meadow. Every step leaves a footprint and lying down leaves the shape of you, '
                 + 'and the falling snow slowly fills them back in. Make a snow angel, pack a snowball and push it, '
                 + 'or send it down a hill and watch it grow.';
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
// a phone gets a coarser trail map, and half the blades below
const coarse = window.matchMedia('(pointer: coarse)').matches;
const trail = new Trail(renderer, shared.uWorld.value as number, coarse ? 1024 : 2048);
const bloom = new Bloom(renderer, shared.uWorld.value as number);

const light = coarse ? 0.7 : 1;
const sky = makeSky(shared);
scene.add(sky);
scene.add(makeGround(900, shared));
const grass = [
  makeGrass({
    size: 38, across: Math.round(340 * light), segments: 5, height: 0.42, width: 0.11,
    inner: 0, outer: 18, fade: 5, seed: 7,
  }, shared),
  makeGrass({
    size: 170, across: Math.round(380 * light), segments: 3, height: 0.5, width: 0.26,
    inner: 16, outer: 84, fade: 5, seed: 11,
  }, shared),
];
grass.forEach((layer) => scene.add(layer));
const snowfall = new Snowfall(shared, Math.round(6000 * light));
scene.add(snowfall.points);
const snowballs = new Snowballs(shared, (stamp) => trail.add(stamp));
scene.add(snowballs.group);
const powder = new Pollen(0xf4f8ff, false);
scene.add(powder.points);
snowballs.onSnowman = (at, radius) => powder.puff(at, 24, radius * 2.5);
snowballs.onBurst = (at, radius) => powder.puff(at, Math.round(8 + radius * 30), radius * 4 + 0.2);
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
let snow = false;
let progress = 0;
let unsaved = false;
const player = new Player(camera, (stamp, area, at) => {
  trail.add(stamp);
  blades += area * BLADES_PER_M2;
  // pollen is for daylight; at night it would glow like stars
  if (area > 0 && shared.uNight.value === 0 && !snow && Math.random() < 0.5) {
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

const look = new THREE.Vector3();
player.onUse = () => snowballs.use(camera.position, camera.getWorldDirection(look));
player.keepOut = (at, foot, height) => {
  if (snow) snowballs.keepOut(at, foot, height);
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

// the nudges to go and touch real grass: a timer set on a dial, and nag lines in the meadow
const nudges = new Nudges({
  line: el<HTMLDivElement>('nag'),
  seconds: () => seconds,
  blades: () => blades,
  playing: () => stage !== 'menu',
});
const savedNag = recall(NAG_KEY);
choices('nag', savedNag === 'off' || savedNag === 'relentlessly' ? savedNag : 'gently', (v) => nudges.push(v as Nag));
const timerOut = el<HTMLSpanElement>('timer-left');
let timerMinutes = 0;
const showTimer = (minutes: number): void => {
  timerMinutes = minutes;
  const left = nudges.left;
  el<HTMLSpanElement>('timer-every').textContent = !minutes ? 'no reminders'
    : left === null ? `every ${minutes} min` : `every ${minutes} min · next in ${left}`;
};
const savedTimer = Number(recall(TIMER_KEY)) || 0;
new Dial(el<HTMLDivElement>('dial'), {
  max: 120,
  initial: savedTimer,
  onChange: (minutes, done) => {
    showTimer(minutes);
    if (!done) return;
    nudges.wake();
    if (minutes) nudges.askToNotify();
    nudges.every(minutes);
    remember(TIMER_KEY, String(minutes));
  },
});
showTimer(savedTimer);
nudges.every(savedTimer);
// any click on the page lets the chime play later; a phone counts only the lifting of a thumb
document.addEventListener('pointerdown', () => nudges.wake());
document.addEventListener('touchend', () => nudges.wake());

// the card's words follow the game and whether you have stepped in yet
let started = false;
const showCard = (): void => {
  const paused = colorify ? 'The menu. The meadow carries on behind it, and the color you brought back stays.'
                          : 'The menu. The meadow carries on behind it, and so does your reminder.';
  el<HTMLParagraphElement>('lede').textContent = started ? paused : colorify ? COLORIFY_INTRO : snow ? SNOW_INTRO : COSY_INTRO;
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
const savedGround = recall(GROUND_KEY);
choices('ground', savedGround === 'snow' ? 'snow' : 'grass', (v) => {
  snow = v === 'snow';
  shared.uSnow.value = snow ? 1 : 0;
  grass.forEach((layer) => { layer.visible = !snow; });
  snowballs.group.visible = snow;
  player.snow = snow;
  document.body.classList.toggle('snowy', snow);
  document.querySelectorAll<HTMLElement>('[data-snowy]').forEach((e) => { e.hidden = !snow; });
  el<HTMLElement>('touched').textContent = snow ? 'flakes pressed' : 'blades touched';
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

// Three stages. In the meadow the mouse is held for looking. Esc lets go of it (and so does
// switching windows): you are away, free to do other things while the meadow and the reminder
// keep going, and a click steps you back in. Tab opens the menu, the card, from either. A browser
// that will not hold the mouse still plays, looking while a button is held.
type Stage = 'menu' | 'meadow' | 'away';
let stage: Stage = 'menu';
let locked = false;
let lockWorks = false;
const awayNote = el<HTMLDivElement>('away');
const setStage = (next: Stage): void => {
  stage = next;
  veil.hidden = stage !== 'menu';
  hud.hidden = stage === 'menu';
  crosshair.hidden = stage !== 'meadow';
  awayNote.hidden = stage !== 'away';
  if (stage === 'meadow') return;
  player.releaseAll();
  thumbs.releaseAll();
  winding = null;
  saveValley();
  if (stage !== 'menu') return;
  if (locked) document.exitPointerLock();
  el<HTMLButtonElement>('go').textContent = 'Back to the meadow';
  showCard();
  el<HTMLButtonElement>('go').focus();
};
const enterMeadow = (): void => {
  // thumbs look by dragging, so there is no mouse to hold
  if (touchy) {
    setStage('meadow');
    return;
  }
  const failed = (err: unknown): void => {
    // once holding the mouse has worked, a refusal is the browser's short wait after Esc:
    // stay away and let the next click try again
    if (lockWorks) {
      console.warn('the browser would not hold the mouse yet; click again in a moment', err);
      return;
    }
    console.warn('no pointer lock, looking by dragging instead', err);
    setStage('meadow');
  };
  try {
    // newer browsers return a promise and reject it; older ones fire pointerlockerror
    const asked = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
    if (asked instanceof Promise) asked.catch(failed);
  } catch (err) {
    failed(err);
  }
};
el<HTMLButtonElement>('go').addEventListener('click', () => {
  leaveTitle();
  enterMeadow();
});
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  if (locked) {
    lockWorks = true;
    setStage('meadow');
  } else if (stage === 'meadow') {
    setStage('away');
  }
});
// thumbs: from the start on a phone or tablet, or from the first touch on a screen that has both
let touchy = false;
const useThumbs = (): void => {
  touchy = true;
  document.body.classList.add('touch');
};
if (coarse) useThumbs();
document.addEventListener('touchstart', useThumbs, { once: true, capture: true });
const thumbs = new Thumbs(player, {
  surface: canvas,
  walk: el<HTMLDivElement>('walk'),
  look: el<HTMLDivElement>('look'),
  buttons: Array.from(document.querySelectorAll<HTMLButtonElement>('.thumb')),
  acts: {
    // held, a throw winds up as a right-click does; let go, it flies
    throw: (down) => {
      if (down) winding = { button: 2, since: performance.now() };
      else if (winding) {
        snowballs.throw(camera.position, camera.getWorldDirection(look), windUp());
        winding = null;
      }
    },
  },
  // lying in snow, a tap on the snow is the button for an angel, as a click is
  tap: () => {
    if (!player.canAngel) return false;
    player.make();
    return true;
  },
  active: () => stage === 'meadow',
});
el<HTMLButtonElement>('menu').addEventListener('click', () => setStage('menu'));
let held = false;
// a throw being wound up: which button, and since when
let winding: { button: number; since: number } | null = null;
const WIND_MS = 700;
const windUp = (): number => (winding ? Math.min((performance.now() - winding.since) / WIND_MS, 1) : 0);
document.addEventListener('mousemove', (e) => {
  if (stage === 'meadow' && (locked || held)) player.look(e.movementX, e.movementY);
});
canvas.addEventListener('mousedown', (e) => {
  if (stage === 'away') {
    enterMeadow();
    return;
  }
  held = true;
  if (stage !== 'meadow') return;
  // in snow, right-click winds up a throw, and so does a click while you carry a ball
  if (snow && player.mode !== 'lying' && (e.button === 2 || (e.button === 0 && snowballs.holding))) {
    winding = { button: e.button, since: performance.now() };
    return;
  }
  if (e.button !== 0) return;
  // lying in snow, a click is the button for an angel; on foot, a click on a small ball picks it up
  if (player.canAngel) player.make();
  else if (snow && player.mode !== 'lying' && snowballs.take(camera.position, camera.getWorldDirection(look))) return;
  else player.brushing = true;
});
document.addEventListener('mouseup', (e) => {
  held = false;
  if (e.button === 0) player.brushing = false;
  if (winding && e.button === winding.button) {
    snowballs.throw(camera.position, camera.getWorldDirection(look), windUp());
    winding = null;
  }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => {
  if (e.code === 'Tab' && stage !== 'menu') {
    e.preventDefault();
    setStage('menu');
  } else if (e.code === 'Escape' && stage === 'menu' && started) {
    setStage('away');
  } else if (e.code === 'Escape' && stage === 'meadow' && !locked) {
    setStage('away');
  } else if (stage === 'meadow' && player.press(e.code, e.repeat)) {
    e.preventDefault();
  }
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
  snowfall.resize(h * renderer.getPixelRatio());
  powder.resize(h * renderer.getPixelRatio());
  stars.resize(renderer.getPixelRatio());
};
window.addEventListener('resize', resize);
resize();

const bladesOut = el<HTMLSpanElement>('blades');
const timeOut = el<HTMLSpanElement>('time');
const modeOut = el<HTMLSpanElement>('mode');
const lieOut = el<HTMLButtonElement>('lie');
const jumpOut = el<HTMLButtonElement>('jump');
const useOut = el<HTMLButtonElement>('use');
const throwOut = el<HTMLButtonElement>('throw');
const promptOut = el<HTMLDivElement>('prompt');
// the hint under the crosshair, for what F (or a click) does right here
// on a touch screen the same hints name the buttons
const TOUCH_PROMPTS = {
  angel: 'tap <b>angel</b> or the snow to make a snow angel',
  'pick up': '<b>pick up</b> to pick it up',
  'set down': '<b>throw</b> it · <b>set down</b> to set it down',
};
const PROMPTS = {
  angel: '<b>F</b> or <b>click</b> to make a snow angel',
  'pick up': '<b>click</b> or <b>F</b> to pick it up',
  'set down': '<b>click</b> to throw it · <b>F</b> to set it down',
};
let prompted = '';
const showPrompt = (): void => {
  const what = !snow || stage !== 'meadow' ? null
    : player.canAngel ? 'angel'
    : player.mode !== 'lying' ? snowballs.hint(camera.position, camera.getWorldDirection(look)) : null;
  promptOut.hidden = !what;
  if (what && what !== prompted) promptOut.innerHTML = (touchy ? TOUCH_PROMPTS : PROMPTS)[what];
  prompted = what ?? '';
};
const showHud = (): void => {
  bladesOut.textContent = Math.round(blades).toLocaleString();
  const m = Math.floor(seconds / 60);
  timeOut.textContent = `${m}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  const gait = player.angeling ? 'making a snow angel' : player.rolling ? 'rolling' : player.sprinting ? 'sprinting'
             : snow && snowballs.holding ? 'carrying a snowball' : '';
  showPrompt();
  const where = snow && player.mode === 'lying' ? 'lying in the snow' : MODE_NAMES[player.mode];
  modeOut.textContent = gait ? `${where}, ${gait}` : where;
  crosshair.classList.toggle('touching', player.brushing);
  if (touchy) {
    lieOut.textContent = player.mode === 'lying' ? 'stand' : 'lie';
    jumpOut.textContent = player.mode === 'fly' ? 'up' : 'jump';
    // the snow button says what F would do here, and throwing is for your feet
    useOut.hidden = !snow;
    useOut.textContent = player.mode === 'lying' ? 'angel'
      : snowballs.hint(camera.position, camera.getWorldDirection(look)) ?? 'snowball';
    throwOut.hidden = !snow || player.mode === 'lying';
    thumbs.arrange();
  }
  // winding up a throw swells the crosshair
  crosshair.style.transform = winding ? `scale(${1 + windUp() * 1.8})` : '';
  const left = nudges.left;
  timerOut.parentElement!.hidden = left === null;
  if (left !== null) timerOut.textContent = left;
  if (stage === 'menu') showTimer(timerMinutes);
};

const clock = new THREE.Clock();
let sinceMeasure = 0;
let sinceSave = 0;
const lastFeet = player.feet;
const frame = (): void => {
  const dt = Math.min(clock.getDelta(), 0.05);
  shared.uTime.value += dt;
  // the meadow runs whenever you are in it or away from it, just not behind the menu
  if (stage !== 'menu') {
    seconds += dt;
    player.update(dt);
  }
  // snowballs roll on behind the menu too, but only you on the ground can push them
  const feet = player.feet;
  const pushing = stage !== 'menu' && !titled && player.mode !== 'fly';
  // you cannot carry a ball lying down
  if (player.mode === 'lying') snowballs.letGo();
  snowballs.update(dt, pushing ? feet : null, feet.clone().sub(lastFeet), fade * WEAR_SLOWER, camera.position, camera.getWorldDirection(look));
  lastFeet.copy(feet);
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
  // snow falls by day, under a soft white sky; the night is clear and still
  const night = shared.uNight.value === 1;
  const overcast = Math.max(overcastFor(progress), snow && !night ? 0.2 : 0);
  snowfall.update(dt, shared.uTime.value as number, snow && !night);
  shared.uOvercast.value += (overcast - (shared.uOvercast.value as number)) * (1 - Math.exp(-dt * 0.5));
  const view = titled ? titleCamera : camera;
  (shared.uCam.value as THREE.Vector3).copy(view.position);
  sky.position.copy(view.position);
  pollen.update(dt, shared.uTime.value as number, shared.uWind.value as THREE.Vector2);
  powder.update(dt, shared.uTime.value as number, shared.uWind.value as THREE.Vector2);
  stars.update(dt, view.position, !titled && player.mode === 'lying' && !player.rolling);
  fireflies.update(dt, shared.uTime.value as number, view.position, night && !snow);
  renderer.render(scene, view);
  nudges.update();
  showHud();
  requestAnimationFrame(frame);
};
player.update(0);
frame();
