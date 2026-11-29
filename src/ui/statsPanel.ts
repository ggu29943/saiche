import type { Quality } from '@/render/quality';
import { h } from './dom';
import { statsStrings } from './strings';

export class StatsPanel {
  private readonly values: HTMLElement[];

  constructor(root: HTMLElement) {
    const metrics = h('dl', { class: 'unskew stats-values' });
    this.values = statsStrings.metrics.map(label => {
      const term = document.createElement('dt');
      term.textContent = label;
      const value = document.createElement('dd');
      metrics.append(term, value);
      return value;
    });
    root.append(h('div', { class: 'panel stats-panel', 'aria-label': statsStrings.label }, [metrics]));
  }

  update(fps: number, quality: Quality, calls: number, triangles: number, steps: number) {
    const values = [fps.toFixed(1), quality, String(calls), String(triangles), String(steps)];
    this.values.forEach((field, index) => {
      if (field.textContent !== values[index]) field.textContent = values[index];
    });
  }
}
