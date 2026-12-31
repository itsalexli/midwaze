import { useEffect, useRef } from 'react'
import L from 'leaflet'
import { Circle, CircleMarker, MapContainer, Marker, Polygon, Polyline, Popup, TileLayer, Tooltip, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import type { MeetingPlan } from '../lib/geo'
import { formatDistance } from '../lib/geo'
import type { Participant } from '../lib/store'
import { CATEGORIES, type Place } from '../lib/places'
import { CATEGORY_COLORS, colorFor } from '../lib/colors'

interface Props {
  people: Participant[]
  plan: MeetingPlan | null
  places: Place[]
  selectedPlaceId: string | null
  onSelectPlace: (id: string | null) => void
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function personIcon(name: string, color: string) {
  const initial = escapeHtml((name.trim()[0] ?? '?').toUpperCase())
  return L.divIcon({
    className: 'pin-wrap',
    html: `<div class="pin" style="--c:${color}"><span>${initial}</span></div>`,
    iconSize: [30, 42],
    iconAnchor: [15, 42],
    popupAnchor: [0, -40],
  })
}

const midpointIcon = L.divIcon({
  className: 'pin-wrap',
  html: '<div class="mid-pin"><div class="mid-pulse"></div><div class="mid-dot"></div><span class="mid-label">Middle</span></div>',
  iconSize: [44, 44],
  iconAnchor: [22, 22],
  popupAnchor: [0, -14],
})

/** Zooms to fit everyone whenever the group changes. */
function FitToGroup({ people, plan }: { people: Participant[]; plan: MeetingPlan | null }) {
  const map = useMap()
  const key = people.map((p) => p.id).join(',')
  useEffect(() => {
    if (people.length === 0) return
    const pts: L.LatLngExpression[] = people.map((p) => [p.lat, p.lng])
    if (plan?.area.kind === 'circle') {
      const c = L.latLng(plan.area.center.lat, plan.area.center.lng).toBounds(plan.area.radiusM * 2)
      pts.push(c.getNorthEast(), c.getSouthWest())
    }
    const bounds = L.latLngBounds(pts)
    map.flyToBounds(bounds, { padding: [60, 60], maxZoom: 15, duration: 0.8 })
    // Only refit when people join or leave, not on every re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map])
  return null
}

/** Pans to a place picked from the list and opens its popup. */
function FocusPlace({ place, markers }: { place: Place | undefined; markers: React.RefObject<Map<string, L.CircleMarker>> }) {
  const map = useMap()
  useEffect(() => {
    if (!place) return
    map.flyTo([place.location.lat, place.location.lng], Math.max(map.getZoom(), 16), { duration: 0.6 })
    const t = window.setTimeout(() => markers.current?.get(place.id)?.openPopup(), 650)
    return () => window.clearTimeout(t)
  }, [place, map, markers])
  return null
}

export function MeetMap({ people, plan, places, selectedPlaceId, onSelectPlace }: Props) {
  const markers = useRef(new Map<string, L.CircleMarker>())
  const selected = places.find((p) => p.id === selectedPlaceId)

  return (
    <MapContainer className="map" center={[43.6532, -79.3832]} zoom={11} zoomControl={false} worldCopyJump>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <FitToGroup people={people} plan={plan} />
      <FocusPlace place={selected} markers={markers} />

      {plan && plan.area.kind === 'polygon' && (
        <Polygon
          positions={plan.area.ring.map((p) => [p.lat, p.lng])}
          pathOptions={{ color: '#1F1F1F', weight: 1.5, fillColor: '#1F1F1F', fillOpacity: 0.07, dashArray: '8 6' }}
        />
      )}
      {plan && plan.area.kind === 'circle' && plan.hull.length >= 3 && (
        <Polygon
          positions={plan.hull.map((p) => [p.lat, p.lng])}
          pathOptions={{ color: '#1F1F1F', weight: 1, fillOpacity: 0.03, dashArray: '3 7' }}
        />
      )}
      {plan && plan.area.kind === 'circle' && people.length > 1 && (
        <Circle
          center={[plan.area.center.lat, plan.area.center.lng]}
          radius={plan.area.radiusM}
          pathOptions={{ color: '#1F1F1F', weight: 1.5, fillColor: '#1F1F1F', fillOpacity: 0.07, dashArray: '8 6' }}
        />
      )}

      {plan &&
        people.length > 1 &&
        people.map((p, i) => (
          <Polyline
            key={`line-${p.id}`}
            positions={[
              [p.lat, p.lng],
              [plan.midpoint.lat, plan.midpoint.lng],
            ]}
            pathOptions={{ color: colorFor(i), weight: 2.5, opacity: 0.95 }}
          >
            <Tooltip sticky>
              {p.name}: {formatDistance(plan.distances[i])} to the middle
            </Tooltip>
          </Polyline>
        ))}

      {places.map((pl) => (
        <CircleMarker
          key={pl.id}
          center={[pl.location.lat, pl.location.lng]}
          radius={pl.id === selectedPlaceId ? 9 : 5.5}
          pathOptions={{
            color: pl.id === selectedPlaceId ? '#E43424' : '#fff',
            weight: pl.id === selectedPlaceId ? 3 : 1.5,
            fillColor: CATEGORY_COLORS[pl.category],
            fillOpacity: 1,
          }}
          ref={(m) => {
            if (m) markers.current.set(pl.id, m)
            else markers.current.delete(pl.id)
          }}
          eventHandlers={{ click: () => onSelectPlace(pl.id), popupclose: () => onSelectPlace(null) }}
        >
          <Popup>
            <PlacePopup place={pl} />
          </Popup>
        </CircleMarker>
      ))}

      {people.map((p, i) => (
        <Marker key={p.id} position={[p.lat, p.lng]} icon={personIcon(p.name, colorFor(i))} zIndexOffset={500}>
          <Popup>
            <strong>{p.name}</strong>
            <br />
            {p.label}
            {plan && people.length > 1 && (
              <>
                <br />
                <span className="muted">{formatDistance(plan.distances[i])} from the middle</span>
              </>
            )}
          </Popup>
        </Marker>
      ))}

      {plan && people.length > 1 && (
        <Marker position={[plan.midpoint.lat, plan.midpoint.lng]} icon={midpointIcon} zIndexOffset={1000}>
          <Popup>
            <strong>The middle</strong>
            <br />
            <span className="muted">The spot with the least total distance for everyone</span>
            <br />
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${plan.midpoint.lat},${plan.midpoint.lng}`}
              target="_blank"
              rel="noreferrer"
            >
              Open in Google Maps ↗
            </a>
          </Popup>
        </Marker>
      )}
    </MapContainer>
  )
}

function PlacePopup({ place }: { place: Place }) {
  const cat = CATEGORIES.find((c) => c.id === place.category)!
  const mapsQuery = encodeURIComponent(
    place.address ? `${place.name}, ${place.address}` : `${place.location.lat},${place.location.lng}`,
  )
  const website = place.website && !/^https?:\/\//.test(place.website) ? `https://${place.website}` : place.website
  return (
    <div className="place-popup">
      <strong>{place.name}</strong>
      <div className="muted">
        {place.cuisine ?? cat.one} · {formatDistance(place.distanceM)} from the middle
      </div>
      {place.address && <div>{place.address}</div>}
      {place.openingHours && <div className="muted small">🕒 {place.openingHours}</div>}
      <div className="popup-links">
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${mapsQuery}`}
          target="_blank"
          rel="noreferrer"
        >
          Google Maps ↗
        </a>
        {website && (
          <a href={website} target="_blank" rel="noreferrer">
            Website ↗
          </a>
        )}
      </div>
    </div>
  )
}
