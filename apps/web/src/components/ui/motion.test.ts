import { describe, expect, it, vi } from 'vitest';
import {
  getTriggerTransformOrigin,
  MOTION_DURATIONS,
  rubberBandOffset,
  runViewTransition,
  sanitizeTransitionId,
  staggerStyle,
  triggerOriginStyle,
  VIEW_TRANSITION_NAMES,
  viewTransitionName,
} from './motion';

function mockRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

describe('motion design system helpers', () => {
  it('defines exits at 0.8x (20% shorter than) entrance durations', () => {
    expect(MOTION_DURATIONS.exitFast).toBe(Math.round(MOTION_DURATIONS.fast * 0.8));
    expect(MOTION_DURATIONS.exitBase).toBe(Math.round(MOTION_DURATIONS.base * 0.8));
    expect(MOTION_DURATIONS.exitSlow).toBe(Math.round(MOTION_DURATIONS.slow * 0.8));
    expect(MOTION_DURATIONS.exitSwap).toBe(Math.round(MOTION_DURATIONS.swap * 0.8));
    expect(MOTION_DURATIONS.exitReveal).toBe(Math.round(MOTION_DURATIONS.reveal * 0.8));
  });

  it('computes clamped trigger transform-origin relative to floating elements', () => {
    const trigger = { getBoundingClientRect: () => mockRect(180, 40, 40, 20) } as unknown as Element;
    const floating = { getBoundingClientRect: () => mockRect(100, 70, 200, 120) } as unknown as Element;

    const origin = getTriggerTransformOrigin(trigger, floating);
    expect(origin).toBe('100px 0px');
    expect(triggerOriginStyle(origin)).toEqual({
      transformOrigin: '100px 0px',
      '--mn-origin': '100px 0px',
    });

    const farLeftTrigger = {
      getBoundingClientRect: () => mockRect(10, 40, 20, 20),
    } as unknown as Element;
    expect(getTriggerTransformOrigin(farLeftTrigger, floating)).toBe('0px 0px');

    expect(getTriggerTransformOrigin(null, floating, 'bottom left')).toBe('bottom left');
    const zeroFloating = {
      getBoundingClientRect: () => mockRect(0, 0, 0, 0),
    } as unknown as Element;
    expect(getTriggerTransformOrigin(trigger, zeroFloating, 'top left')).toBe('top left');
  });

  it('builds row and detail stagger styles clamped between 0 and 8', () => {
    expect(staggerStyle(-3, 'row')).toEqual({ '--row-index': 0 });
    expect(staggerStyle(2, 'row')).toEqual({ '--row-index': 2 });
    expect(staggerStyle(14, 'row')).toEqual({ '--row-index': 8 });
    expect(staggerStyle(3.7, 'detail')).toEqual({ '--detail-index': 3 });
    expect(staggerStyle(99, 'detail')).toEqual({ '--detail-index': 8 });
  });

  it('computes damped, symmetric rubber-band offsets strictly inside bounds', () => {
    expect(rubberBandOffset(0)).toBe(0);
    expect(rubberBandOffset(20)).toBeGreaterThan(0);
    expect(rubberBandOffset(20)).toBeLessThan(20);
    expect(rubberBandOffset(-20)).toBeCloseTo(-rubberBandOffset(20), 6);
    expect(rubberBandOffset(10000, 44, 0.35)).toBeLessThan(44);
    expect(rubberBandOffset(-10000, 44, 0.35)).toBeGreaterThan(-44);
  });

  it('sanitizes View Transition names into valid CSS custom-ident values', () => {
    expect(sanitizeTransitionId('mem_123')).toBe('mem_123');
    expect(sanitizeTransitionId('123:abc/xyz')).toBe('id-123-abc-xyz');
    expect(sanitizeTransitionId('   ')).toBe('item');

    expect(VIEW_TRANSITION_NAMES.memoryCard('42/note')).toBe('mn-memory-id-42-note');
    expect(viewTransitionName(VIEW_TRANSITION_NAMES.brainSurface)).toEqual({
      viewTransitionName: 'mn-brain-surface',
    });
    expect(viewTransitionName('')).toEqual({});
  });

  it('runs View Transitions with fallback when unavailable or reduced-motion is set', async () => {
    const update = vi.fn();
    await runViewTransition(update);
    expect(update).toHaveBeenCalledTimes(1);

    const startMock = vi.fn((arg: unknown) => {
      if (typeof arg === 'function') {
        (arg as () => void)();
      } else if (arg && typeof (arg as { update?: unknown }).update === 'function') {
        (arg as { update: () => void }).update();
      }
      return { finished: Promise.resolve() };
    });

    vi.stubGlobal('document', { startViewTransition: startMock });
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: false }),
    });

    try {
      const update2 = vi.fn();
      await runViewTransition(update2, { types: ['brain-toggle'] });
      expect(startMock).toHaveBeenCalledTimes(1);
      expect(update2).toHaveBeenCalledTimes(1);

      vi.stubGlobal('window', {
        matchMedia: () => ({ matches: true }),
      });
      const update3 = vi.fn();
      await runViewTransition(update3);
      expect(startMock).toHaveBeenCalledTimes(1);
      expect(update3).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
