import { distance } from "./geometry.js";

const CAR_SPEED = 8;
const PERSON_SPEED = 16;
const CAR_CAP = 6;
const JUNCTION_CLEAR = 48;
const MIN_RUN = 24;
const CAR_COLORS = ["#ef8a5a", "#ffd166", "#f4f1ea", "#d46a6a"];
const COAT_COLORS = ["#e07a5f", "#81b29a", "#f2cc8f", "#6d597a"];

function roadLength(road) {
  return distance(road.start, road.end);
}

export function createLife() {
  return { cars: [], people: [] };
}

function sharesEnd(road, point, roads) {
  return roads.some((other) => {
    if (other.id === road.id) {
      return false;
    }
    return distance(other.start, point) < 2 || distance(other.end, point) < 2;
  });
}

export function driveSpan(road, roads) {
  const list = roads ?? [];
  const len = roadLength(road);
  let from = 0;
  let to = len;
  if (sharesEnd(road, road.start, list)) {
    from = JUNCTION_CLEAR;
  }
  if (sharesEnd(road, road.end, list)) {
    to = len - JUNCTION_CLEAR;
  }
  if (to - from < MIN_RUN) {
    return null;
  }
  return { from, to, len };
}

export function stepLife(life, roads, buildings, dt) {
  const list = roads ?? [];
  const usable = list.filter((road) => driveSpan(road, list)).slice(0, CAR_CAP);
  const roadIds = new Set(usable.map((road) => road.id));
  life.cars = life.cars.filter((car) => roadIds.has(car.roadId));
  for (const road of usable) {
    if (life.cars.some((car) => car.roadId === road.id)) {
      continue;
    }
    const span = driveSpan(road, list);
    life.cars.push({
      roadId: road.id,
      distance: span.from + 2,
      dir: 1,
      color: CAR_COLORS[life.cars.length % CAR_COLORS.length],
    });
  }
  for (const car of life.cars) {
    const road = usable.find((item) => item.id === car.roadId);
    const span = driveSpan(road, list);
    car.distance += car.dir * CAR_SPEED * dt;
    if (car.distance >= span.to) {
      car.distance = span.to;
      car.dir = -1;
    } else if (car.distance <= span.from) {
      car.distance = span.from;
      car.dir = 1;
    }
  }

  const homes = (buildings ?? []).filter((building) => building.type === "house").slice(0, 1);
  const homeIds = new Set(homes.map((building) => building.id));
  life.people = life.people.filter((person) => homeIds.has(person.buildingId));
  for (const home of homes) {
    if (life.people.some((person) => person.buildingId === home.id)) {
      continue;
    }
    life.people.push({
      buildingId: home.id,
      along: 0,
      dir: 1,
      span: 44,
      color: COAT_COLORS[life.people.length % COAT_COLORS.length],
    });
  }
  for (const person of life.people) {
    const limit = person.span / 2;
    person.along += person.dir * PERSON_SPEED * dt;
    if (person.along >= limit) {
      person.along = limit;
      person.dir = -1;
    } else if (person.along <= -limit) {
      person.along = -limit;
      person.dir = 1;
    }
  }
}

export function carPoint(road, car) {
  const length = roadLength(road) || 1;
  const t = Math.max(0, Math.min(1, car.distance / length));
  return {
    x: road.start.x + (road.end.x - road.start.x) * t,
    y: road.start.y + (road.end.y - road.start.y) * t,
  };
}

export function personPoint(building, person) {
  return {
    x: building.center.x + person.along,
    y: building.center.y,
  };
}
