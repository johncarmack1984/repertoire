import { type Hold, type Limits, type Mode, type Output, type Schedule, MINUTES_PER_DAY, scheduledCelsius } from './schedule.ts'

export interface Reading {
  readonly minute: number
  readonly indoorCelsius: number
}

export interface Status {
  readonly mode: Mode
  readonly output: Output
  readonly targetCelsius: number
  readonly holding: boolean
  readonly energyKwh: number
}

export class Thermostat {
  private readonly schedule: Schedule
  private readonly limits: Limits
  private mode: Mode = 'auto'
  private hold: Hold | undefined = undefined
  private output: Output = 'idle'
  private minute = 0
  private indoorCelsius = 20
  private lastSwitchMinute = Number.NEGATIVE_INFINITY
  private energyKwh = 0

  constructor(schedule: Schedule, limits: Limits) {
    this.schedule = schedule
    this.limits = limits
  }

  setMode(mode: Mode): void {
    this.mode = mode
  }

  startHold(celsius: number, untilMinute: number): void {
    this.hold = { celsius, untilMinute }
  }

  cancelHold(): void {
    this.hold = undefined
  }

  update(reading: Reading): Output {
    this.chargeEnergy(reading.minute - this.minute)
    this.minute = reading.minute
    this.indoorCelsius = reading.indoorCelsius
    if (this.holdExpired()) this.hold = undefined
    this.output = this.nextOutput()
    return this.output
  }

  status(): Status {
    return {
      mode: this.mode,
      output: this.output,
      targetCelsius: this.target(),
      holding: this.hold !== undefined,
      energyKwh: this.energyKwh
    }
  }

  private target(): number {
    if (this.hold !== undefined) return this.hold.celsius
    return scheduledCelsius(this.schedule, this.minute % MINUTES_PER_DAY)
  }

  private holdExpired(): boolean {
    return this.hold !== undefined && this.minute >= this.hold.untilMinute
  }

  private shouldHeat(): boolean {
    if (this.mode !== 'heat' && this.mode !== 'auto') return false
    if (this.indoorCelsius < this.target() - this.limits.deadband) return true
    return this.output === 'heating' && this.indoorCelsius < this.target()
  }

  private shouldCool(): boolean {
    if (this.mode !== 'cool' && this.mode !== 'auto') return false
    if (this.indoorCelsius > this.target() + this.limits.deadband) return true
    return this.output === 'cooling' && this.indoorCelsius > this.target()
  }

  private canSwitch(): boolean {
    return this.minute - this.lastSwitchMinute >= this.limits.minimumCycleMinutes
  }

  // Decides the next output, and notes the minute whenever the output changes.
  private nextOutput(): Output {
    let wanted: Output = 'idle'
    if (this.mode !== 'off') {
      if (this.shouldHeat()) wanted = 'heating'
      else if (this.shouldCool()) wanted = 'cooling'
    }
    if (wanted === this.output) return wanted
    if (this.mode !== 'off' && !this.canSwitch()) return this.output
    this.lastSwitchMinute = this.minute
    return wanted
  }

  private chargeEnergy(elapsedMinutes: number): void {
    const kw = this.output === 'heating' ? this.limits.heaterKw : this.output === 'cooling' ? this.limits.coolerKw : 0
    this.energyKwh += kw * elapsedMinutes / 60
  }
}
