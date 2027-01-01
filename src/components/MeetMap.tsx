import { useCallback, useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { Circle, CircleMarker, MapContainer, Marker, Polygon, Polyline, Popup, TileLayer, Tooltip, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import type { MeetingPlan, SearchArea } from '../lib/geo'
import { formatDistance } from '../lib/geo'
import type { Participant } from '../lib/store'
import { CATEGORIES, type Place } from '../lib/places'
import { CATEGORY_COLORS, colorFor } from '../lib/colors'

interface Props {
  people: Participant[]
  plan: MeetingPlan | null
  /** The area actually searched (it may have been widened past plan.area). */
  area?: SearchArea | null
  /** Phone layout: one finger scrolls the page, two fingers move the map. */
  touchScroll?: boolean
  /** Full-screen map on phones: normal one-finger dragging. */
  expanded?: boolean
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
  html: '<div class="mid-pin"><div class="mid-dot"></div><span class="mid-label">Middle</span></div>',
  iconSize: [44, 44],
  iconAnchor: [22, 22],
  popupAnchor: [0, -14],
})

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Zooms to fit everyone (and the search circle) when the group or the area changes. */
function FitToGroup({ people, area }: { people: Participant[]; area: SearchArea | null | undefined }) {
  const map = useMap()
  const areaKey = area?.kind === 'circle' ? Math.round(area.radiusM) : (area?.kind ?? '')
  const key = people.map((p) => p.id).join(',') + '|' + areaKey
  useEffect(() => {
    if (people.length === 0) return
    const pts: L.LatLngExpression[] = people.map((p) => [p.lat, p.lng])
    if (area?.kind === 'circle' && people.length > 1) {
      const c = L.latLng(area.center.lat, area.center.lng).toBounds(area.radiusM * 2)
      pts.push(c.getNorthEast(), c.getSouthWest())
    }
    const bounds = L.latLngBounds(pts)
    const pad = map.getSize().x < 500 ? 28 : 60
    if (reducedMotion()) map.fitBounds(bounds, { padding: [pad, pad], maxZoom: 15 })
    else map.flyToBounds(bounds, { padding: [pad, pad], maxZoom: 15, duration: 0.8 })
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
    const zoom = Math.max(map.getZoom(), 16)
    if (reducedMotion()) map.setView([place.location.lat, place.location.lng], zoom)
    else map.flyTo([place.location.lat, place.location.lng], zoom, { duration: 0.6 })
    const t = window.setTimeout(() => markers.current?.get(place.id)?.openPopup(), 650)
    return () => window.clearTimeout(t)
  }, [place, map, markers])
  return null
}

/**
 * Phones: a map in the middle of a scrolling page must not trap the thumb.
 * One finger scrolls the page (with a hint), two fingers pan and pinch the map.
 * In the expanded full-screen view, one finger drags the map as usual.
 */
function TouchGestures({ touchScroll, expanded, onHint }: { touchScroll: boolean; expanded: boolean; onHint: () => void }) {
  const map = useMap()
  useEffect(() => {
    if (!touchScroll || expanded) {
      map.dragging.enable()
      return
    }
    map.dragging.disable()
    const el = map.getContainer()
    const onStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) map.dragging.enable()
    }
    const onMove = (e: TouchEvent) => {
      if (e.touches.length === 1) onHint()
    }
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) map.dragging.disable()
    }
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: true })
    el.addEventListener('touchend', onEnd, { passive: true })
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
    }
  }, [map, touchScroll, expanded, onHint])

  // The map's box changes size when it goes full screen or the layout shifts.
  useEffect(() => {
    // Keep the same spot in the centre when the map grows or shrinks.
    const t = window.setTimeout(() => map.invalidateSize({ pan: true }), 60)
    return () => window.clearTimeout(t)
  }, [map, expanded])
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    ro.observe(map.getContainer())
    return () => ro.disconnect()
  }, [map])
  return null
}

export function MeetMap({ people, plan, area: areaProp, touchScroll = false, expanded = false, places, selectedPlaceId, onSelectPlace }: Props) {
  const markers = useRef(new Map<string, L.CircleMarker>())
  const selected = places.find((p) => p.id === selectedPlaceId)
  const area = areaProp ?? plan?.area ?? null
  const [hint, setHint] = useState(false)
  const hintTimer = useRef<number | undefined>(undefined)
  const showHint = useCallback(() => {
    setHint(true)
    window.clearTimeout(hintTimer.current)
    hintTimer.current = window.setTimeout(() => setHint(false), 1400)
  }, [])

  return (
    <>
    <MapContainer className="map" center={[43.6532, -79.3832]} zoom={11} zoomControl={false} worldCopyJump>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <FitToGroup people={people} area={area} />
      <TouchGestures touchScroll={touchScroll} expanded={expanded} onHint={showHint} />
      <FocusPlace place={selected} markers={markers} />

      {area?.kind === 'polygon' && (
        <Polygon
          positions={area.ring.map((p) => [p.lat, p.lng])}
          pathOptions={{ color: '#1F1F1F', weight: 1.5, fillColor: '#1F1F1F', fillOpacity: 0.07, dashArray: '8 6' }}
        />
      )}
      {plan && area?.kind === 'circle' && plan.hull.length >= 3 && (
        <Polygon
          positions={plan.hull.map((p) => [p.lat, p.lng])}
          pathOptions={{ color: '#1F1F1F', weight: 1, fillOpacity: 0.03, dashArray: '3 7' }}
        />
      )}
      {area?.kind === 'circle' && people.length > 1 && (
        <Circle
          center={[area.center.lat, area.center.lng]}
          radius={area.radiusM}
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
              Open in Google Maps
            </a>
          </Popup>
        </Marker>
      )}
    </MapContainer>
    {hint && <div className="map-gesture-hint">Use two fingers to move the map</div>}
    </>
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
        {place.cuisine ?? cat.one}, {formatDistance(place.distanceM)} from the middle
      </div>
      {place.address && <div>{place.address}</div>}
      {place.openingHours && <div className="muted small">Hours: {place.openingHours}</div>}
      <div className="popup-links">
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${mapsQuery}`}
          target="_blank"
          rel="noreferrer"
        >
          Google Maps
        </a>
        {website && (
          <a href={website} target="_blank" rel="noreferrer">
            Website
          </a>
        )}
      </div>
    </div>
  )
}
