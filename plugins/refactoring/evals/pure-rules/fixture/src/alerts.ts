// Alerts for the monitoring panel. They are not the control rules: an alert's margin is wider than the
// deadband, and reaching the margin already counts.

export function tooCold(indoorCelsius: number, targetCelsius: number, marginCelsius: number): boolean {
  return indoorCelsius <= targetCelsius - marginCelsius
}

export function tooWarm(indoorCelsius: number, targetCelsius: number, marginCelsius: number): boolean {
  return indoorCelsius >= targetCelsius + marginCelsius
}
