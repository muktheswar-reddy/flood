import type {
  Coordinates,
  RoadClosure,
  WeatherHazardFeed,
} from "@/schemas/logistics";

const EARTH_RADIUS_KM = 6371;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes great-circle distance in kilometers between two coordinates.
 */
export function haversineKm(a: Coordinates, b: Coordinates): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);

  const h =
    sinLat * sinLat +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Determines whether a coordinate lies inside a closed polygon via ray casting.
 * Mirrors google.maps.geometry.poly.containsLocation for deterministic server/fallback checks.
 */
export function isPointInPolygon(
  point: Coordinates,
  polygon: readonly Coordinates[],
): boolean {
  if (polygon.length < 3) {
    return false;
  }

  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const pi = polygon[i];
    const pj = polygon[j];
    if (!pi || !pj) {
      continue;
    }

    const intersect =
      pi.lng > point.lng !== pj.lng > point.lng &&
      point.lat <
        ((pj.lat - pi.lat) * (point.lng - pi.lng)) /
          (pj.lng - pi.lng || 1e-12) +
          pi.lat;
    if (intersect) {
      inside = !inside;
    }
  }

  return inside;
}

function orientation(p: Coordinates, q: Coordinates, r: Coordinates): number {
  const val = (q.lng - p.lng) * (r.lat - q.lat) - (q.lat - p.lat) * (r.lng - q.lng);
  if (Math.abs(val) < 1e-10) {
    return 0;
  }
  return val > 0 ? 1 : 2;
}

function onSegment(p: Coordinates, q: Coordinates, r: Coordinates): boolean {
  return (
    q.lat <= Math.max(p.lat, r.lat) + 1e-10 &&
    q.lat >= Math.min(p.lat, r.lat) - 1e-10 &&
    q.lng <= Math.max(p.lng, r.lng) + 1e-10 &&
    q.lng >= Math.min(p.lng, r.lng) - 1e-10
  );
}

function segmentsIntersect(
  p1: Coordinates,
  q1: Coordinates,
  p2: Coordinates,
  q2: Coordinates,
): boolean {
  const o1 = orientation(p1, q1, p2);
  const o2 = orientation(p1, q1, q2);
  const o3 = orientation(p2, q2, p1);
  const o4 = orientation(p2, q2, q1);

  if (o1 !== o2 && o3 !== o4) {
    return true;
  }
  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, q2, q1)) return true;
  if (o3 === 0 && onSegment(p2, p1, q2)) return true;
  if (o4 === 0 && onSegment(p2, q1, q2)) return true;
  return false;
}

/**
 * Checks whether a line segment crosses or enters a hazard polygon.
 */
export function doesSegmentIntersectPolygon(
  start: Coordinates,
  end: Coordinates,
  polygon: readonly Coordinates[],
): boolean {
  if (polygon.length < 3) {
    return false;
  }
  if (isPointInPolygon(start, polygon) || isPointInPolygon(end, polygon)) {
    return true;
  }

  const samples = 8;
  for (let s = 1; s < samples; s++) {
    const t = s / samples;
    const probe: Coordinates = {
      lat: start.lat + (end.lat - start.lat) * t,
      lng: start.lng + (end.lng - start.lng) * t,
    };
    if (isPointInPolygon(probe, polygon)) {
      return true;
    }
  }

  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    if (a && b && segmentsIntersect(start, end, a, b)) {
      return true;
    }
  }

  return false;
}

function distancePointToSegmentKm(
  point: Coordinates,
  segStart: Coordinates,
  segEnd: Coordinates,
): number {
  const steps = 10;
  let minKm = Number.POSITIVE_INFINITY;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const candidate: Coordinates = {
      lat: segStart.lat + (segEnd.lat - segStart.lat) * t,
      lng: segStart.lng + (segEnd.lng - segStart.lng) * t,
    };
    const dist = haversineKm(point, candidate);
    if (dist < minKm) {
      minKm = dist;
    }
  }
  return minKm;
}

function polylineIntersectsHazards(
  waypoints: readonly Coordinates[],
  hazards: readonly WeatherHazardFeed[],
  closures: readonly RoadClosure[],
): {
  intersects: boolean;
  hitHazardIds: string[];
  hitHazardTitles: string[];
  hitClosures: string[];
} {
  const hitHazardIds = new Set<string>();
  const hitHazardTitles = new Set<string>();
  const hitClosures = new Set<string>();

  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    if (!a || !b) continue;

    for (const hazard of hazards) {
      if (doesSegmentIntersectPolygon(a, b, hazard.polygon)) {
        hitHazardIds.add(hazard.id);
        hitHazardTitles.add(hazard.title);
      }
    }

    for (const closure of closures) {
      if (distancePointToSegmentKm(closure.coordinates, a, b) <= 1.8) {
        hitClosures.add(closure.name);
      }
    }
  }

  return {
    intersects: hitHazardIds.size > 0 || hitClosures.size > 0,
    hitHazardIds: [...hitHazardIds],
    hitHazardTitles: [...hitHazardTitles],
    hitClosures: [...hitClosures],
  };
}

export interface RouteCalculationResult {
  intersectsHazard: boolean;
  avoidedHazardIds: string[];
  avoidedHazardTitles: string[];
  avoidedClosures: string[];
  directRoute: Coordinates[];
  detourRoute: Coordinates[];
  directDistanceKm: number;
  detourDistanceKm: number;
  detourExtraKm: number;
  etaMinutes: number;
}

/**
 * Computes a practical detour route avoiding flood/wildfire polygons and road closures.
 */
export function computeSafeDetourRoute(
  origin: Coordinates,
  destination: Coordinates,
  hazards: readonly WeatherHazardFeed[],
  roadClosures: readonly RoadClosure[],
): RouteCalculationResult {
  const directRoute: Coordinates[] = [origin, destination];
  const directDistanceKm = Math.round(haversineKm(origin, destination) * 10) / 10;

  const directCheck = polylineIntersectsHazards(
    directRoute,
    hazards,
    roadClosures,
  );

  if (!directCheck.intersects) {
    const etaMinutes = Math.max(12, Math.round((directDistanceKm / 58) * 60));
    return {
      intersectsHazard: false,
      avoidedHazardIds: [],
      avoidedHazardTitles: [],
      avoidedClosures: [],
      directRoute,
      detourRoute: directRoute,
      directDistanceKm,
      detourDistanceKm: directDistanceKm,
      detourExtraKm: 0,
      etaMinutes,
    };
  }

  // Generate candidate lateral bypass arcs around intersecting hazard zones
  const dLat = destination.lat - origin.lat;
  const dLng = destination.lng - origin.lng;
  const len = Math.hypot(dLat, dLng) || 0.01;
  const perpLat = -dLng / len;
  const perpLng = dLat / len;

  const offsets = [0.09, -0.09, 0.16, -0.16, 0.24, -0.24, 0.34, -0.34];
  let bestRoute: Coordinates[] | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const offset of offsets) {
    const wp1: Coordinates = {
      lat: Number((origin.lat + dLat * 0.33 + perpLat * offset).toFixed(5)),
      lng: Number((origin.lng + dLng * 0.33 + perpLng * offset).toFixed(5)),
    };
    const wp2: Coordinates = {
      lat: Number((origin.lat + dLat * 0.67 + perpLat * offset).toFixed(5)),
      lng: Number((origin.lng + dLng * 0.67 + perpLng * offset).toFixed(5)),
    };
    const candidate = [origin, wp1, wp2, destination];
    const check = polylineIntersectsHazards(candidate, hazards, roadClosures);
    if (!check.intersects) {
      const totalDist =
        haversineKm(origin, wp1) +
        haversineKm(wp1, wp2) +
        haversineKm(wp2, destination);
      if (totalDist < bestDistance) {
        bestDistance = totalDist;
        bestRoute = candidate;
      }
    }
  }

  const chosenRoute: Coordinates[] = bestRoute ?? [
    origin,
    {
      lat: Number((origin.lat + dLat * 0.5 + perpLat * 0.38).toFixed(5)),
      lng: Number((origin.lng + dLng * 0.5 + perpLng * 0.38).toFixed(5)),
    },
    destination,
  ];

  let detourDistanceKm = 0;
  for (let i = 0; i < chosenRoute.length - 1; i++) {
    const a = chosenRoute[i];
    const b = chosenRoute[i + 1];
    if (a && b) {
      detourDistanceKm += haversineKm(a, b);
    }
  }
  detourDistanceKm = Math.round(detourDistanceKm * 10) / 10;
  const detourExtraKm = Math.max(
    0,
    Math.round((detourDistanceKm - directDistanceKm) * 10) / 10,
  );
  const etaMinutes = Math.max(15, Math.round((detourDistanceKm / 50) * 60));

  return {
    intersectsHazard: true,
    avoidedHazardIds: directCheck.hitHazardIds,
    avoidedHazardTitles: directCheck.hitHazardTitles,
    avoidedClosures: directCheck.hitClosures,
    directRoute,
    detourRoute: chosenRoute,
    directDistanceKm,
    detourDistanceKm,
    detourExtraKm,
    etaMinutes,
  };
}
