import type { TideStation } from '../data/stations';

/**
 * Toggle a station in the favorites list.
 * Newly starred stations are prepended to the front so they immediately jump
 * to the top of the "Trạm ưa thích" section (right below nearest stations).
 */
export function toggleFavoriteStationId(favoriteIds: string[], stationId: string): string[] {
  if (favoriteIds.includes(stationId)) {
    return favoriteIds.filter((id) => id !== stationId);
  }
  return [stationId, ...favoriteIds];
}

/**
 * Validate and deduplicate favorite IDs restored from localStorage while preserving order.
 */
export function sanitizeStoredFavorites(
  rawList: unknown,
  validStationIds: ReadonlySet<string>
): string[] | null {
  if (!Array.isArray(rawList)) return null;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of rawList) {
    if (typeof item === 'string' && validStationIds.has(item) && !seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

/**
 * Partition filtered stations into:
 * 1) favoriteStations — ordered by their priority in `favoriteIds`
 * 2) remainingStations — all other stations for standard regional grouping
 */
export function partitionSidebarStations(
  filteredStations: TideStation[],
  favoriteIds: string[]
): { favoriteStations: TideStation[]; remainingStations: TideStation[] } {
  const rankMap = new Map<string, number>();
  favoriteIds.forEach((id, idx) => {
    if (!rankMap.has(id)) {
      rankMap.set(id, idx);
    }
  });

  const favoriteStations: TideStation[] = [];
  const remainingStations: TideStation[] = [];

  for (const station of filteredStations) {
    if (rankMap.has(station.id)) {
      favoriteStations.push(station);
    } else {
      remainingStations.push(station);
    }
  }

  favoriteStations.sort((a, b) => (rankMap.get(a.id) ?? 0) - (rankMap.get(b.id) ?? 0));

  return { favoriteStations, remainingStations };
}
