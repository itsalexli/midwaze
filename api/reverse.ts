/**
 * GET /api/reverse?lat=..&lon=..
 * Turns "Use my location" coordinates into an address, through Photon.
 */
const PHOTON = 'https://photon.komoot.io/reverse'
const UA = 'Midwaze/1.0 (meet-in-the-middle web app; https://midway-gold.vercel.app)'

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const lat = Number(url.searchParams.get('lat'))
  const lon = Number(url.searchParams.get('lon'))
  if (!url.searchParams.has('lat') || !url.searchParams.has('lon') || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return json({ error: 'lat and lon are required' }, 400)
  }
  const params = new URLSearchParams({ lat: lat.toFixed(5), lon: lon.toFixed(5), limit: '1' })
  try {
    const res = await fetch(`${PHOTON}?${params}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) })
    if (!res.ok) return json({ error: `Reverse lookup failed (${res.status})` }, 502)
    return new Response(await res.text(), {
      headers: { 'content-type': 'application/json', 'cache-control': 'public, s-maxage=86400' },
    })
  } catch {
    return json({ error: 'Reverse lookup is not responding' }, 504)
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}
