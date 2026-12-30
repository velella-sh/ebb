// Preload that moves the clock 400 days forward, to show a replay does not depend on the day.
const RealDate = Date;
const shift = 400 * 86_400_000;
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [RealDate.now() + shift]));
  }
  static now() {
    return RealDate.now() + shift;
  }
};
