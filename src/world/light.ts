import * as THREE from 'three';

// Three lights for the meadow. A clear day: a high sun, a deep blue sky with fair-weather clouds
// and grass at its greenest. Golden hour: a low sun behind the hills and warm haze. Night: a
// moon where the sun was, cool dim light, stars and fireflies.

/** The uniforms every lit material in the meadow shares. */
export type Shared = { [name: string]: THREE.IUniform };

/** The colors and sun of one time of day. */
export type Palette = {
  sunDir: [number, number, number];
  sun: string;
  sky: string;
  zenith: string;
  haze: string;
  clouds: number;
  fogNear: number;
  fogFar: number;
  base: string;
  tip: string;
  pressed: string;
  worn: string;
  /** 1 at night, which brings out the stars and fireflies and darkens the overcast */
  night: number;
};

/** The times of day, by the name the card shows. */
export const PALETTES: { [name: string]: Palette } = {
  'clear day': {
    sunDir: [-0.7, 0.55, 0.3], sun: '#fff6e4', sky: '#a9c6ee', zenith: '#1d55c4', haze: '#bcd6f2', clouds: 1,
    fogNear: 90, fogFar: 460, base: '#1d5a0b', tip: '#86c936', pressed: '#cfe79a', worn: '#a58a62', night: 0,
  },
  'golden hour': {
    sunDir: [-0.55, 0.2, -0.8], sun: '#ffd49a', sky: '#9fb3cf', zenith: '#5c85c2', haze: '#e9c99c', clouds: 0.35,
    fogNear: 50, fogFar: 340, base: '#24401a', tip: '#b7c25c', pressed: '#dcd9a4', worn: '#9c7f58', night: 0,
  },
  'night': {
    sunDir: [0.35, 0.5, -0.6], sun: '#7d92c4', sky: '#26324f', zenith: '#03081a', haze: '#141d33', clouds: 0.2,
    fogNear: 35, fogFar: 300, base: '#081a0d', tip: '#3b6648', pressed: '#8fa3bf', worn: '#4d463c', night: 1,
  },
};

/** Makes the shared uniforms; the frame loop keeps time, camera and trail current. */
export const makeShared = (): Shared => ({
  uTime: { value: 0 },
  uCam: { value: new THREE.Vector3() },
  uTrail: { value: null },
  uWorld: { value: 256 },
  uWind: { value: new THREE.Vector2(0.8, 0.6).normalize() },
  uSunDir: { value: new THREE.Vector3() },
  uSunCol: { value: new THREE.Color() },
  uSkyCol: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() },
  uFogCol: { value: new THREE.Color() },
  uClouds: { value: 0 },
  uFogNear: { value: 0 },
  uFogFar: { value: 0 },
  uBase: { value: new THREE.Color() },
  uTip: { value: new THREE.Color() },
  uPressed: { value: new THREE.Color() },
  uWorn: { value: new THREE.Color() },
  uBloom: { value: null },
  uColorify: { value: 0 },
  uOvercast: { value: 0 },
  uNight: { value: 0 },
  uSnow: { value: 0 },
});

/** Sets the shared uniforms to a time of day. */
export const applyPalette = (p: Palette, shared: Shared): void => {
  (shared.uSunDir.value as THREE.Vector3).set(...p.sunDir).normalize();
  const colors: [string, string][] = [
    ['uSunCol', p.sun], ['uSkyCol', p.sky], ['uZenith', p.zenith], ['uFogCol', p.haze],
    ['uBase', p.base], ['uTip', p.tip], ['uPressed', p.pressed], ['uWorn', p.worn],
  ];
  colors.forEach(([name, color]) => (shared[name].value as THREE.Color).set(color));
  shared.uClouds.value = p.clouds;
  shared.uFogNear.value = p.fogNear;
  shared.uFogFar.value = p.fogFar;
  shared.uNight.value = p.night;
};

/** Light and fog, for any fragment shader that declares `vWorld`. */
export const LIGHT_GLSL: string = `
uniform vec3 uCam;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyCol;
uniform vec3 uFogCol;
uniform float uFogNear;
uniform float uFogFar;
uniform float uOvercast;
uniform float uNight;

// an overcast grey, which goes dark at night
vec3 overcastGrey(vec3 grey) {
  return grey * mix(1.0, 0.22, uNight);
}

// half-lambert: light wraps round the far side, which keeps grass soft instead of speckled.
// Under overcast the sun dims and the light goes flat and grey.
vec3 lit(vec3 col, vec3 n) {
  float sun = dot(n, uSunDir) * 0.5 + 0.5;
  vec3 sky = mix(uSkyCol * 0.45, overcastGrey(vec3(0.62, 0.64, 0.67)), uOvercast);
  return col * (sky + uSunCol * sun * sun * 1.1 * (1.0 - 0.8 * uOvercast));
}

// the valley before you touch it: color drained out to a cool grey
vec3 drained(vec3 col, float life) {
  float g = dot(col, vec3(0.3, 0.59, 0.11));
  return mix(mix(vec3(g), overcastGrey(vec3(0.58, 0.6, 0.62)), 0.4), col, life);
}

// broad light and shade from the lie of the land: slopes facing the sun glow a warmer lime,
// slopes facing away sink into deeper green
vec3 slopeShade(vec3 col, vec3 ground) {
  float flat_ = uSunDir.y;
  float toward = dot(ground, uSunDir) - flat_;
  float sunny = 1.0 - uOvercast;
  col *= clamp(1.0 + toward * 3.5 * sunny, 0.55, 1.15);
  return mix(col, col * vec3(1.06, 1.1, 0.78), smoothstep(0.0, 0.1, toward) * 0.5 * sunny);
}

vec3 fogged(vec3 col, vec3 world) {
  // overcast haze sits closer and greyer
  float f = smoothstep(uFogNear * (1.0 - 0.5 * uOvercast), uFogFar * (1.0 - 0.4 * uOvercast), distance(world, uCam));
  return mix(col, mix(uFogCol, overcastGrey(vec3(0.72, 0.74, 0.77)), uOvercast), f);
}
`;

/** The trail map lookup: r is how pressed, gb the way it was pushed, a how worn by feet. */
export const TRAIL_GLSL: string = `
uniform sampler2D uTrail;
uniform float uWorld;

vec4 trailAt(vec2 xz) {
  vec2 uv = xz / uWorld + 0.5;
  float onMap = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  return texture2D(uTrail, uv) * onMap;
}
`;

/** Life lookup for colorify mode, after TRAIL_GLSL: 1 where color is back, 0 where it is gray. */
export const LIFE_GLSL: string = `
uniform sampler2D uBloom;
uniform float uColorify;

float lifeAt(vec2 xz) {
  if (uColorify < 0.5) return 1.0;
  vec2 uv = xz / uWorld + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  return smoothstep(0.25, 0.75, texture2D(uBloom, uv).r);
}
`;
