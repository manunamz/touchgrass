import * as THREE from 'three';

// The meadow's ground is one formula, so the page and the shaders agree on every height: long
// rolling swells, and one broad, smooth hill standing across the view from the title camera.

/** The hill in the title view: where it stands, how high, and how far it spreads each way. */
const HILL = { x: -30, z: -85, height: 10, wide: 55, deep: 30 };

/** Ground height at a point of the meadow. */
export const heightAt = (x: number, z: number): number =>
  5.5 * Math.sin(x * 0.017 + 0.4) * Math.cos(z * 0.014 + 0.9)
  + 2.2 * Math.sin((x - z) * 0.033 + 1.1)
  + 0.4 * Math.sin(x * 0.09 - z * 0.07)
  + HILL.height * Math.exp(-(((x - HILL.x) / HILL.wide) ** 2 + ((z - HILL.z) / HILL.deep) ** 2) / 2);

/** The same ground height as a glsl function, `terrain(vec2 xz)`. */
export const TERRAIN_GLSL: string = `
vec2 hill(vec2 p) {
  return (p - vec2(${HILL.x.toFixed(2)}, ${HILL.z.toFixed(2)})) / vec2(${HILL.wide.toFixed(2)}, ${HILL.deep.toFixed(2)});
}

float terrain(vec2 p) {
  return 5.5 * sin(p.x * 0.017 + 0.4) * cos(p.y * 0.014 + 0.9)
       + 2.2 * sin((p.x - p.y) * 0.033 + 1.1)
       + 0.4 * sin(p.x * 0.09 - p.y * 0.07)
       + ${HILL.height.toFixed(2)} * exp(-dot(hill(p), hill(p)) / 2.0);
}

vec3 terrainNormal(vec2 p) {
  float e = 0.8;
  return normalize(vec3(terrain(p - vec2(e, 0.0)) - terrain(p + vec2(e, 0.0)), 2.0 * e,
                        terrain(p - vec2(0.0, e)) - terrain(p + vec2(0.0, e))));
}
`;

/** Where a ray first meets the ground, or null when it gets no closer than `reach`. */
export const groundHit = (from: THREE.Vector3, dir: THREE.Vector3, reach: number): THREE.Vector3 | null => {
  const at = (t: number): THREE.Vector3 => from.clone().addScaledVector(dir, t);
  let prev = 0;
  let t = 0.2;
  while (t < reach) {
    const p = at(t);
    if (p.y <= heightAt(p.x, p.z)) {
      // halve the last step until the hit sits on the ground
      let lo = prev;
      let hi = t;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        const q = at(mid);
        if (q.y <= heightAt(q.x, q.z)) hi = mid;
        else lo = mid;
      }
      return at(hi);
    }
    prev = t;
    t += Math.max(0.15, t * 0.02);
  }
  return null;
};
