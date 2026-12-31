import { useState } from 'react'
import { AddressInput } from './AddressInput'
import { reverseGeocode, type AddressSuggestion } from '../lib/geocode'
import type { LatLng } from '../lib/geo'

interface Props {
  near?: LatLng
  disabled?: boolean
  onAdd: (name: string, address: AddressSuggestion) => Promise<void>
  defaultName?: string
}

export function AddPersonForm({ near, disabled, onAdd, defaultName = '' }: Props) {
  const [name, setName] = useState(defaultName)
  const [address, setAddress] = useState<AddressSuggestion | null>(null)
  const [busy, setBusy] = useState(false)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setError('Your browser cannot share its location.')
      return
    }
    setLocating(true)
    setError(null)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const at = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        try {
          const found = await reverseGeocode(at)
          setAddress(
            found ?? { id: 'here', title: 'My location', subtitle: '', label: 'My location', location: at },
          )
        } catch {
          setAddress({ id: 'here', title: 'My location', subtitle: '', label: 'My location', location: at })
        } finally {
          setLocating(false)
        }
      },
      () => {
        setLocating(false)
        setError('Could not get your location. Type your address instead.')
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Add a name so friends know who is who.')
    if (!address) return setError('Pick an address from the list.')
    setBusy(true)
    setError(null)
    try {
      await onAdd(name.trim(), address)
      setName('')
      setAddress(null)
      setResetKey((k) => k + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add that person.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="add-form" onSubmit={submit}>
      <input
        className="name-input"
        type="text"
        placeholder="Name"
        maxLength={40}
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label="Name"
        autoComplete="given-name"
        autoCapitalize="words"
        enterKeyHint="next"
      />
      <AddressInput key={resetKey} value={address} onChange={setAddress} near={near} />
      <div className="add-actions">
        <button type="button" className="btn-ghost" onClick={useMyLocation} disabled={locating}>
          {locating ? 'Locating…' : '◎ Use my location'}
        </button>
        <button type="submit" className="btn-primary" disabled={busy || disabled}>
          {busy ? 'Adding…' : 'Add to map'}
        </button>
      </div>
      {error && <p className="form-error">{error}</p>}
    </form>
  )
}
