import { makeCar } from "./shapes.js";
import { motion, tokens } from "./tokens.js";

export class CarSystem {
  constructor(scene) {
    this.scene = scene;
    this.cars = [];
    /** Solid token blues only — readable on pale road ribbon. */
    this._colors = [tokens.car, tokens.building];
    this._spawnAcc = 0;
  }

  onRoadAdded(segment, network) {
    if (network.segments.length === 1 || Math.random() < 0.5) {
      this.spawn(segment);
    }
  }

  spawn(segment) {
    const color = this._colors[this.cars.length % this._colors.length];
    const mesh = makeCar(color);
    this.scene.add(mesh);
    this.cars.push({
      mesh,
      segment,
      t: Math.random() * 0.15,
      dir: 1,
    });
  }

  update(dt, network) {
    if (network.segments.length === 0) return;

    this._spawnAcc += dt;
    if (
      this._spawnAcc > 3.5 &&
      this.cars.length < Math.min(6, network.segments.length + 1)
    ) {
      this._spawnAcc = 0;
      const seg = network.segments[(Math.random() * network.segments.length) | 0];
      this.spawn(seg);
    }

    for (const car of this.cars) {
      const seg = car.segment;
      // Constant world-speed along segment (slow crawl).
      const speedT = motion.carSpeed / Math.max(0.01, seg.length);
      car.t += dt * speedT * car.dir;
      if (car.t > 1) {
        car.t = 1;
        car.dir = -1;
        const next = pickConnected(network, seg, seg.end);
        if (next) {
          car.segment = next.seg;
          car.dir = next.forward ? 1 : -1;
          car.t = next.forward ? 0 : 1;
        }
      } else if (car.t < 0) {
        car.t = 0;
        car.dir = 1;
        const next = pickConnected(network, seg, seg.start);
        if (next) {
          car.segment = next.seg;
          car.dir = next.forward ? 1 : -1;
          car.t = next.forward ? 0 : 1;
        }
      }

      const s = car.segment;
      const x = s.start.x + (s.end.x - s.start.x) * car.t;
      const z = s.start.z + (s.end.z - s.start.z) * car.t;
      car.mesh.position.x = x;
      car.mesh.position.z = z;
      car.mesh.rotation.y = -s.angle + (car.dir < 0 ? Math.PI : 0);
    }
  }
}

function pickConnected(network, current, at) {
  const eps = 0.08;
  const candidates = [];
  for (const seg of network.segments) {
    if (seg === current) continue;
    if (near(seg.start, at, eps)) candidates.push({ seg, forward: true });
    if (near(seg.end, at, eps)) candidates.push({ seg, forward: false });
  }
  if (candidates.length === 0) return null;
  return candidates[(Math.random() * candidates.length) | 0];
}

function near(a, b, eps) {
  return Math.hypot(a.x - b.x, a.z - b.z) < eps;
}
