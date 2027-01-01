import { useEffect } from 'react'
import { useMap } from 'react-leaflet'

/** Drops Leaflet's own "Leaflet" link and flag, keeping only the OpenStreetMap
 *  credit that the tile server's terms require. */
export function MapCredit() {
  const map = useMap()
  useEffect(() => {
    map.attributionControl?.setPrefix(false)
  }, [map])
  return null
}
