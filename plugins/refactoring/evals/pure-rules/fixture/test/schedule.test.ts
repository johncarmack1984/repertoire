import { describe, expect, it } from 'vitest'
import { scheduledCelsius } from '../src/index.ts'

describe('scheduledCelsius', () => {
  const schedule = { setpoints: [{ fromMinute: 360, celsius: 21 }, { fromMinute: 1320, celsius: 17 }] }

  it('takes the last setpoint started at or before the minute', () => {
    expect(scheduledCelsius(schedule, 360)).toBe(21)
    expect(scheduledCelsius(schedule, 1400)).toBe(17)
  })

  it('takes the previous day\'s last setpoint before the first one starts', () => {
    expect(scheduledCelsius(schedule, 100)).toBe(17)
  })

  it('falls back to 20 with no setpoints', () => {
    expect(scheduledCelsius({ setpoints: [] }, 100)).toBe(20)
  })
})
