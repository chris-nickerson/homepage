import * as T from "three";

function shapes() {
  const positions: number[] = [];
  const details: number[] = [];
  const indices: number[] = [];
  function vertex(x: number, y: number, z: number, part: number, tone: number) {
    positions.push(x, y, z);
    details.push(part, tone);
  }
  function blade(
    angle: number,
    length: number,
    lift: number,
    part: number,
    y = 0,
  ) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const start = positions.length / 3;
    const rows = [
      [0, 0, 0, 0.32],
      [0.34, 0.22, 0.07, 0.74],
      [0.73, 0.35, 0.1, 1.18],
      [0.95, 0.19, 0.046, 1.42],
    ];
    for (const [row, [r, w, curl, light]] of rows.entries()) {
      for (const side of [-1, 0, 1]) {
        const along = length * (r + (row === 3 && side === 0 ? 0.05 : 0));
        const across = length * side * w;
        vertex(
          along * c - across * s,
          y + lift * r * r + curl * Math.abs(side) + across * 0.17,
          along * s + across * c,
          part,
          light * (1 - 0.19 * Math.abs(side)),
        );
      }
      if (!row) continue;
      for (let i = 0; i < 2; i++) {
        const j = start + (row - 1) * 3 + i;
        indices.push(j, j + 3, j + 4);
        if (row > 1) indices.push(j, j + 4, j + 1);
      }
    }
  }
  function geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(details, 2));
    g.setIndex(indices);
    return g;
  }
  return { vertex, blade, geometry, indices, positions };
}

export function fallingPetals() {
  const g = shapes();
  for (let i = 0; i < 18; i++) g.blade(0, 1, 0.23, i);
  return g.geometry();
}

export function bloom() {
  const g = shapes();
  const tau = 2 * Math.PI;
  for (let i = 0; i < 7; i++) {
    const angle = (i * tau) / 7;
    g.blade(angle, 1 + 0.07 * Math.cos(i * 2), 0.26 + 0.1 * Math.sin(i * 3), 0);
    g.blade(angle + 0.44, 0.69, 0.38, 0, 0.075);
  }

  const heart = g.positions.length / 3;
  g.vertex(0, 0.37, 0, 1, 1.76);
  for (let i = 0; i < 12; i++) {
    const x = Math.cos((i * tau) / 12),
      z = Math.sin((i * tau) / 12);
    g.vertex(0.21 * x, 0.33, 0.21 * z, 1, 1.22 + 0.31 * (i % 2));
    g.vertex(0.3 * x, 0.13, 0.3 * z, 1, 0.37);
    const a = heart + 1 + 2 * i,
      b = heart + 1 + 2 * ((i + 1) % 12);
    g.indices.push(heart, a, b, a, a + 1, b, b, a + 1, b + 1);
  }

  const pad = g.positions.length / 3;
  g.vertex(0, 0, 0, 2, 0.21);
  for (let i = 0; i <= 20; i++) {
    const angle = ((tau - 0.38) * i) / 20;
    const r = 1.16 + 0.062 * Math.cos(angle * 5);
    g.vertex(
      r * Math.cos(angle),
      0.023 * Math.sin(angle * 4),
      r * Math.sin(angle),
      2,
      0.89 + 0.11 * (i % 2),
    );
    if (i) g.indices.push(pad, pad + i, pad + i + 1);
  }

  const stem = g.positions.length / 3;
  for (let i = 0; i < 4; i++) {
    const x = Math.cos((i * tau) / 4) * 0.057,
      z = Math.sin((i * tau) / 4) * 0.057;
    g.vertex(x, -0.2, z, 3, 0.24);
    g.vertex(x, 1, z, 3, 0.94);
    const a = stem + i * 2,
      b = stem + ((i + 1) % 4) * 2;
    g.indices.push(a, a + 1, b, b, a + 1, b + 1);
  }
  g.blade(0.25, 1.01, 0.28, 4, 0.28);
  g.blade(3.6, 0.84, 0.19, 4, 0.52);
  return g.geometry();
}

export function pollen() {
  const g = shapes();
  for (let i = 0; i < 8; i++) {
    const j = i * 4;
    for (const x of [-1, 1]) for (const y of [-1, 1]) g.vertex(x, y, 0, i, 0);
    g.indices.push(j, j + 1, j + 2, j + 1, j + 2, j + 3);
  }
  return g.geometry();
}
