import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { CameraControls } from '@react-three/drei'

/**
 * Free flight on top of the default CameraControls: W/S forward/back (level), A/D strafe, E/Q up/down,
 * Shift x4. Speed grows with altitude so a walk at eye level and a sweep over the city both feel right.
 * Mouse drag still orbits; keys are ignored while typing in a field.
 */
export function FlyKeys({ onMove }: { onMove?: () => void }): null {
  const controls = useThree((s) => s.controls) as unknown as CameraControls | null
  const keys = useRef(new Set<string>())
  useEffect(() => {
    const typing = (e: KeyboardEvent): boolean => {
      const t = e.target as HTMLElement | null
      return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
    }
    const down = (e: KeyboardEvent): void => {
      if (!typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey) keys.current.add(e.code)
    }
    const up = (e: KeyboardEvent): void => void keys.current.delete(e.code)
    const clear = (): void => keys.current.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', clear)
    }
  }, [])
  useFrame((_, dt) => {
    const k = keys.current
    if (!controls || !k.size) return
    const has = (...c: string[]): number => (c.some((x) => k.has(x)) ? 1 : 0)
    const fwd = has('KeyW', 'ArrowUp') - has('KeyS', 'ArrowDown')
    const side = has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft')
    const lift = has('KeyE') - has('KeyQ')
    if (!fwd && !side && !lift) return
    const y = controls.camera.position.y
    const v = Math.min(Math.max(Math.abs(y) * 0.6, 12), 600) * (has('ShiftLeft', 'ShiftRight') ? 4 : 1) * Math.min(dt, 0.05)
    if (fwd) controls.forward(fwd * v, false)
    if (side) controls.truck(side * v, 0, false)
    if (lift) controls.elevate(lift * v, false)
    if (controls.camera.position.y < 1.6) controls.elevate(1.6 - controls.camera.position.y, false) // stay above ground / water
    onMove?.()
  })
  return null
}
