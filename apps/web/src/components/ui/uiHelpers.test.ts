import { describe, expect, it } from 'vitest';
import { shouldSubmitComposerKey } from './Composer';
import { DEFAULT_CONSTELLATION_LEGEND_GROUPS } from './Legend';
import { computeSidePanelDragOffset } from './SidePanel';
import { formatSourceTypeLabel } from './SourceCard';

describe('components/ui helpers', () => {
  it('submits Composer on Enter without Shift or IME composition', () => {
    expect(shouldSubmitComposerKey({ key: 'Enter', shiftKey: false })).toBe(true);
    expect(shouldSubmitComposerKey({ key: 'Enter', shiftKey: true })).toBe(false);
    expect(shouldSubmitComposerKey({ key: 'Enter', shiftKey: false, isComposing: true })).toBe(
      false
    );
    expect(shouldSubmitComposerKey({ key: 'Enter', shiftKey: false, keyCode: 229 })).toBe(false);
    expect(shouldSubmitComposerKey({ key: 'a', shiftKey: false })).toBe(false);
  });

  it('formats memory source types into plain-language labels', () => {
    expect(formatSourceTypeLabel('note')).toBe('Note');
    expect(formatSourceTypeLabel('code')).toBe('Code');
    expect(formatSourceTypeLabel('pdf')).toBe('PDF');
    expect(formatSourceTypeLabel('text_file')).toBe('Text file');
    expect(formatSourceTypeLabel('link')).toBe('Link');
    expect(formatSourceTypeLabel('web_page')).toBe('Web page');
    expect(formatSourceTypeLabel('selection')).toBe('Selection');
    expect(formatSourceTypeLabel(undefined)).toBe('Note');
  });

  it('provides Constellation legend groups using approved wording and non-colour cues', () => {
    expect(DEFAULT_CONSTELLATION_LEGEND_GROUPS).toHaveLength(2);
    const privacyGroup = DEFAULT_CONSTELLATION_LEGEND_GROUPS[0];
    expect(privacyGroup.items.every((item) => Boolean(item.ringColor && item.icon))).toBe(true);
    expect(privacyGroup.items.map((item) => item.label)).toEqual([
      'Nothing to review',
      'Possible private info',
      'Has secrets',
      'Flagged',
    ]);
  });

  it('computes SidePanel drag dismiss threshold and rubber-band past docked bounds', () => {
    expect(computeSidePanelDragOffset(0, 'right')).toEqual({ offsetPx: 0, shouldDismiss: false });
    expect(computeSidePanelDragOffset(48, 'right')).toEqual({ offsetPx: 48, shouldDismiss: false });
    expect(computeSidePanelDragOffset(96, 'right')).toEqual({ offsetPx: 96, shouldDismiss: true });

    const rightOverPull = computeSidePanelDragOffset(-120, 'right', 36);
    expect(rightOverPull.shouldDismiss).toBe(false);
    expect(rightOverPull.offsetPx).toBeLessThan(0);
    expect(rightOverPull.offsetPx).toBeGreaterThan(-36);

    expect(computeSidePanelDragOffset(-96, 'left')).toEqual({ offsetPx: -96, shouldDismiss: true });
    const leftOverPull = computeSidePanelDragOffset(120, 'left', 36);
    expect(leftOverPull.shouldDismiss).toBe(false);
    expect(leftOverPull.offsetPx).toBeGreaterThan(0);
    expect(leftOverPull.offsetPx).toBeLessThan(36);
  });
});
