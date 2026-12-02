// Prints a day and a half of decisions for three scenarios, one line per reading, every number at full
// precision, so two versions of the code can be compared byte for byte.
import { type Limits, type Schedule, Thermostat } from '../src/index.ts'

const schedule: Schedule = {
  setpoints: [
    { fromMinute: 0, celsius: 17.5 },
    { fromMinute: 390, celsius: 21 },
    { fromMinute: 540, celsius: 18.5 },
    { fromMinute: 1020, celsius: 21.5 },
    { fromMinute: 1350, celsius: 17.5 }
  ]
}

const limits: Limits = { deadband: 0.4, minimumCycleMinutes: 12, heaterKw: 2.7, coolerKw: 1.9 }

// Readings arrive at uneven intervals, and the indoor temperature is a fixed function of time.
const STEPS = [5, 7, 11, 3, 13]
const LONGEST_STEP = 13
const LAST_MINUTE = 2160

function indoorCelsius(minute: number, base: number): number {
  return base + 2.6 * Math.sin(minute / 97) + 0.8 * Math.cos(minute / 13)
}

// True for the readings within one step of a minute, so an event lands whatever the intervals.
function reached(minute: number, eventMinute: number): boolean {
  return minute >= eventMinute && minute < eventMinute + LONGEST_STEP
}

interface Scenario {
  readonly name: string
  readonly base: number
  readonly start: (thermostat: Thermostat) => void
  readonly at: (thermostat: Thermostat, minute: number) => void
}

const scenarios: readonly Scenario[] = [
  { name: 'auto', base: 19.2, start: () => {}, at: () => {} },
  {
    name: 'heat-with-hold',
    base: 18.4,
    start: thermostat => {
      thermostat.setMode('heat')
      thermostat.startHold(22.5, 610)
    },
    at: (thermostat, minute) => {
      if (reached(minute, 1500)) thermostat.startHold(19.5, 1800)
    }
  },
  {
    name: 'cool-then-off',
    base: 21.8,
    start: thermostat => thermostat.setMode('cool'),
    at: (thermostat, minute) => {
      if (reached(minute, 840)) thermostat.setMode('off')
      if (reached(minute, 1050)) thermostat.setMode('auto')
    }
  }
]

for (const scenario of scenarios) {
  const thermostat = new Thermostat(schedule, limits)
  scenario.start(thermostat)
  let step = 0
  for (let minute = 0; minute <= LAST_MINUTE; minute += STEPS[step++ % STEPS.length] ?? 1) {
    scenario.at(thermostat, minute)
    const output = thermostat.update({ minute, indoorCelsius: indoorCelsius(minute, scenario.base) })
    const status = thermostat.status()
    console.log(`${scenario.name} ${minute} ${output} mode=${status.mode} target=${status.targetCelsius} holding=${status.holding} energyKwh=${status.energyKwh}`)
  }
}
