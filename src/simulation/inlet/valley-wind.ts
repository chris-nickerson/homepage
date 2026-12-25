import { WORLD_SIZE } from "./terrain";
import { clamp, smoothstep } from "../math";

/** The valley's wind, and how far the terrain upwind shelters each point from it. */
export class ValleyWind {
  readonly east: number;
  readonly south: number;
  readonly speed: number;
  /** 255 where the wind is unobstructed. `landscapeMap` copies it for the shaders, and bytes keep the
   * aircraft in the same wind as the water. */
  readonly exposed: Uint8Array;
  constructor(
    readonly seed: number,
    private readonly heights: Float32Array,
    private readonly n: number,
  ) {
    const angle = -0.28 + ((seed % 127) / 126) * 0.48;
    this.east = Math.cos(angle);
    this.south = Math.sin(angle);
    this.speed = 2.4 + (seed % 13) * 0.1;
    const probes = [1, 2, 4, 7, 10, 14];
    const spacing = WORLD_SIZE / (n - 1);
    this.exposed = new Uint8Array(n * n);
    for (let z = 0; z < n; z++)
      for (let x = 0; x < n; x++) {
        const i = z * n + x;
        const ground = Math.max(0, heights[i]);
        let horizon = 0;
        for (const step of probes) {
          const col = Math.round(clamp(x - this.east * step, 0, n - 1));
          const row = Math.round(clamp(z - this.south * step, 0, n - 1));
          horizon = Math.max(
            horizon,
            (heights[row * n + col] - ground) / (step * spacing),
          );
        }
        this.exposed[i] = Math.round(
          255 * (1 - smoothstep(0.035, 0.19, horizon)),
        );
      }
  }

  private sample(grid: Float32Array | Uint8Array, x: number, z: number) {
    const n = this.n;
    const u = clamp((x / WORLD_SIZE + 0.5) * (n - 1), 0, n - 1.001);
    const v = clamp((z / WORLD_SIZE + 0.5) * (n - 1), 0, n - 1.001);
    const col = Math.floor(u),
      row = Math.floor(v),
      a = row * n + col,
      b = a + n;
    const upper = grid[a] + (grid[a + 1] - grid[a]) * (u - col);
    const lower = grid[b] + (grid[b + 1] - grid[b]) * (u - col);
    return upper + (lower - upper) * (v - row);
  }
  exposure(x: number, z: number) {
    return this.sample(this.exposed, x, z) / 255;
  }
  lift(x: number, y: number, z: number) {
    const h = this.sample(this.heights, x, z);
    const ahead = this.sample(
      this.heights,
      x + this.east * 110,
      z + this.south * 110,
    );
    return (
      Math.min(3.8, (Math.max(0, ahead - h) / 110) * this.speed * 3.2) *
      (1 - smoothstep(140, 520, y - Math.max(0, h)))
    );
  }
}
