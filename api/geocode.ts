/**
 * GET /api/geocode?q=...&lat=..&lon=..&lang=..
 * Address autocomplete. Proxies Photon (photon.komoot.io), which only allows
 * browser requests from localhost, so the live site has to ask through here.
 */
const PHOTON = 'https://photon.komoot.io/api/'
const UA = 'Midwaze/1.0 (meet-in-the-middle web app; https://midway-gold.vercel.app)'

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const q = (url.searchParams.get('q') ?? '').trim()
  if (q.length < 3 || q.length > 200) return json({ features: [] })

  const params = new URLSearchParams({ q, limit: '6' })
  const lang = url.searchParams.get('lang')
  if (lang && ['en', 'de', 'fr'].includes(lang)) params.set('lang', lang)
  const lat = Number(url.searchParams.get('lat'))
  const lon = Number(url.searchParams.get('lon'))
  if (url.searchParams.has('lat') && url.searchParams.has('lon') && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    params.set('lat', lat.toFixed(4))
    params.set('lon', lon.toFixed(4))
  }

  try {
    const res = await fetch(`${PHOTON}?${params}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) })
    if (!res.ok) return json({ error: `Address search failed (${res.status})` }, 502)
    return new Response(await res.text(), {
      headers: {
        'content-type': 'application/json',
        // The same search returns the same answer, so let Vercel's CDN reuse it.
        'cache-control': 'public, s-maxage=86400, stale-while-revalidate=604800',
      },
    })
  } catch {
    return json({ error: 'Address search is not responding' }, 504)
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}
