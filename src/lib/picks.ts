import { distanceMeters, type LatLng } from './geo'
import type { Place } from './places'
import type { AddressSuggestion } from './geocode'
import type { Participant, PickedPlace, Vote } from './store'

export interface Pick {
  id: string
  place: PickedPlace
  /** Who voted for it, in the order they voted. */
  voters: string[]
}

/** What to save about a place when someone votes for it. */
export function toPicked(p: Place): PickedPlace {
  return {
    name: p.name,
    lat: p.location.lat,
    lng: p.location.lng,
    category: p.category,
    ...(p.kind ? { kind: p.kind } : {}),
    ...(p.address ? { address: p.address } : {}),
  }
}

/** The shortlist: every place with a vote from someone still in the meetup, most votes first. */
export function shortlist(votes: Vote[], people: Participant[]): Pick[] {
  const here = new Set(people.map((p) => p.id))
  const byPlace = new Map<string, Pick>()
  for (const v of votes) {
    if (!here.has(v.participant_id)) continue
    const pick = byPlace.get(v.place_id) ?? { id: v.place_id, place: v.place, voters: [] }
    if (!pick.voters.includes(v.participant_id)) pick.voters.push(v.participant_id)
    byPlace.set(v.place_id, pick)
  }
  // Map keeps first-vote order, and sort is stable, so ties stay in the order they were picked.
  return [...byPlace.values()].sort((a, b) => b.voters.length - a.voters.length)
}

const CATEGORIES = new Set(['restaurant', 'cafe', 'fun', 'custom'])

/** A picked place as a Place, for when it isn't in the current search results. */
export function pickToPlace(pick: Pick, midpoint: LatLng): Place {
  const location = { lat: pick.place.lat, lng: pick.place.lng }
  return {
    id: pick.id,
    name: pick.place.name,
    category: (CATEGORIES.has(pick.place.category) ? pick.place.category : 'custom') as Place['category'],
    location,
    distanceM: distanceMeters(midpoint, location),
    address: pick.place.address,
    kind: pick.place.kind ?? 'Place',
    osmUrl: '',
    quality: 0,
  }
}

/** A place found with the search box. The id comes from where it is, so everyone gets the same one. */
export function customPlace(s: AddressSuggestion, midpoint: LatLng): Place {
  return {
    id: `custom:${s.location.lat.toFixed(5)},${s.location.lng.toFixed(5)}`,
    name: s.title,
    category: 'custom',
    location: s.location,
    distanceM: distanceMeters(midpoint, s.location),
    address: s.subtitle || undefined,
    kind: 'Searched place',
    osmUrl: '',
    quality: 0,
  }
}
