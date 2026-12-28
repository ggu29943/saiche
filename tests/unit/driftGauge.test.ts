import { expect, test, vi } from 'vitest';
import { DriftGauge, gaugePosition, markerRotation } from '@/ui/driftGauge';
import { touchBoxesOverlap } from '@/ui/touchLayout';

const bounds = { left: 24, top: 14, width: 337, height: 334 };
const lap = { left: 24, top: 14, width: 228, height: 52 };
const gauge = { left: 24, top: 78, width: 204, height: 64 };

test('places under the lap panel and moves clear of a custom steering bar without moving the controls', () => {
  expect(gaugePosition(gauge, bounds, [lap])).toEqual({ left: 24, top: 78 });
  const bar = { left: 36, top: 90, width: 220, height: 66 };
  const point = gaugePosition(gauge, bounds, [lap, bar]);
  expect(point).toEqual({ left: 24, top: 168 });
  for (const obstacle of [lap, bar]) expect(touchBoxesOverlap({ ...gauge, ...point }, obstacle)).toBe(false);
});

test('can move sideways and declines a placement that would hide an existing control', () => {
  const strip = { ...bounds, width: 75 };
  expect(gaugePosition(gauge, bounds, [strip])).toEqual({ left: 111, top: 78 });
  expect(gaugePosition(gauge, bounds, [bounds])).toBeUndefined();
  expect(gaugePosition(gauge, { ...bounds, height: 50 }, [])).toBeUndefined();
});

test('the floating arc spans three equal sectors, centred on 30 degrees and capped at 60', () => {
  expect([0, 20, 30, 40, 60, 85].map(markerRotation)).toEqual([0, 30, 45, 60, 90, 90]);
});

test('the needle rotates continuously for fractional drift angles', () => {
  expect(markerRotation(20.1)).toBeCloseTo(30.15, 8);
  expect(markerRotation(20.2)).toBeCloseTo(30.3, 8);
  expect(markerRotation(59.9)).toBeCloseTo(89.85, 8);
});

// The unit environment is Node; emulate the small DOM surface used by the gauge,
// and skip positioning (covered separately by the layout and browser tests).
class GaugeNode {
  readonly children: GaugeNode[] = [];
  readonly attributes = new Map<string, string>();
  readonly classList = { add() {}, remove() {} };
  readonly dataset: Record<string, string> = {};
  readonly style = { opacity: '' };
  readonly isConnected = true;
  textContent = '';

  constructor(readonly tag: string) {}
  setAttribute = vi.fn((name: string, value: string) => this.attributes.set(name, value));
  append(...children: (GaugeNode | string)[]) {
    for (const child of children) {
      if (typeof child === 'string') this.textContent += child;
      else this.children.push(child);
    }
  }
  closest() { return null; }
  find(predicate: (node: GaugeNode) => boolean): GaugeNode | undefined {
    if (predicate(this)) return this;
    for (const child of this.children) {
      const node = child.find(predicate);
      if (node) return node;
    }
  }
}

test('updates fractional angles despite an unchanged reading and skips unchanged needle rotations', () => {
  vi.stubGlobal('Node', GaugeNode);
  vi.stubGlobal('document', {
    createElement: (tag: string) => new GaugeNode(tag),
    createElementNS: (_namespace: string, tag: string) => new GaugeNode(tag),
  });
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 720);
  const placement = vi.spyOn(DriftGauge.prototype as unknown as { place(): void }, 'place').mockImplementation(() => {});
  try {
    const drift = new DriftGauge();
    const root = drift.element as unknown as GaugeNode;
    const marker = root.find(node => node.attributes.get('class') === 'drift-marker')!;
    const reading = root.find(node => node.tag === 'strong')!;
    const rotation = () => parseFloat(marker.attributes.get('transform')!.slice('rotate('.length));

    drift.update(20.1, 1);
    expect(reading.textContent).toBe('20°');
    expect(rotation()).toBeCloseTo(30.15, 8);
    drift.update(20.2, 1.01);
    expect(reading.textContent).toBe('20°');
    expect(rotation()).toBeCloseTo(30.3, 8);

    marker.setAttribute.mockClear();
    drift.update(20.2, 1.02);
    drift.update(-20.2, 1.03);
    expect(marker.setAttribute).not.toHaveBeenCalled();

    drift.update(65, 1.04);
    expect(rotation()).toBe(90);
    marker.setAttribute.mockClear();
    drift.update(70, 1.05);
    expect(marker.setAttribute).not.toHaveBeenCalled();
    drift.update(59.9, 1.06);
    expect(rotation()).toBeCloseTo(89.85, 8);
    expect(marker.setAttribute).toHaveBeenCalledTimes(1);
  } finally {
    placement.mockRestore();
    vi.unstubAllGlobals();
  }
});
