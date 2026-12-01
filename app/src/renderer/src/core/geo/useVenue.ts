import { useEffect, useState } from 'react'
import { loadVenue, type LoadedVenue } from './venueData'

/** loads (cached) venue metadata + geometry; null while loading or on error (logged) */
export function useVenue(venueId: string): LoadedVenue | null {
  const [loaded, setLoaded] = useState<LoadedVenue | null>(null)
  useEffect(() => {
    let alive = true
    loadVenue(venueId)
      .then((v) => alive && setLoaded(v))
      .catch((e) => console.error(`[geo] venue '${venueId}' failed to load`, e))
    return () => {
      alive = false
    }
  }, [venueId])
  return loaded?.venue.id === venueId ? loaded : null
}
