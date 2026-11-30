import { describe, expect, it } from 'vitest';
import type { Pt } from '../world/floor';
import { shadowKey } from './primitives';

const floor: Pt[] = [[0, 0], [100, 0], [100, 50], [0, 50]];
const box = { x: 1, y: 2, w: 3, d: 4, h: 5 };
const matrix = [2, 0, 0, 2, 0, 0];

describe('shadowKey', () => {
  it('is the same for the same canvas, view and volumes, so the static shadows are drawn once', () => {
    expect(shadowKey(1600, 1056, matrix, floor, [box, { ...box, x: 9, z0: 1 }])).toBe(shadowKey(1600, 1056, matrix, floor, [{ ...box }, { ...box, x: 9, z0: 1 }]));
  });

  it('changes when the canvas is resized or the scale changes', () => {
    const k = shadowKey(1600, 1056, matrix, floor, [box]);
    expect(shadowKey(1200, 1056, matrix, floor, [box])).not.toBe(k);
    expect(shadowKey(1600, 1056, [1, 0, 0, 1, 0, 0], floor, [box])).not.toBe(k);
    expect(shadowKey(1600, 1056, matrix, [[1, 0], [100, 0], [100, 50], [0, 50]], [box])).not.toBe(k);
  });

  it('changes when any volume moves, grows or is added', () => {
    const k = shadowKey(1600, 1056, matrix, floor, [box]);
    expect(shadowKey(1600, 1056, matrix, floor, [{ ...box, x: 1.5 }])).not.toBe(k);
    expect(shadowKey(1600, 1056, matrix, floor, [{ ...box, h: 6 }])).not.toBe(k);
    expect(shadowKey(1600, 1056, matrix, floor, [{ ...box, z0: 0.5 }])).not.toBe(k);
    expect(shadowKey(1600, 1056, matrix, floor, [box, box])).not.toBe(k);
  });
});
