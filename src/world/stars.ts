import * as THREE from 'three';

import { Shared } from './light';

// The night sky: the brightest stars of well-known constellations at their real places (J2000
// right ascension and declination, checked against the Yale Bright Star Catalogue, 5th edition:
// every one within 0.01°), as they stand
// right now over the hills in Sonoma County, California, where the Windows XP wallpaper was
// photographed. The sky turns at its real rate, from the page's clock. Faint filler stars are
// scattered at random to fill the dark between them. North lies toward the hill, along -z.

// the Carneros hills off Highway 12/121, in degrees (east positive)
const LATITUDE = 38.25;
const LONGITUDE = -122.41;
const FILLER = 1400;

/** Local sidereal time in hours at LONGITUDE, from the standard formula for Greenwich's. */
const siderealHours = (now: number): number => {
  const days = (now - Date.UTC(2000, 0, 1, 12)) / 86400000;
  const greenwich = 18.697374558 + 24.06570982441908 * days;
  return (((greenwich + LONGITUDE / 15) % 24) + 24) % 24;
};

// name: [right ascension in hours, declination in degrees, visual magnitude]
const STARS: { [name: string]: [number, number, number] } = {
  /* eslint-disable @stylistic/max-len */
  // Ursa Major, the Big Dipper
  dubhe: [11.062, 61.75, 1.8], merak: [11.031, 56.38, 2.4], phecda: [11.897, 53.69, 2.4], megrez: [12.257, 57.03, 3.3],
  alioth: [12.900, 55.96, 1.8], mizar: [13.399, 54.93, 2.2], alkaid: [13.792, 49.31, 1.9],
  // Ursa Minor
  polaris: [2.530, 89.26, 2.0], yildun: [17.537, 86.59, 4.4], epsUMi: [16.766, 82.04, 4.2], zetaUMi: [15.734, 77.79, 4.3],
  etaUMi: [16.292, 75.76, 5.0], kochab: [14.845, 74.16, 2.1], pherkad: [15.345, 71.83, 3.0],
  // Cassiopeia
  caph: [0.153, 59.15, 2.3], schedar: [0.675, 56.54, 2.2], gammaCas: [0.945, 60.72, 2.2], ruchbah: [1.430, 60.24, 2.7], segin: [1.907, 63.67, 3.4],
  // Orion
  betelgeuse: [5.919, 7.41, 0.5], rigel: [5.242, -8.20, 0.1], bellatrix: [5.419, 6.35, 1.6], saiph: [5.796, -9.67, 2.1],
  alnitak: [5.679, -1.94, 1.8], alnilam: [5.604, -1.20, 1.7], mintaka: [5.533, -0.30, 2.2], meissa: [5.585, 9.93, 3.4],
  // Cygnus
  deneb: [20.690, 45.28, 1.3], sadr: [20.370, 40.26, 2.2], albireo: [19.512, 27.96, 3.1], gienah: [20.770, 33.97, 2.5], deltaCyg: [19.750, 45.13, 2.9],
  // Lyra
  vega: [18.616, 38.78, 0.0], sheliak: [18.835, 33.36, 3.5], sulafat: [18.982, 32.69, 3.3], zetaLyr: [18.746, 37.61, 4.3], deltaLyr: [18.908, 36.90, 4.3],
  // Aquila
  altair: [19.846, 8.87, 0.8], tarazed: [19.771, 10.61, 2.7], alshain: [19.922, 6.41, 3.7], zetaAql: [19.090, 13.86, 3.0], deltaAql: [19.425, 3.11, 3.4],
  // Scorpius
  antares: [16.490, -26.43, 1.0], acrab: [16.091, -19.81, 2.6], dschubba: [16.006, -22.62, 2.3], piSco: [15.981, -26.11, 2.9],
  sigmaSco: [16.353, -25.59, 2.9], tauSco: [16.598, -28.22, 2.8], epsSco: [16.836, -34.29, 2.3], muSco: [16.864, -38.05, 3.0],
  zetaSco: [16.910, -42.36, 3.6], etaSco: [17.203, -43.24, 3.3], sargas: [17.622, -43.00, 1.9], iotaSco: [17.793, -40.13, 3.0],
  kappaSco: [17.708, -39.03, 2.4], shaula: [17.560, -37.10, 1.6], lesath: [17.513, -37.30, 2.7],
  // Leo
  regulus: [10.140, 11.97, 1.4], etaLeo: [10.122, 16.76, 3.5], algieba: [10.333, 19.84, 2.0], adhafera: [10.278, 23.42, 3.4],
  rasalas: [9.879, 26.01, 3.9], epsLeo: [9.764, 23.77, 3.0], zosma: [11.235, 20.52, 2.6], chertan: [11.237, 15.43, 3.3], denebola: [11.818, 14.57, 2.1],
  // Taurus, with the Pleiades
  aldebaran: [4.599, 16.51, 0.9], elnath: [5.438, 28.61, 1.7], zetaTau: [5.627, 21.14, 3.0], ain: [4.477, 19.18, 3.5],
  gammaTau: [4.330, 15.63, 3.6], deltaTau: [4.382, 17.54, 3.8], alcyone: [3.791, 24.11, 2.9],
  // Gemini
  castor: [7.577, 31.89, 1.6], pollux: [7.755, 28.03, 1.1], alhena: [6.629, 16.40, 1.9], mebsuta: [6.732, 25.13, 3.0], tejat: [6.383, 22.51, 2.9], wasat: [7.335, 21.98, 3.5],
  // Pegasus, the Great Square
  markab: [23.079, 15.21, 2.5], scheat: [23.063, 28.08, 2.4], algenib: [0.220, 15.18, 2.8], alpheratz: [0.140, 29.09, 2.1],
  // Boötes
  arcturus: [14.261, 19.18, -0.05], izar: [14.750, 27.07, 2.4], muphrid: [13.911, 18.40, 2.7], seginus: [14.535, 38.31, 3.0],
  nekkar: [15.032, 40.39, 3.5], deltaBoo: [15.258, 33.31, 3.5],
  // bright stars standing alone
  sirius: [6.752, -16.72, -1.46], capella: [5.278, 46.00, 0.08], procyon: [7.655, 5.22, 0.34], spica: [13.420, -11.16, 1.0], fomalhaut: [22.961, -29.62, 1.2],
  /* eslint-enable @stylistic/max-len */
};

// stars whose color shows to the eye: the warm giants and the blue-white ones
const WARM = ['betelgeuse', 'antares', 'aldebaran', 'arcturus', 'pollux', 'kochab', 'dubhe', 'schedar', 'albireo'];
const COOL = ['rigel', 'vega', 'spica', 'regulus', 'bellatrix', 'alnilam', 'deneb', 'sirius', 'castor', 'alcyone', 'shaula', 'altair'];

// the usual stick figures
const FIGURES: string[][] = [
  ['dubhe', 'merak', 'phecda', 'megrez', 'dubhe'], ['megrez', 'alioth', 'mizar', 'alkaid'],
  ['polaris', 'yildun', 'epsUMi', 'zetaUMi', 'kochab', 'pherkad', 'etaUMi', 'zetaUMi'],
  ['caph', 'schedar', 'gammaCas', 'ruchbah', 'segin'],
  ['meissa', 'betelgeuse', 'alnitak', 'saiph'], ['meissa', 'bellatrix', 'mintaka', 'rigel'],
  ['betelgeuse', 'bellatrix'], ['mintaka', 'alnilam', 'alnitak'],
  ['deneb', 'sadr', 'albireo'], ['gienah', 'sadr', 'deltaCyg'],
  ['vega', 'zetaLyr', 'sheliak', 'sulafat', 'deltaLyr', 'zetaLyr'],
  ['zetaAql', 'tarazed', 'altair', 'alshain'], ['altair', 'deltaAql'],
  ['acrab', 'dschubba', 'piSco'], ['dschubba', 'sigmaSco', 'antares', 'tauSco', 'epsSco', 'muSco', 'zetaSco', 'etaSco', 'sargas', 'iotaSco', 'kappaSco', 'shaula', 'lesath'],
  ['regulus', 'etaLeo', 'algieba', 'adhafera', 'rasalas', 'epsLeo'], ['algieba', 'zosma', 'denebola', 'chertan', 'regulus'], ['zosma', 'chertan'],
  ['aldebaran', 'zetaTau'], ['ain', 'elnath'], ['gammaTau', 'deltaTau', 'ain'], ['gammaTau', 'aldebaran'],
  ['castor', 'mebsuta', 'tejat'], ['pollux', 'wasat', 'alhena'], ['castor', 'pollux'],
  ['markab', 'scheat', 'alpheratz', 'algenib', 'markab'],
  ['arcturus', 'izar', 'deltaBoo', 'nekkar', 'seginus', 'arcturus'], ['muphrid', 'arcturus'],
];

/** A unit vector on the celestial sphere: x toward the equinox, z toward the north pole. */
const celestial = (ra: number, dec: number): THREE.Vector3 => {
  const a = (ra / 24) * Math.PI * 2;
  const d = THREE.MathUtils.degToRad(dec);
  return new THREE.Vector3(Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d));
};

const starVertex = `
uniform float uTime;
uniform float uScale;
attribute float mag;
attribute vec3 tint;
varying float vBright;
varying vec3 vTint;
void main() {
  // a star sits just inside the far plane, so anything on the ground hides it; exactly on the
  // plane, rounding would clip some away
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = vec4(clip.xy, clip.w * 0.99999, clip.w);
  float up = (modelMatrix * vec4(position, 0.0)).y;
  float seed = fract(sin(dot(position, vec3(12.9, 78.2, 37.7))) * 43758.5);
  float twinkle = 0.8 + 0.2 * sin(uTime * (2.0 + seed * 3.0) + seed * 50.0);
  // dimmer and smaller toward the horizon, through more air
  vBright = clamp(1.8 - mag * 0.28, 0.2, 2.4) * twinkle * smoothstep(-0.02, 0.15, up);
  vTint = tint;
  gl_PointSize = clamp(12.0 - mag * 2.0, 2.5, 18.0) * uScale;
}
`;

const starFragment = `
uniform float uNight;
uniform float uOvercast;
varying float vBright;
varying vec3 vTint;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  // a sharp core inside a soft glow, so the bright ones look brilliant, not just big
  float a = (exp(-r * r * 6.0) + exp(-r * 2.5) * 0.45) * (1.0 - smoothstep(0.8, 1.0, r)) * vBright * uNight * (1.0 - uOvercast);
  gl_FragColor = vec4(vTint * a, a);
}
`;

const lineVertex = `
varying float vUp;
void main() {
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = vec4(clip.xy, clip.w * 0.99999, clip.w);
  vUp = (modelMatrix * vec4(position, 0.0)).y;
}
`;

const lineFragment = `
uniform float uNight;
uniform float uOvercast;
uniform float uLines;
varying float vUp;
void main() {
  float a = uLines * uNight * (1.0 - uOvercast) * smoothstep(0.0, 0.15, vUp);
  gl_FragColor = vec4(vec3(0.55, 0.65, 0.9) * a, a);
}
`;

/** The stars and their figures, turning overhead. */
export class Stars {
  readonly group: THREE.Group = new THREE.Group();
  private lines: THREE.ShaderMaterial;
  private stars: THREE.ShaderMaterial;

  constructor(shared: Shared) {
    const position: number[] = [];
    const mag: number[] = [];
    const tint: number[] = [];
    const add = (v: THREE.Vector3, m: number, c: [number, number, number]): void => {
      position.push(v.x, v.y, v.z);
      mag.push(m);
      tint.push(...c);
    };
    Object.entries(STARS).forEach(([name, [ra, dec, m]]) => {
      const color: [number, number, number] = WARM.includes(name) ? [1, 0.78, 0.55]
                                            : COOL.includes(name) ? [0.78, 0.86, 1] : [1, 0.97, 0.92];
      add(celestial(ra, dec), m, color);
    });
    // the filler is seeded so the same faint stars come back every night
    let seed = 7;
    const random = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < FILLER; i++) {
      const v = new THREE.Vector3(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1);
      if (v.lengthSq() > 1 || v.lengthSq() < 0.01) continue;
      add(v.normalize(), 4.2 + random() * 1.8, [0.92, 0.94, 1]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('mag', new THREE.Float32BufferAttribute(mag, 1));
    geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3));
    this.stars = new THREE.ShaderMaterial({
      vertexShader: starVertex,
      fragmentShader: starFragment,
      uniforms: { uTime: shared.uTime, uNight: shared.uNight, uOvercast: shared.uOvercast, uScale: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geometry, this.stars);
    points.frustumCulled = false;

    const segments: number[] = [];
    FIGURES.forEach((figure) => figure.slice(1).forEach((name, i) => {
      const [ra0, dec0] = STARS[figure[i]];
      const [ra1, dec1] = STARS[name];
      segments.push(...celestial(ra0, dec0).toArray(), ...celestial(ra1, dec1).toArray());
    }));
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(segments, 3));
    this.lines = new THREE.ShaderMaterial({
      vertexShader: lineVertex,
      fragmentShader: lineFragment,
      uniforms: { uNight: shared.uNight, uOvercast: shared.uOvercast, uLines: { value: 0.06 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const figures = new THREE.LineSegments(lineGeometry, this.lines);
    figures.frustumCulled = false;

    this.group.add(figures, points);
    this.group.matrixAutoUpdate = false;
    this.group.renderOrder = -0.5;
  }

  /** Sets how big a star looks, from the pixel ratio. */
  resize(pixelRatio: number): void {
    this.stars.uniforms.uScale.value = pixelRatio;
  }

  /**
   * Turns the sky to the present moment and centers it on the camera. The figures show
   * faintly, and clearly while `gazing`, lying on your back.
   */
  update(dt: number, camera: THREE.Vector3, gazing: boolean): void {
    const l = (siderealHours(Date.now()) / 24) * Math.PI * 2;
    const p = THREE.MathUtils.degToRad(LATITUDE);
    // turn the sky by the sidereal time, then tip the pole up to the latitude; east is +x,
    // up +y and north -z
    const turn = new THREE.Matrix4().set(
      Math.cos(l), Math.sin(l), 0, 0,
      -Math.sin(l), Math.cos(l), 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    );
    const tip = new THREE.Matrix4().set(
      0, 1, 0, 0,
      Math.cos(p), 0, Math.sin(p), 0,
      Math.sin(p), 0, -Math.cos(p), 0,
      0, 0, 0, 1,
    );
    this.group.matrix.makeTranslation(camera.x, camera.y, camera.z).multiply(tip).multiply(turn);
    this.group.matrixWorldNeedsUpdate = true;
    const u = this.lines.uniforms.uLines;
    u.value += ((gazing ? 0.3 : 0.06) - (u.value as number)) * (1 - Math.exp(-dt * 1.5));
  }
}
