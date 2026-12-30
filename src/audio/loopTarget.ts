// A loop owns these parameters for its lifetime. Web Audio continues the
// exponential ramp without a new automation event for an unchanged target.
type Ramp = Pick<AudioParam, 'setTargetAtTime'>;
const targets = new WeakMap<Ramp, number>();

export function loopTarget(param: Ramp, value: number, now: number) {
  if (targets.get(param) === value) return;
  param.setTargetAtTime(value, now, .03);
  targets.set(param, value);
}
