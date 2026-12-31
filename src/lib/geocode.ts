import type { LatLng } from './geo'

/**
 * Address autocomplete through Photon (photon.komoot.io): free, no key,
 * built on OpenStreetMap and meant for search-as-you-type. Photon only accepts
 * browser requests from localhost, so the app asks through its own
 * /api/geocode and /api/reverse functions (see the api/ folder).
 */

export interface AddressSuggestion {
  id: string
  title: string // first line, e.g. "123 King St W"
  subtitle: string // second line, e.g. "Toronto, Ontario, Canada"
  label: string // full one-line address
  location: LatLng
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] }
  properties: {
    osm_type?: string
    osm_id?: number
    name?: string
    housenumber?: string
    street?: string
    district?: string
    locality?: string
    city?: string
    county?: string
    state?: string
    postcode?: string
    country?: string
  }
}

function toSuggestion(f: PhotonFeature): AddressSuggestion {
  const p = f.properties
  const streetLine = [p.housenumber, p.street].filter(Boolean).join(' ')
  const title = p.name && p.name !== streetLine ? p.name : streetLine || p.city || p.state || p.country || 'Unknown place'
  const rest = [
    p.name && streetLine && p.name !== streetLine ? streetLine : undefined,
    p.district ?? p.locality,
    p.city && p.city !== title ? p.city : undefined,
    p.state && p.state !== title ? p.state : undefined,
    p.country && p.country !== title ? p.country : undefined,
  ].filter(Boolean) as string[]
  const subtitle = [...new Set(rest)].join(', ')
  const [lng, lat] = f.geometry.coordinates
  return {
    id: `${p.osm_type ?? 'x'}${p.osm_id ?? `${lat},${lng}`}`,
    title,
    subtitle,
    label: subtitle ? `${title}, ${subtitle}` : title,
    location: { lat, lng },
  }
}

export async function searchAddresses(
  query: string,
  opts: { near?: LatLng; signal?: AbortSignal } = {},
): Promise<AddressSuggestion[]> {
  const q = query.trim()
  if (q.length < 3) return []
  const params = new URLSearchParams({ q, limit: '6' })
  const lang = navigator.language?.slice(0, 2)
  if (lang && ['en', 'de', 'fr'].includes(lang)) params.set('lang', lang)
  if (opts.near) {
    params.set('lat', opts.near.lat.toFixed(4))
    params.set('lon', opts.near.lng.toFixed(4))
  }
  const res = await fetch(`/api/geocode?${params}`, { signal: opts.signal })
  if (!res.ok) throw new Error('Address search is not working right now. Try again in a moment.')
  const data = (await res.json()) as { features: PhotonFeature[] }
  const seen = new Set<string>()
  return data.features.map(toSuggestion).filter((s) => {
    if (seen.has(s.label)) return false
    seen.add(s.label)
    return true
  })
}

export async function reverseGeocode(at: LatLng): Promise<AddressSuggestion | null> {
  const params = new URLSearchParams({ lat: String(at.lat), lon: String(at.lng) })
  const res = await fetch(`/api/reverse?${params}`)
  if (!res.ok) return null
  const data = (await res.json()) as { features: PhotonFeature[] }
  const first = data.features[0]
  return first ? { ...toSuggestion(first), location: at } : null
}
