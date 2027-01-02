# Midwaze

Meet in the middle. Everyone adds their address, Midwaze connects the dots, finds the
fairest meeting point and lists the restaurants, cafés and things to do in the area
between you.

## How it works

1. Someone starts a meetup and gets a link (`/?s=<id>`).
2. Each friend opens the link and adds a name plus an address. Autocomplete works like
   Google Maps', and "Use my location" fills it in from the phone's GPS.
3. The map draws a pin for each person, a line from each person to the middle, and
   the shape that connects everyone.
4. **The middle** is the *geometric median*: the point with the least total
   straight-line distance to everyone, worked out on the globe, so it's right even
   for friends on different continents. Unlike a plain average, one friend who lives far
   away can't drag it away from the rest of the group.
5. **Places** are searched inside that area:
   - 3+ people: inside the shape (polygon) connecting everyone.
   - 2 people, or everyone roughly in a line: a circle around the middle (two points
     make a line, not a shape).
   - A very large shape (over 120 km²): a 3 km circle around the middle, so the search
     stays fast.
   - You can also pick "within 500 m / 1 / 2 / 5 km of the middle" yourself.
6. Changes show up live for everyone in the meetup.

## Design

Styled after the Modernism template: one grotesk typeface (Helvetica / Arial) at
regular weight, big uppercase headlines with tight tracking, charcoal `#343434` and
concrete `#E7E7E7` planes, hairline rules, square corners, a greyscale map, and signal
red `#E43424` for tilted "sticker" labels and the meeting point.

## Stack

| Part | What | Cost |
| --- | --- | --- |
| Frontend | React + TypeScript + Vite | |
| Backend | Vercel serverless functions in `api/` (Node) | free tier |
| Map | Leaflet with OpenStreetMap tiles | free, no key |
| Address autocomplete | [Photon](https://photon.komoot.io) via `api/geocode.ts` and `api/reverse.ts` | free, no key |
| Places | [Overpass API](https://overpass-api.de) via `api/places.ts` | free, no key |
| Database + live sync | Supabase (Postgres + Realtime) | free tier |
| Hosting | Vercel | free tier |

The browser can't call Photon or Overpass directly from a real website. Photon only
allows browser requests from `localhost`, and Overpass wants a proper app
identifier. So the three small functions in `api/` make those calls server-side.
`api/places.ts` builds the query from a validated area and categories, asks several
public Overpass servers at once and uses the first answer, and lets Vercel's CDN
cache results for an hour. `npm run dev` serves the same functions locally (see
`vite.config.ts`).

## Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:5173. With no Supabase keys the app runs in **demo mode**:
meetups are saved in your browser only, and other tabs on the same computer stay in
sync. Everything else (map, autocomplete, places) works fully.

```bash
npm test        # unit tests for the midpoint / shape maths
npm run build   # type-check and production build
```

## Turn on shared links (Supabase)

1. Create a free project at https://supabase.com/dashboard.
2. Open **SQL Editor → New query**, paste the whole of
   [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
3. Go to **Project Settings → API** and copy the **Project URL** and the
   **anon public** key.
4. Copy `.env.example` to `.env.local` and fill them in:
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...
   ```
5. Restart `npm run dev`. The yellow demo-mode note disappears, and links now work
   across devices.

### Security model

- The tables have row level security on and **no** policies, so the public anon key
  can't read or list them directly.
- The browser can only call four functions (`create_session`, `get_session`,
  `add_participant`, `remove_participant`), and each one needs the meetup's id (a
  random UUID). **Knowing the link is the access.** Anyone with the link can see and
  edit that meetup's addresses, and no one without it can.
- Limits: 20 people per meetup, 40-character names, 300-character addresses.
- Live updates use a Realtime *broadcast* channel per meetup (a "something changed,
  reload" ping, with no address data in it), plus a 20-second refresh as a backup.
- Optional: the bottom of `schema.sql` shows how to auto-delete meetups older than
  30 days.

## Deploy to Vercel

1. Push this folder to a GitHub repo.
2. At https://vercel.com/new, import the repo. Vercel detects Vite, and `vercel.json`
   already sets the build.
3. Under **Environment Variables**, add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY`.
4. Deploy. Your link will look like `https://midway-xxxx.vercel.app`.

Or from this folder with the CLI (already linked to the `midway` project):

```bash
npx vercel@latest deploy --prod
```

Live at https://midwaze.com (the old https://midway-gold.vercel.app address redirects there).

## Free-service limits to know about

These are fine for personal use and small groups. If the app takes off:

- **Map tiles**: OpenStreetMap's tile servers are for light use. For real traffic,
  switch the `TileLayer` URL in `src/components/MeetMap.tsx` to a provider with a
  free tier (MapTiler, Stadia Maps, Thunderforest).
- **Photon / Overpass**: shared public servers. The app retries places searches
  automatically. If every server is busy, you'll see a "Try again" button. You can self-host either, or switch to a paid places API such as
  Google Places for ratings and photos.
- **Place data** comes from OpenStreetMap: it's very good in cities and thinner in
  rural areas, and it has no ratings.

## Project layout

```
src/
  lib/geo.ts            midpoint, convex hull, area, point-in-polygon (+ geo.test.ts)
  lib/geocode.ts        address autocomplete and reverse geocoding (Photon)
  lib/places.ts         place categories and the Overpass search
  lib/store.ts          Supabase store, local demo store, live updates
  components/
    Landing.tsx         start-a-meetup page
    SessionView.tsx     the meetup page: people, middle, places
    AddressInput.tsx    autocomplete box
    AddPersonForm.tsx   name + address + "use my location"
    MeetMap.tsx         the Leaflet map
    PlacesPanel.tsx     category filters and the places list
api/geocode.ts          address autocomplete (Photon proxy)
api/reverse.ts          coordinates to address (Photon proxy)
api/places.ts           places search (Overpass, several servers raced)
supabase/schema.sql     tables, security and functions
vercel.json             Vercel build + SPA rewrite
```

## Troubleshooting

**`Cannot find native binding` on `npm run dev`, `npm test` or `npm run lint` (Mac).**
Your Node is probably the Intel build running on an Apple Silicon Mac
(`node -p process.arch` prints `x64`), and npm skips the native tools that Vite and
the linter need. The real fix is an Apple Silicon Node: `nvm uninstall 22 && arch -arm64 nvm install 22`,
then `rm -rf node_modules package-lock.json && npm install`. To keep your current Node,
run this after `npm install` instead:

```bash
npm install --no-save @rolldown/binding-darwin-x64@$(node -p "require('rolldown/package.json').version") @oxlint/binding-darwin-x64@$(node -p "require('oxlint/package.json').version")
```


## Room codes and rate limits

After `supabase/schema.sql`, run `supabase/migrations/002_codes_and_limits.sql` in the Supabase SQL Editor (safe to run again). It adds:

- a 4-digit room code per meetup, so meetups live at `/1234`. Meetups with a code expire after 30 days, before their code can be reused;
- required meetup names;
- removal of empty meetups (nobody has added an address) 5 minutes after they're created, checked every minute with pg_cron, and also whenever a meetup is created;
- rate limits, counted inside the database: 10 new meetups per person per hour (300 site-wide), 20 code lookups per person per 10 minutes (1,000 site-wide), 60 people added or removed per person per hour.

Until it runs, the app falls back to creating meetups without codes.


## Picks and votes

Run `supabase/migrations/004_picks_and_votes.sql` in the Supabase SQL Editor after 002 and 003 (safe to run again). It adds a `votes` table and a `toggle_vote` function, and returns votes from `get_session`. Each person can vote for any number of places, once each; the shortlist holds up to 30 places.

Until it runs, the app hides voting. Everything else works as before.
