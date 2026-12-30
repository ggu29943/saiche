import { describe, expect, it } from 'vitest';
import { AutoQuality, initialQuality, watchQualityOption, type Quality } from '@/render/quality';

function sample(ms: number, current: Quality = 'medium', coarse = false) {
  const auto = new AutoQuality(coarse);
  for (let i = 0; i < 60; i++) expect(auto.sample(1000, current)).toBeUndefined();
  for (let i = 0; i < 179; i++) expect(auto.sample(ms, current)).toBeUndefined();
  const result = auto.sample(ms, current);
  for (let i = 0; i < 240; i++) expect(auto.sample(99, current)).toBeUndefined();
  return result;
}

describe('automatic race quality', () => {
  it('starts desktop at medium and coarse pointers at low', () => {
    expect(initialQuality(false)).toBe('medium');
    expect(initialQuality(true)).toBe('low');
  });

  it('chooses at most one adjacent tier after its 60 + 180 frame window', () => {
    expect(sample(25)).toBe('low');
    expect(sample(25, 'high')).toBe('medium');
    expect(sample(25, 'low')).toBeUndefined();
    expect(sample(10)).toBe('high');
    expect(sample(10, 'medium', true)).toBeUndefined();
    expect(sample(11)).toBeUndefined();
    expect(sample(24)).toBeUndefined();
  });
});

it('keeps an auto-selected tier and its sampler through unrelated settings updates', () => {
  let tier: Quality = initialQuality(false);
  let auto: AutoQuality | undefined = new AutoQuality(false);
  const update = watchQualityOption('auto', option => {
    tier = option === 'auto' ? initialQuality(false) : option;
    auto = option === 'auto' ? new AutoQuality(false) : undefined;
  });
  for (let i = 0; i < 240; i++) {
    tier = auto?.sample(35, tier) ?? tier;
    update('auto'); // 音量、辅助选项及列车修改都传来相同的 quality。
  }
  expect(tier).toBe('low');
  const calibrated = auto;
  update('auto');
  expect(auto).toBe(calibrated);
  expect(tier).toBe('low');
  update('high');
  expect(auto).toBeUndefined();
  expect(tier).toBe('high');
  update('auto');
  expect(auto).not.toBe(calibrated);
  expect(tier).toBe('medium');
  for (let i = 0; i < 240; i++) tier = auto?.sample(10, tier) ?? tier;
  update('auto');
  expect(tier).toBe('high');
});
