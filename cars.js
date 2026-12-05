import { damp, dampAngle } from "./motion.js";
import { makeCar } from "./shapes.js";
import * as T from "./tokens.js";

const { budget, motion, tokens, ROAD_WIDTH, SIZE_CAR } = T;

/** Right-hand lane: offset from the centerline (inside the road surface). */
const LANE_OFFSET = ROAD_WIDTH * 0.2;
/** Minimum bumper gap between cars in the same lane (world units). */
const CAR_GAP = SIZE_CAR * 1.6;
/** A car blocked longer than this turns around (never parked for long). */
const BLOCKED_UTURN_S = 1.5;
/** Endpoint / on-body join tolerance for continuing onto the next road. */
const JOIN_EPS = 0.12;

/**
 * Cars (R1 B2):
 *  - live only on segments that are in `network.segments` (orphans pruned)
 *  - ride a lane beside the centerline, keep a gap to the car ahead
 *  - at a dead end U-turn, at a joint/T continue onto a connected road
 * Each car remembers `home` (the segment it spawned on) so undo removes it
 * wherever it has driven to.
 */
export class CarSystem {
  constructor(scene) {
    this.scene = scene;
    this.cars = [];
    this._colors = [tokens.car, tokens.carAlt ?? tokens.building];
    this._spawnAcc = 0;
  }

  /** 도로 수에 비례한 차 상한 (도로 0.4개당 1대 + 1, 최대 carMax). */
  _softCap(network) {
    const per = budget.carPerRoad ?? 1;
    return Math.min(budget.carMax, Math.ceil(network.segments.length * per) + 1);
  }

  /** @returns {object[]} cars created for this stroke (for history). */
  onRoadAdded(segment, network) {
    const made = [];
    if (this.cars.length >= this._softCap(network)) return made;
    if (network.segments.length === 1 || Math.random() < 0.3) {
      const car = this.spawn(segment);
      if (car) made.push(car);
    }
    return made;
  }

  spawn(segment) {
    if (!segment || this.cars.length >= budget.carMax) return null;
    const t = this._freeT(segment);
    if (t == null) return null;
    const color = this._colors[this.cars.length % this._colors.length];
    const mesh = makeCar(color);
    mesh.scale.setScalar(0.7);
    this.scene.add(mesh);
    const dir = Math.random() < 0.5 ? 1 : -1;
    const p = lanePoint(segment, t, dir);
    const yaw = headingYaw(segment, dir);
    const car = {
      mesh,
      segment,
      home: segment,
      t,
      dir,
      dispX: p.x,
      dispZ: p.z,
      dispYaw: yaw,
      spawnT: 0,
      blockedS: 0,
    };
    mesh.position.x = p.x;
    mesh.position.z = p.z;
    mesh.rotation.y = yaw;
    this.cars.push(car);
    return car;
  }

  /** Spawn parameter along `seg` that keeps CAR_GAP to existing cars, or null. */
  _freeT(seg) {
    const len = Math.max(0.01, seg.length);
    for (let i = 0; i < 8; i++) {
      const t = 0.05 + Math.random() * 0.9;
      let ok = true;
      for (const c of this.cars) {
        if (c.segment === seg && Math.abs(c.t - t) * len < CAR_GAP * 1.5) {
          ok = false;
          break;
        }
      }
      if (ok) return t;
    }
    return null;
  }

  /** Cars spawned against this segment (for stroke history). */
  carsForSegment(segment) {
    return this.cars.filter((c) => c.home === segment);
  }

  /**
   * Every car that must vanish when `segment` is detached: spawned on it
   * (wherever it is now) or currently driving on it.
   */
  carsAffectedBy(segment) {
    return this.cars.filter((c) => c.home === segment || c.segment === segment);
  }

  detachCar(car) {
    const i = this.cars.indexOf(car);
    if (i >= 0) this.cars.splice(i, 1);
    this.scene.remove(car.mesh);
  }

  attachCar(car) {
    if (this.cars.includes(car)) return;
    car.blockedS = 0;
    this.scene.add(car.mesh);
    this.cars.push(car);
  }

  update(dt, network) {
    // Ghost guard: a car whose road is gone never stays on screen.
    const live = new Set(network.segments);
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      if (!live.has(car.segment)) {
        this.scene.remove(car.mesh);
        this.cars.splice(i, 1);
      }
    }
    if (network.segments.length === 0) return;

    this._spawnAcc += dt;
    const softCap = this._softCap(network);
    if (this._spawnAcc > 3.5 && this.cars.length < softCap) {
      this._spawnAcc = 0;
      const seg = network.segments[(Math.random() * network.segments.length) | 0];
      this.spawn(seg);
    }

    const hl = motion.carFollowHalfLifeMs;
    for (const car of this.cars) {
      this._advance(car, dt, network);

      const s = car.segment;
      const p = lanePoint(s, car.t, car.dir);
      const tyaw = headingYaw(s, car.dir);
      car.dispX = damp(car.dispX, p.x, hl, dt);
      car.dispZ = damp(car.dispZ, p.z, hl, dt);
      car.dispYaw = dampAngle(car.dispYaw, tyaw, hl, dt);
      car.mesh.position.x = car.dispX;
      car.mesh.position.z = car.dispZ;
      car.mesh.rotation.y = car.dispYaw;

      if (car.spawnT < motion.snapAttachMs / 1000) {
        car.spawnT += dt;
        const u = Math.min(1, car.spawnT / (motion.snapAttachMs / 1000));
        car.mesh.scale.setScalar(0.7 + 0.3 * motion.easeOut(u));
      }
    }
  }

  _advance(car, dt, network) {
    const seg = car.segment;
    const len = Math.max(0.01, seg.length);
    let step = (motion.carSpeed * dt) / len;

    // Keep a gap to the nearest car ahead in the same lane.
    const ahead = this._gapAhead(car);
    if (ahead != null) {
      const room = (ahead - CAR_GAP) / len;
      if (room <= 0) {
        car.blockedS += dt;
        if (car.blockedS > BLOCKED_UTURN_S) {
          car.dir = -car.dir;
          car.blockedS = 0;
        }
        return;
      }
      step = Math.min(step, room);
    }
    car.blockedS = 0;

    car.t += step * car.dir;
    if (car.t >= 1 || car.t <= 0) {
      const atEnd = car.t >= 1;
      car.t = atEnd ? 1 : 0;
      const next = pickConnected(network, seg, atEnd ? seg.end : seg.start);
      if (next) {
        car.segment = next.seg;
        car.t = next.t;
        car.dir = next.dir;
      } else {
        car.dir = atEnd ? -1 : 1; // dead end → U-turn
      }
    }
  }

  /** World distance to the closest car ahead in the same lane, or null. */
  _gapAhead(car) {
    const len = car.segment.length;
    let best = null;
    for (const o of this.cars) {
      if (o === car || o.segment !== car.segment || o.dir !== car.dir) continue;
      const d = (o.t - car.t) * car.dir * len;
      if (d <= 0) continue;
      if (best == null || d < best) best = d;
    }
    return best;
  }
}

function lanePoint(seg, t, dir) {
  const dx = seg.end.x - seg.start.x;
  const dz = seg.end.z - seg.start.z;
  const len = Math.hypot(dx, dz) || 1;
  // Normal (-dz, dx)/len; lane side flips with travel direction.
  const off = LANE_OFFSET * dir;
  return {
    x: seg.start.x + dx * t + (-dz / len) * off,
    z: seg.start.z + dz * t + (dx / len) * off,
  };
}

function headingYaw(seg, dir) {
  const a = Math.atan2(seg.end.z - seg.start.z, seg.end.x - seg.start.x);
  return -a + (dir < 0 ? Math.PI : 0);
}

/**
 * Roads that continue from point `at`: shared endpoints (joints) and roads
 * whose body passes through `at` (T-junction). Random pick, null = dead end.
 */
function pickConnected(network, current, at) {
  const candidates = [];
  for (const seg of network.segments) {
    if (seg === current) continue;
    if (near(seg.start, at, JOIN_EPS)) {
      candidates.push({ seg, t: 0, dir: 1 });
      continue;
    }
    if (near(seg.end, at, JOIN_EPS)) {
      candidates.push({ seg, t: 1, dir: -1 });
      continue;
    }
    const t = closestT(at, seg);
    if (t <= 0.01 || t >= 0.99) continue;
    const px = seg.start.x + (seg.end.x - seg.start.x) * t;
    const pz = seg.start.z + (seg.end.z - seg.start.z) * t;
    if (Math.hypot(px - at.x, pz - at.z) < JOIN_EPS) {
      candidates.push({ seg, t, dir: 1 });
      candidates.push({ seg, t, dir: -1 });
    }
  }
  if (candidates.length === 0) return null;
  return candidates[(Math.random() * candidates.length) | 0];
}

function closestT(p, seg) {
  const abx = seg.end.x - seg.start.x;
  const abz = seg.end.z - seg.start.z;
  const len2 = abx * abx + abz * abz || 1e-8;
  const t = ((p.x - seg.start.x) * abx + (p.z - seg.start.z) * abz) / len2;
  return Math.max(0, Math.min(1, t));
}

function near(a, b, eps) {
  return Math.hypot(a.x - b.x, a.z - b.z) < eps;
}
