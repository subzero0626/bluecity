import { damp, dampAngle } from "./motion.js";
import { makeCar } from "./shapes.js";
import { alignGroupShadow } from "./shadow.js";
import { budget, motion, tokens } from "./tokens.js";

export class CarSystem {
  constructor(scene) {
    this.scene = scene;
    this.cars = [];
    this._colors = [tokens.car, tokens.building];
    this._spawnAcc = 0;
  }

  onRoadAdded(segment, network) {
    if (this.cars.length >= budget.carMax) return;
    if (network.segments.length === 1 || Math.random() < 0.5) {
      this.spawn(segment);
    }
  }

  spawn(segment) {
    if (this.cars.length >= budget.carMax) return null;
    const color = this._colors[this.cars.length % this._colors.length];
    const mesh = makeCar(color);
    mesh.scale.setScalar(0.7);
    this.scene.add(mesh);
    const yaw = -segment.angle;
    const car = {
      mesh,
      segment,
      t: Math.random() * 0.15,
      dir: 1,
      dispX: segment.start.x,
      dispZ: segment.start.z,
      dispYaw: yaw,
      spawnT: 0,
    };
    this.cars.push(car);
    return car;
  }

  /** Cars spawned against this segment (for stroke history). */
  carsForSegment(segment) {
    return this.cars.filter((c) => c.segment === segment);
  }

  detachCar(car) {
    const i = this.cars.indexOf(car);
    if (i >= 0) this.cars.splice(i, 1);
    this.scene.remove(car.mesh);
  }

  attachCar(car) {
    if (this.cars.includes(car)) return;
    this.scene.add(car.mesh);
    this.cars.push(car);
  }

  update(dt, network) {
    if (network.segments.length === 0) return;

    this._spawnAcc += dt;
    const softCap = Math.min(budget.carMax, network.segments.length + 1);
    if (this._spawnAcc > 3.5 && this.cars.length < softCap) {
      this._spawnAcc = 0;
      const seg = network.segments[(Math.random() * network.segments.length) | 0];
      this.spawn(seg);
    }

    const hl = motion.carFollowHalfLifeMs;
    for (const car of this.cars) {
      const seg = car.segment;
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
      const tx = s.start.x + (s.end.x - s.start.x) * car.t;
      const tz = s.start.z + (s.end.z - s.start.z) * car.t;
      const tyaw = -s.angle + (car.dir < 0 ? Math.PI : 0);
      car.dispX = damp(car.dispX, tx, hl, dt);
      car.dispZ = damp(car.dispZ, tz, hl, dt);
      car.dispYaw = dampAngle(car.dispYaw, tyaw, hl, dt);
      car.mesh.position.x = car.dispX;
      car.mesh.position.z = car.dispZ;
      car.mesh.rotation.y = car.dispYaw;
      alignGroupShadow(car.mesh, car.dispYaw);

      if (car.spawnT < motion.snapAttachMs / 1000) {
        car.spawnT += dt;
        const u = Math.min(1, car.spawnT / (motion.snapAttachMs / 1000));
        car.mesh.scale.setScalar(0.7 + 0.3 * motion.easeOut(u));
      }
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
