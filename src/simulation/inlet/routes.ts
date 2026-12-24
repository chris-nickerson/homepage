type Point = [x: number, y: number, z: number];

interface Route {
  /** Where the aircraft starts. */
  start: Point;
  /** Whether the swans come down to rest on the water where their path ends. */
  settles: boolean;
  /** The whale breaches around this point, in open water within sight of `start`. */
  whalePool: [x: number, z: number];
  /** The path the swans fly past the aircraft. */
  points: Point[];
}

/** The three ways a visit can open. */
const routes: Route[] = [
  {
    start: [30, 108, 2750],
    settles: true,
    whalePool: [146, 2125],
    points: [
      [-48, 164, 2415],
      [22, 171, 2345],
      [73, 159, 2210],
      [59, 149, 2100],
      [-19, 120, 1980],
      [-113, 68, 1810],
      [-133, 31, 1650],
      [-118, 8, 1460],
      [-144, 1.3, 1340],
    ],
  },
  {
    start: [1260, 125, 2650],
    settles: false,
    whalePool: [1376, 2025],
    points: [
      [1337, 178, 2290],
      [1251, 185, 2220],
      [1220, 176, 2100],
      [1306, 169, 1990],
      [1535, 163, 1910],
      [1680, 165, 1820],
      [1770, 208, 1560],
      [1840, 240, 1250],
      [1920, 295, 820],
      [1860, 325, 390],
      [1830, 360, -150],
      [1770, 530, -820],
      [1440, 580, -1700],
      [980, 650, -3100],
      [1050, 760, -5200],
      [1200, 800, -8000],
    ],
  },
  {
    start: [-672, 100, 90],
    settles: false,
    whalePool: [-556, -490],
    points: [
      [-729, 152, -295],
      [-654, 159, -368],
      [-614, 152, -468],
      [-642, 144, -586],
      [-780, 107, -690],
      [-991, 75, -815],
      [-1090, 56, -1010],
      [-1150, 43, -1300],
      [-1210, 38, -1610],
      [-1220, 48, -1870],
      [-1150, 64, -2200],
      [-950, 83, -2650],
      [-1020, 109, -3400],
      [-1380, 160, -4250],
      [-1530, 180, -5750],
      [-1550, 220, -8200],
    ],
  },
];

export const inletRoute = (seed: number) => routes[seed % routes.length];
