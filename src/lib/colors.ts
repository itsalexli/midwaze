import type { CategoryId, Place } from './places'

/**
 * Modernist palette: signal red, ink, cobalt and ochre first, so the first
 * four people are always easy to tell apart on a greyscale map.
 */
const PEOPLE_COLORS = ['#E43424', '#1F1F1F', '#2448D8', '#D99A00', '#2E7D5B', '#8A3FFC', '#757575', '#C2185B']

export const colorFor = (index: number) => PEOPLE_COLORS[index % PEOPLE_COLORS.length]

export const CATEGORY_COLORS: Record<CategoryId, string> = {
  restaurant: '#E43424',
  cafe: '#1F1F1F',
  fun: '#2448D8',
}

/** A searched-for place is drawn hollow, so it stands apart from the found ones. */
export const placeColor = (p: Pick<Place, 'category'>) => (p.category === 'custom' ? '#fff' : CATEGORY_COLORS[p.category])
