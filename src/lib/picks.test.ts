import { describe, expect, it } from 'vitest'
import { customPlace, pickToPlace, shortlist, toPicked } from './picks'
import type { Participant, Vote } from './store'

const person = (id: string): Participant => ({ id, name: id, label: '', lat: 0, lng: 0, created_at: '' })
const vote = (participant_id: string, place_id: string): Vote => ({
  participant_id,
  place_id,
  place: { name: place_id, lat: 43.65, lng: -79.38, category: 'restaurant' },
  created_at: '',
})

describe('shortlist', () => {
  it('puts the most votes first and keeps ties in the order they were picked', () => {
    const picks = shortlist([vote('a', 'x'), vote('a', 'y'), vote('b', 'y'), vote('c', 'z')], [person('a'), person('b'), person('c')])
    expect(picks.map((p) => [p.id, p.voters])).toEqual([
      ['y', ['a', 'b']],
      ['x', ['a']],
      ['z', ['c']],
    ])
  })

  it('ignores votes from people who left', () => {
    const picks = shortlist([vote('gone', 'x'), vote('a', 'y')], [person('a')])
    expect(picks.map((p) => p.id)).toEqual(['y'])
  })
})

describe('picked places', () => {
  it('round-trips a place through a vote', () => {
    const mid = { lat: 43.65, lng: -79.38 }
    const p = customPlace(
      { id: 'n1', title: 'Trinity Bellwoods Park', subtitle: 'Queen Street West, Toronto', label: '', location: { lat: 43.6472, lng: -79.4137 } },
      mid,
    )
    expect(p.id).toBe('custom:43.64720,-79.41370')
    expect(p.category).toBe('custom')
    const back = pickToPlace({ id: p.id, place: toPicked(p), voters: ['a'] }, mid)
    expect(back).toMatchObject({ id: p.id, name: 'Trinity Bellwoods Park', category: 'custom', address: 'Queen Street West, Toronto' })
    expect(Math.round(back.distanceM)).toBe(Math.round(p.distanceM))
  })
})
