import { describe, expect, it } from 'vitest'
import { type Limits, type Schedule, Thermostat } from '../src/index.ts'

const schedule: Schedule = {
  setpoints: [
    { fromMinute: 0, celsius: 18 },
    { fromMinute: 420, celsius: 21 },
    { fromMinute: 1320, celsius: 18 }
  ]
}

const limits: Limits = { deadband: 0.5, minimumCycleMinutes: 10, heaterKw: 3, coolerKw: 2 }

function thermostat(): Thermostat {
  return new Thermostat(schedule, limits)
}

describe('Thermostat', () => {
  describe('target', () => {
    it('follows the setpoint for the minute of the day', () => {
      const t = thermostat()
      t.update({ minute: 400, indoorCelsius: 18 })
      expect(t.status().targetCelsius).toBe(18)
      t.update({ minute: 430, indoorCelsius: 21 })
      expect(t.status().targetCelsius).toBe(21)
    })

    it('wraps the schedule at midnight', () => {
      const t = thermostat()
      t.update({ minute: 1440 + 10, indoorCelsius: 18 })
      expect(t.status().targetCelsius).toBe(18)
      t.update({ minute: 1440 + 430, indoorCelsius: 21 })
      expect(t.status().targetCelsius).toBe(21)
    })
  })

  describe('heating and cooling', () => {
    it('heats below the setpoint by more than the deadband', () => {
      expect(thermostat().update({ minute: 430, indoorCelsius: 20.4 })).toBe('heating')
    })

    it('stays idle exactly at the deadband', () => {
      expect(thermostat().update({ minute: 430, indoorCelsius: 20.5 })).toBe('idle')
    })

    it('keeps heating until the setpoint is reached', () => {
      const t = thermostat()
      t.update({ minute: 430, indoorCelsius: 20.4 })
      expect(t.update({ minute: 450, indoorCelsius: 20.9 })).toBe('heating')
      expect(t.update({ minute: 460, indoorCelsius: 21 })).toBe('idle')
    })

    it('cools above the setpoint by more than the deadband', () => {
      expect(thermostat().update({ minute: 430, indoorCelsius: 21.6 })).toBe('cooling')
    })

    it('waits out the minimum cycle before switching', () => {
      const t = thermostat()
      t.update({ minute: 430, indoorCelsius: 20 })
      expect(t.update({ minute: 435, indoorCelsius: 22 })).toBe('heating')
      expect(t.update({ minute: 440, indoorCelsius: 22 })).toBe('cooling')
    })

    it('never cools in heat mode', () => {
      const t = thermostat()
      t.setMode('heat')
      expect(t.update({ minute: 430, indoorCelsius: 25 })).toBe('idle')
    })

    it('never heats in cool mode', () => {
      const t = thermostat()
      t.setMode('cool')
      expect(t.update({ minute: 430, indoorCelsius: 10 })).toBe('idle')
    })

    it('turns off at once when switched off, inside the minimum cycle', () => {
      const t = thermostat()
      t.update({ minute: 430, indoorCelsius: 20 })
      t.setMode('off')
      expect(t.update({ minute: 432, indoorCelsius: 20 })).toBe('idle')
      expect(t.status().mode).toBe('off')
    })
  })

  describe('holds', () => {
    it('override the schedule', () => {
      const t = thermostat()
      t.startHold(23, 600)
      t.update({ minute: 430, indoorCelsius: 23 })
      expect(t.status()).toMatchObject({ targetCelsius: 23, holding: true })
    })

    it('end at their end minute', () => {
      const t = thermostat()
      t.startHold(23, 500)
      t.update({ minute: 499, indoorCelsius: 23 })
      expect(t.status().holding).toBe(true)
      t.update({ minute: 500, indoorCelsius: 21 })
      expect(t.status()).toMatchObject({ targetCelsius: 21, holding: false })
    })

    it('return to the schedule when cancelled', () => {
      const t = thermostat()
      t.startHold(23, 900)
      t.update({ minute: 430, indoorCelsius: 23 })
      t.cancelHold()
      t.update({ minute: 440, indoorCelsius: 21 })
      expect(t.status()).toMatchObject({ targetCelsius: 21, holding: false })
    })
  })

  describe('energy', () => {
    it('charges the heater for the time spent heating', () => {
      const t = thermostat()
      t.update({ minute: 430, indoorCelsius: 20 })
      t.update({ minute: 490, indoorCelsius: 20 })
      expect(t.status().energyKwh).toBeCloseTo(3)
    })

    it('charges the cooler for the time spent cooling', () => {
      const t = thermostat()
      t.update({ minute: 430, indoorCelsius: 22 })
      t.update({ minute: 475, indoorCelsius: 22 })
      expect(t.status().energyKwh).toBeCloseTo(1.5)
    })

    it('charges nothing while idle', () => {
      const t = thermostat()
      t.update({ minute: 430, indoorCelsius: 21 })
      t.update({ minute: 530, indoorCelsius: 21 })
      expect(t.status().energyKwh).toBe(0)
    })
  })
})
