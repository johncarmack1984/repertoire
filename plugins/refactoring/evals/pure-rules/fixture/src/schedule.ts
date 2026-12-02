export type Mode = 'off' | 'heat' | 'cool' | 'auto'

export type Output = 'idle' | 'heating' | 'cooling'

export interface Setpoint {
  readonly fromMinute: number
  readonly celsius: number
}

export interface Schedule {
  readonly setpoints: readonly Setpoint[]
}

export interface Hold {
  readonly celsius: number
  readonly untilMinute: number
}

export interface Limits {
  readonly deadband: number
  readonly minimumCycleMinutes: number
  readonly heaterKw: number
  readonly coolerKw: number
}

export const MINUTES_PER_DAY = 1440

const FALLBACK_CELSIUS = 20

// The setpoint in force at a minute of the day: the last one that started at or before it, or, before the
// first one starts, the previous day's last. Setpoints are in order of their start.
export function scheduledCelsius(schedule: Schedule, minuteOfDay: number): number {
  let current: Setpoint | undefined = schedule.setpoints.at(-1)
  for (const setpoint of schedule.setpoints) {
    if (setpoint.fromMinute <= minuteOfDay) current = setpoint
  }
  return current === undefined ? FALLBACK_CELSIUS : current.celsius
}
