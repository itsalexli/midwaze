import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { MapCredit } from './MapCredit'
import { MapContainer, Marker, Polyline, TileLayer, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { geometricMedian } from '../lib/geo'
import { colorFor } from '../lib/colors'
import { midpointIcon, personIcon } from '../lib/mapIcons'

// Three friends across Toronto, and the fair middle between them.
const FRIENDS = [
  { name: 'Ana', lat: 43.6547, lng: -79.4007 }, // Kensington Market
  { name: 'Ben', lat: 43.6503, lng: -79.3596 }, // Distillery District
  { name: 'Cai', lat: 43.6708, lng: -79.3899 }, // Yorkville
]
const MIDDLE = geometricMedian(FRIENDS)
// Blue, black and amber, so the red stays with the middle.
const COLORS = [colorFor(2), colorFor(1), colorFor(3)]

function Fit() {
  const map = useMap()
  useEffect(() => {
    const fit = () =>
      map.fitBounds(L.latLngBounds(FRIENDS.map((f) => [f.lat, f.lng])), { paddingTopLeft: [40, 64], paddingBottomRight: [40, 28], animate: false })
    fit()
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ pan: false })
      fit()
    })
    ro.observe(map.getContainer())
    return () => ro.disconnect()
  }, [map])
  return null
}

/**
 * Plays once when the strip scrolls into view: friends' pins drop in, their
 * lines draw toward the middle, then Midway pops in. Skipped when the visitor
 * prefers reduced motion.
 */
/** When the landing page's top-to-bottom load-in has brought this strip on screen. */
const ENTER_DONE_MS = 1250

function useRevealOnce() {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'still' | 'waiting' | 'play'>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'still' : 'waiting',
  )
  useEffect(() => {
    const el = ref.current
    if (state !== 'waiting' || !el) return
    const mounted = performance.now()
    let timer = 0
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect()
          // On first load, wait for the page's own load-in to bring the strip on screen.
          timer = window.setTimeout(
            () => {
              // Lines draw by dash offset; pathLength=1 makes that work at any length.
              el.querySelectorAll('path.draw-line').forEach((p) => p.setAttribute('pathLength', '1'))
              setState('play')
            },
            Math.max(0, ENTER_DONE_MS - (performance.now() - mounted)),
          )
        }
      },
      { threshold: 0.45 },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      clearTimeout(timer)
    }
  }, [state])
  return { ref, className: state === 'still' ? '' : state === 'waiting' ? 'reveal' : 'reveal play' }
}

/** A strip of a real street map at the foot of the landing page. */
export function LandingMap() {
  const reveal = useRevealOnce()
  return (
    <div
      ref={reveal.ref}
      className={`hero-visual enter ${reveal.className}`}
      style={{ '--i': 4 } as React.CSSProperties}
      aria-hidden="true"
    >
      <MapContainer
        className="map"
        center={[MIDDLE.lat, MIDDLE.lng]}
        zoom={12}
        zoomSnap={0.5}
        zoomControl={false}
        dragging={false}
        scrollWheelZoom={false}
        doubleClickZoom={false}
        touchZoom={false}
        boxZoom={false}
        keyboard={false}
      >
        <MapCredit />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Fit />
        {FRIENDS.map((f, i) => (
          <Polyline
            key={`l${f.name}`}
            positions={[
              [f.lat, f.lng],
              [MIDDLE.lat, MIDDLE.lng],
            ]}
            // className must be a prop: react-leaflet only applies pathOptions as
            // styles after creation, which never sets the SVG class.
            className="draw-line"
            interactive={false}
            pathOptions={{ color: COLORS[i], weight: 2.5, opacity: 0.95 }}
          />
        ))}
        {FRIENDS.map((f, i) => (
          <Marker key={f.name} position={[f.lat, f.lng]} icon={personIcon(f.name, COLORS[i])} interactive={false} />
        ))}
        <Marker position={[MIDDLE.lat, MIDDLE.lng]} icon={midpointIcon} interactive={false} zIndexOffset={1000} />
      </MapContainer>
    </div>
  )
}
