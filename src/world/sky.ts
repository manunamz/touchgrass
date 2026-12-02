import * as THREE from 'three';

import { Shared } from './light';

const vertexShader = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

// fair-weather clouds: value-noise fbm on a flat layer overhead, drifting with the wind. Under
// overcast the same clouds thicken into a grey ceiling; as it lifts they thin and part.
const fragmentShader = `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uZenith;
uniform vec3 uFogCol;
uniform float uClouds;
uniform float uOvercast;
uniform float uNight;
uniform vec2 uWind;
varying vec3 vDir;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 6; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vDir);
  vec3 col = mix(uFogCol, uZenith, pow(smoothstep(-0.02, 0.7, dir.y), 0.45));
  float toSun = max(dot(dir, uSunDir), 0.0);
  col += uSunCol * (pow(toSun, 8.0) * 0.25 + pow(toSun, 64.0) * 0.5) * mix(1.0, 0.5, uNight);
  // the moon is a smaller disc than the sun's glare, as it looks to the eye
  float disc = mix(0.9985, 0.99975, uNight);
  col = mix(col, mix(vec3(1.0, 0.98, 0.92), vec3(0.92, 0.94, 1.0), uNight), smoothstep(disc, disc + mix(0.0008, 0.00012, uNight), toSun));

  vec3 grey = mix(vec3(0.78, 0.8, 0.82), vec3(0.6, 0.63, 0.67), smoothstep(0.0, 0.8, dir.y)) * mix(1.0, 0.18, uNight);
  col = mix(col, grey, uOvercast * 0.85);
  float clouds = max(uClouds, uOvercast);
  if (dir.y > 0.0 && clouds > 0.0) {
    vec2 uv = dir.xz / (dir.y + 0.08) * 0.9 + uWind * uTime * 0.006;
    float c = fbm(uv);
    float lo = mix(0.5, 0.2, uOvercast);
    float cover = smoothstep(lo, lo + 0.22, c) * clouds * smoothstep(0.0, 0.12, dir.y);
    // thicker cloud is brighter on top and grey underneath; a step toward the sun finds the top
    float lift = fbm(uv + uSunDir.xz * 0.08);
    float bright = clamp(0.75 + (c - lift) * 3.0, 0.6, 1.0);
    vec3 cloud = mix(vec3(0.74, 0.79, 0.88), vec3(1.0), bright) + uSunCol * pow(toSun, 6.0) * 0.2;
    // moonlit clouds are dim blue-grey
    cloud = mix(cloud, mix(vec3(0.12, 0.14, 0.2), vec3(0.3, 0.34, 0.44), bright), uNight);
    cloud = mix(cloud, mix(vec3(0.55, 0.57, 0.61), vec3(0.8, 0.81, 0.83), bright) * mix(1.0, 0.2, uNight), uOvercast);
    col = mix(col, cloud, cover);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

/** Makes the sky dome, which follows the camera so it is never reached. */
export const makeSky = (shared: Shared): THREE.Mesh => {
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: shared.uTime, uSunDir: shared.uSunDir, uSunCol: shared.uSunCol, uZenith: shared.uZenith,
      uFogCol: shared.uFogCol, uClouds: shared.uClouds, uWind: shared.uWind, uOvercast: shared.uOvercast,
      uNight: shared.uNight,
    },
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), material);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
};
