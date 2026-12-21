export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };

/** Steuerbare Uhr für Tests */
export class ManualClock implements Clock {
  constructor(private t: number) {}
  now(): Date {
    return new Date(this.t);
  }
  advance(ms: number): void {
    this.t += ms;
  }
  set(iso: string): void {
    this.t = Date.parse(iso);
  }
}
