import { createContext, useEffect, useState } from 'react'
import { loadVenue, type LoadedVenue } from './venueData'

/** the venue a <VenueScene> is rendering; its children (e.g. <ModelLayer>) place themselves in its local frame */
export const VenueContext = createContext<LoadedVenue | null>(null)

/** loads (cached) venue metadata + geometry; null while loading, on error (logged) or when venueId is empty */
export function useVenue(venueId: string | null | undefined): LoadedVenue | null {
  const [loaded, setLoaded] = useState<LoadedVenue | null>(null)
  useEffect(() => {
    if (!venueId) return
    let alive = true
    loadVenue(venueId)
      .then((v) => alive && setLoaded(v))
      .catch((e) => console.error(`[geo] venue '${venueId}' failed to load`, e))
    return () => {
      alive = false
    }
  }, [venueId])
  return venueId && loaded?.venue.id === venueId ? loaded : null
}
