import type { CategoryId } from './places'

/** One distinct colour per person, in the order they joined. */
const PEOPLE_COLORS = ['#2563eb', '#e11d48', '#059669', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#65a30d']

export const colorFor = (index: number) => PEOPLE_COLORS[index % PEOPLE_COLORS.length]

export const CATEGORY_COLORS: Record<CategoryId, string> = {
  restaurant: '#e11d48',
  cafe: '#92400e',
  fast_food: '#ea580c',
  bar: '#7c3aed',
  dessert: '#db2777',
  park: '#16a34a',
  fun: '#0891b2',
}
