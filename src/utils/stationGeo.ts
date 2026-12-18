import type { TideStation } from '../data/stations';

export interface GeoCoords {
  lat: number;
  lon: number;
  accuracyMeters?: number;
}

export interface StationDistance {
  station: TideStation;
  distanceKm: number;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance between two WGS-84 coordinates in kilometers.
 */
export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c;
}

/**
 * Return all stations sorted ascending by distance from the given coordinate.
 */
export function rankStationsByDistance(
  lat: number,
  lon: number,
  stations: readonly TideStation[]
): StationDistance[] {
  return stations
    .map((station) => ({
      station,
      distanceKm: haversineDistanceKm(lat, lon, station.lat, station.lon),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

/**
 * Find the closest station to the given device coordinate.
 */
export function findNearestStation(
  lat: number,
  lon: number,
  stations: readonly TideStation[]
): StationDistance | null {
  if (stations.length === 0) return null;
  let best: StationDistance | null = null;
  for (const station of stations) {
    const distanceKm = haversineDistanceKm(lat, lon, station.lat, station.lon);
    if (!best || distanceKm < best.distanceKm) {
      best = { station, distanceKm };
    }
  }
  return best;
}

/**
 * Format distance cleanly in Vietnamese UI (meters under 1 km, 1 decimal under 10 km, rounded integer above).
 */
export function formatDistanceKm(distanceKm: number): string {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return '—';
  if (distanceKm < 1) {
    const meters = Math.max(10, Math.round((distanceKm * 1000) / 10) * 10);
    return `${meters} m`;
  }
  if (distanceKm < 10) {
    return `${distanceKm.toFixed(1)} km`;
  }
  return `${Math.round(distanceKm)} km`;
}
