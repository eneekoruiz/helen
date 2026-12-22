/** Studio lighting for any hour of the day. Colours are linear light, directions point towards the lamp. */
type Vec3 = [number, number, number];
export interface Lights {
  keyDir: Vec3;
  key: Vec3;
  fillDir: Vec3;
  fill: Vec3;
  rimDir: Vec3;
  rim: Vec3;
  sky: Vec3;
  ground: Vec3;
  back: Vec3;
  exposure: number;
}

const MORNING: Lights = {
  keyDir: [-0.62, 0.62, 0.78],
  key: [2.3, 2.16, 1.98],
  fillDir: [0.9, 0.05, 0.55],
  fill: [0.28, 0.34, 0.46],
  rimDir: [0.75, 0.55, -0.75],
  rim: [1.0, 1.15, 1.4],
  sky: [0.62, 0.72, 0.9],
  ground: [0.36, 0.33, 0.33],
  back: [0.22, 0.36, 0.66],
  exposure: 0.86,
};
const NOON: Lights = {
  keyDir: [-0.5, 0.78, 0.8],
  key: [2.45, 2.36, 2.26],
  fillDir: [0.9, 0, 0.55],
  fill: [0.2, 0.25, 0.42],
  rimDir: [0.75, 0.6, -0.7],
  rim: [0.8, 1.0, 1.7],
  sky: [0.55, 0.62, 0.84],
  ground: [0.3, 0.29, 0.34],
  back: [0.06, 0.13, 0.62],
  exposure: 0.86,
};
const SUNSET: Lights = {
  keyDir: [-0.85, 0.36, 0.7],
  key: [2.5, 1.86, 1.3],
  fillDir: [0.9, 0.1, 0.5],
  fill: [0.22, 0.22, 0.46],
  rimDir: [0.72, 0.5, -0.75],
  rim: [1.8, 1.0, 0.62],
  sky: [0.42, 0.42, 0.6],
  ground: [0.32, 0.25, 0.23],
  back: [0.34, 0.2, 0.24],
  exposure: 0.86,
};
const NIGHT: Lights = {
  keyDir: [-0.72, 0.42, 0.74],
  key: [1.7, 1.24, 0.82],
  fillDir: [0.95, 0.1, 0.45],
  fill: [0.09, 0.13, 0.36],
  rimDir: [0.7, 0.55, -0.7],
  rim: [0.55, 0.85, 2.3],
  sky: [0.16, 0.19, 0.34],
  ground: [0.14, 0.12, 0.16],
  back: [0.03, 0.05, 0.2],
  exposure: 0.86,
};
const DAY: [number, Lights][] = [
  [0, NIGHT],
  [5.5, NIGHT],
  [8, MORNING],
  [11, MORNING],
  [13.5, NOON],
  [16.5, NOON],
  [19, SUNSET],
  [20.5, SUNSET],
  [22, NIGHT],
  [24, NIGHT],
];

export function lightsAt(hour: number): Lights {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 11;
  const next = DAY.findIndex(([at]) => at > h);
  const [from, a] = DAY[next - 1]!,
    [to, b] = DAY[next]!;
  const t = (h - from) / (to - from);
  const blend = (x: Vec3, y: Vec3): Vec3 => [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  return {
    keyDir: blend(a.keyDir, b.keyDir),
    key: blend(a.key, b.key),
    fillDir: blend(a.fillDir, b.fillDir),
    fill: blend(a.fill, b.fill),
    rimDir: blend(a.rimDir, b.rimDir),
    rim: blend(a.rim, b.rim),
    sky: blend(a.sky, b.sky),
    ground: blend(a.ground, b.ground),
    back: blend(a.back, b.back),
    exposure: a.exposure + (b.exposure - a.exposure) * t,
  };
}
