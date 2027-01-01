import { distanceMeters, type LatLng } from './geo'
import type { Place } from './places'

export type SortMode = 'best' | 'closest'

export interface RankedPlace extends Place {
  /** The longest straight-line trip anyone in the group would make to get here. */
  worstTripM: number
}

/**
 * Orders places for a group.
 * - best: fairest first (the friend with the longest trip has the shortest one),
 *   nudged by how well the place is documented: listed hours, a website, a
 *   cuisine, a Wikipedia/Wikidata entry. A well-known spot can beat a bare
 *   listing that's a little closer, but never one that's much closer.
 * - closest: nearest to the midway.
 */
export function rankPlaces(places: Place[], people: LatLng[], mode: SortMode): RankedPlace[] {
  const ranked = places.map((p) => ({
    ...p,
    worstTripM: people.length ? Math.max(...people.map((q) => distanceMeters(q, p.location))) : p.distanceM,
  }))
  if (mode === 'closest') return ranked.sort((a, b) => a.distanceM - b.distanceM)
  // Up to 15% off the worst trip for the best-documented places.
  const effective = (p: RankedPlace) => p.worstTripM * (1 - 0.15 * p.quality)
  return ranked.sort((a, b) => effective(a) - effective(b) || a.distanceM - b.distanceM)
}
