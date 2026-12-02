import { describe, expect, it } from 'vitest'
import { tooCold, tooWarm } from '../src/index.ts'

describe('alerts', () => {
  it('count reaching the cold margin', () => {
    expect(tooCold(19, 20, 1)).toBe(true)
    expect(tooCold(19.01, 20, 1)).toBe(false)
  })

  it('count reaching the warm margin', () => {
    expect(tooWarm(21, 20, 1)).toBe(true)
    expect(tooWarm(20.99, 20, 1)).toBe(false)
  })
})
