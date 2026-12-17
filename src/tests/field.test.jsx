import { expect, it, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { SoftballField } from '../components/SoftballField'
import { depthLabel, infieldHit, FIELD_HOME, FIELD_FIRST, FIELD_SECOND, FIELD_THIRD } from '../components/softballFieldConstants'

it('draws four equal paths with perpendicular consecutive edges', () => {
  const bases = [FIELD_HOME, FIELD_FIRST, FIELD_SECOND, FIELD_THIRD]
  const edges = bases.map(([x,y],i) => {
    const [u,v] = bases[(i+1)%4]
    return [u-x,v-y]
  })
  edges.forEach(([x,y],i) => {
    const [u,v] = edges[(i+1)%4]
    expect(x*u+y*v).toBe(0)
    expect(x*x+y*y).toBe(2450)
  })
})

it('keeps historical hit coordinates and maps a scaled tap to the same point', () => {
  const onLocationSelect = vi.fn()
  const original = { x: 140, y: 151 }
  const { container } = render(<SoftballField atBats={[{ id: 1, outcome: '1B', hitLocation: original }]} onLocationSelect={onLocationSelect} />)
  const svg = container.querySelector('svg')
  expect(svg.querySelector('circle[cx="140"][cy="151"]')).toBeTruthy()
  svg.getBoundingClientRect = () => ({ left: 10, top: 40, width: 420, height: 390 })
  fireEvent.click(svg, { clientX: 220, clientY: 266.5 })
  expect(onLocationSelect).toHaveBeenCalledWith({ x: 140, y: 151 })
})

it('measures depth from home and preserves the old statistical boundary', () => {
  expect(depthLabel({ x: 140, y: 65 })).toMatch(/Deep outfield/)
  expect(depthLabel({ x: 9, y: 119 })).toMatch(/Deep outfield/)
  expect(depthLabel({ x: 140, y: 157 })).toMatch(/Shallow outfield/)
  expect(depthLabel({ x: 140, y: 120 })).toMatch(/Mid outfield/)
  expect(depthLabel({ x: 140, y: 30 })).toMatch(/Deep outfield/)
  expect(depthLabel({ x: 140, y: 250 })).toMatch(/Infield/)
  expect(depthLabel({ x: 5, y: 245 })).toMatch(/Outside/)
  expect(infieldHit({ x: 140, y: 157 })).toBe(true)
  expect(infieldHit({ x: 140, y: 157, fieldVersion: 2 })).toBe(false)
})
