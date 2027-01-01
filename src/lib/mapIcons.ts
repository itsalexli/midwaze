import L from 'leaflet'

/** Map markers shared by the meetup map and the landing page strip. */
const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function personIcon(name: string, color: string) {
  const initial = escapeHtml((name.trim()[0] ?? '?').toUpperCase())
  return L.divIcon({
    className: 'pin-wrap',
    html: `<div class="pin" style="--c:${color}"><span>${initial}</span></div>`,
    iconSize: [30, 42],
    iconAnchor: [15, 42],
    popupAnchor: [0, -40],
  })
}

export const midpointIcon = L.divIcon({
  className: 'pin-wrap',
  html: '<div class="mid-pin"><div class="mid-dot"></div><span class="mid-label">Midway</span></div>',
  iconSize: [44, 44],
  iconAnchor: [22, 22],
  popupAnchor: [0, -14],
})

