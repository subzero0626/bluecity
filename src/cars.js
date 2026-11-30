import * as THREE from "three";
import { damp, dampAngle } from "./motion.js";
import { makeCar } from "./shapes.js";
import { alignGroupShadow } from "./shadow.js";
import { budget, carVis, motion, tokens } from "./tokens.js";

const _occludeOrigin = new THREE.Vector3();
const _occludeTarget = new THREE.Vector3();
const _occludeDir = new THREE.Vector3();
const _occludeRay = new THREE.Raycaster();

export class CarSystem {
  constructor(scene) {
    this.scene = scene;
    this.cars = [];
    this._spawnAcc = 0;
    /** @type {{ frustum: number, viewH: number, camera: THREE.Camera, props: THREE.Object3D } | null} */
    this._view = null;
  }

  /** Ortho view + props for screen-px clamp and building occlusion. */
  setViewContext(ctx) {
    this._view = ctx;
  }

  onRoadAdded(segment, network) {
    if (this.cars.length >= budget.carMax) return;
    if (network.segments.length === 1 || Math.random() < 0.5) {
      this.spawn(segment);
    }
  }

  spawn(segment) {
    if (this.cars.length >= budget.carMax) return null;
    // --color-car only · mix/building tint 금지 · outline off
    const mesh = makeCar(tokens.car);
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
      worldSize: mesh.userData.worldSize || 0.2,
    };
    this.cars.push(car);
    this._applyScale(car);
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
    const toRemove = [];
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
      }
      this._applyScale(car);

      if (
        carVis.occludedByBuilding === "despawn" &&
        this._isOccludedByBuilding(car)
      ) {
        toRemove.push(car);
      }
    }
    for (const car of toRemove) this.detachCar(car);
  }

  /**
   * Clamp on-screen car footprint to [--car-min-screen-px, --car-max-screen-px].
   * Ortho: worldPerPx = 2*frustum / viewH.
   */
  _applyScale(car) {
    const view = this._view;
    let clamp = 1;
    if (view && view.viewH > 0 && view.frustum > 0) {
      const pxPerWorld = view.viewH / (2 * view.frustum);
      const nat = car.worldSize * pxPerWorld;
      const target = Math.min(
        carVis.maxScreenPx,
        Math.max(carVis.minScreenPx, nat)
      );
      clamp = target / Math.max(1e-6, nat);
    }
    let spawnMul = 1;
    const spawnDur = motion.snapAttachMs / 1000;
    if (car.spawnT < spawnDur) {
      const u = Math.min(1, car.spawnT / spawnDur);
      spawnMul = 0.7 + 0.3 * motion.easeOut(u);
    }
    car.mesh.scale.setScalar(clamp * spawnMul);
  }

  /** Camera→car ray hits a house before the car → fully occluded. */
  _isOccludedByBuilding(car) {
    const view = this._view;
    if (!view?.camera || !view.props) return false;
    const houses = [];
    for (const o of view.props.children) {
      if (o.userData?.kind === "house") houses.push(o);
    }
    if (houses.length === 0) return false;

    _occludeOrigin.copy(view.camera.position);
    _occludeTarget.set(car.dispX, 0.2, car.dispZ);
    const dist = _occludeOrigin.distanceTo(_occludeTarget);
    if (dist < 0.05) return false;
    _occludeDir.copy(_occludeTarget).sub(_occludeOrigin).normalize();
    _occludeRay.set(_occludeOrigin, _occludeDir);
    _occludeRay.far = dist - 0.08;
    _occludeRay.near = 0.05;
    const hits = _occludeRay.intersectObjects(houses, true);
    return hits.length > 0;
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
