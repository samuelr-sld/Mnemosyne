import { TOPIC_COLOR_COUNT, type ConstellationNodeGroup, type PrivacyRing } from './constellationHelpers';

export interface CanvasPalette {
  bg: string;
  edge: string;
  edgeActive: string;
  label: string;
  selected: string;
  cited: string;
  topics: string[]; // TOPIC_COLOR_COUNT colours, then "Other"
  ring: Record<'secret' | 'suggestion', string>;
}

/**
 * A canvas cannot use classes, so it reads FE-1's CSS tokens as they resolve on `el`. The map is drawn straight on
 * Brain's dotted background, so these are the theme's own colours: dark ones on ivory, light ones on onyx.
 */
export function readCanvasPalette(el: Element): CanvasPalette {
  const style = getComputedStyle(el);
  const token = (name: string) => style.getPropertyValue('--color-' + name).trim();
  return {
    bg: token('bg'), // ink for icons and badges on top of a fill
    edge: token('border-strong'),
    edgeActive: token('primary-strong'),
    label: token('text'),
    selected: token('text'),
    cited: token('primary-strong'),
    topics: [
      ...Array.from({ length: TOPIC_COLOR_COUNT }, (_, i) => token('cluster-' + (i + 1))),
      token('text-muted'),
    ],
    ring: { secret: token('danger'), suggestion: token('soft') },
  };
}

// FE-1's CodeIcon, FileTextIcon, LinkIcon and GlobeIcon paths (24px box), so the canvas matches the legend.
const SOURCE_PATHS: Record<ConstellationNodeGroup, string> = {
  typed: 'm8 8-4 4 4 4M16 8l4 4-4 4M13.5 5.5l-3 13',
  file: 'M14 2.5H6.5A2 2 0 0 0 4.5 4.5v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8L14 2.5ZM14 2.5V8h5.5M8.5 13h7M8.5 17h5',
  link: 'M10 13.5a4.5 4.5 0 0 0 6.4 0l2.1-2.1a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2M14 10.5a4.5 4.5 0 0 0-6.4 0l-2.1 2.1a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2',
  extension: 'M2.5 12a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0-19 0M2.5 12h19M12 2.5a14.5 14.5 0 0 1 0 19 14.5 14.5 0 0 1 0-19Z',
};

const cachedSourcePaths: Partial<Record<ConstellationNodeGroup, Path2D>> = {};
let cachedSpriteBg = '';
let cachedSprites: Partial<Record<ConstellationNodeGroup, HTMLCanvasElement>> = {};

function getSourcePath2D(source: ConstellationNodeGroup): Path2D | null {
  if (typeof Path2D === 'undefined') {
    return null;
  }
  let cached = cachedSourcePaths[source];
  if (!cached) {
    cached = new Path2D(SOURCE_PATHS[source]);
    cachedSourcePaths[source] = cached;
  }
  return cached;
}

function getSourceSprite(source: ConstellationNodeGroup, bgColor: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') {
    return null;
  }
  if (cachedSpriteBg !== bgColor) {
    cachedSpriteBg = bgColor;
    cachedSprites = {};
  }
  const existing = cachedSprites[source];
  if (existing) {
    return existing;
  }
  const iconPath = getSourcePath2D(source);
  if (!iconPath) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const sctx = canvas.getContext('2d');
  if (!sctx) {
    return null;
  }
  sctx.scale(32 / 24, 32 / 24);
  sctx.lineWidth = 2.4;
  sctx.lineCap = 'round';
  sctx.lineJoin = 'round';
  sctx.strokeStyle = bgColor;
  sctx.stroke(iconPath);
  cachedSprites[source] = canvas;
  return canvas;
}

export interface DrawNodeInput {
  x: number;
  y: number;
  scale: number;
  topic: number;
  source: ConstellationNodeGroup;
  ring: PrivacyRing;
  flagged: boolean;
  basicPrivacy: boolean;
  cited: boolean;
  selected: boolean;
  active: boolean;
  hovered?: boolean;
  label: string | null;
  strongLabel: boolean;
}

export function getNodeRadiusPx(n: Pick<DrawNodeInput, 'active' | 'cited' | 'selected' | 'hovered'>): number {
  if (n.active && (n.cited || n.selected)) {
    return 14;
  }
  if (n.active) {
    return 13.5;
  }
  if (n.selected || n.cited) {
    return 13;
  }
  if (n.hovered) {
    return 12.5;
  }
  return 11;
}

export function drawConstellationNode(ctx: CanvasRenderingContext2D, palette: CanvasPalette, n: DrawNodeInput): void {
  const scale = Number.isFinite(n.scale) && n.scale > 0 ? n.scale : 1;
  const px = (v: number) => v / scale; // all sizes are screen pixels
  const radiusPx = getNodeRadiusPx(n);
  const r = px(radiusPx);
  const topicFill = palette.topics[n.topic] ?? palette.topics[TOPIC_COLOR_COUNT];

  const circle = (radius: number, cx = n.x, cy = n.y) => {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  };

  const fillGlow = (color: string, outerPad: number, outerAlpha: number, innerPad: number, innerAlpha: number) => {
    ctx.fillStyle = color;
    ctx.globalAlpha = outerAlpha;
    circle(r + px(outerPad));
    ctx.fill();
    ctx.globalAlpha = innerAlpha;
    circle(r + px(innerPad));
    ctx.fill();
    ctx.globalAlpha = 1;
  };

  // Soft translucent glow replaces outer ring strokes to keep states legible without visual clutter.
  if (n.cited) {
    fillGlow(palette.cited, 12, 0.14, 6.5, 0.28);
  } else if (n.ring === 'secret') {
    fillGlow(palette.ring.secret, 10, 0.12, 5.5, 0.24);
  } else if (n.ring === 'suggestion') {
    fillGlow(palette.ring.suggestion, 9.5, 0.12, 5, 0.22);
  } else if (n.active || n.selected) {
    fillGlow(palette.selected, 9, 0.12, 4.5, 0.2);
  } else if (n.hovered) {
    fillGlow(topicFill, 7, 0.12, 3.5, 0.2);
  }

  circle(r);
  ctx.fillStyle = topicFill;
  ctx.fill();

  const iconSizePx = radiusPx >= 13 ? 15 : 14;
  const iconHalf = px(iconSizePx / 2);
  const sprite = getSourceSprite(n.source, palette.bg);
  if (sprite) {
    ctx.drawImage(sprite, n.x - iconHalf, n.y - iconHalf, px(iconSizePx), px(iconSizePx));
  } else {
    const iconPath = getSourcePath2D(n.source);
    if (iconPath) {
      ctx.save();
      ctx.translate(n.x - iconHalf, n.y - iconHalf);
      ctx.scale(px(iconSizePx) / 24, px(iconSizePx) / 24);
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = palette.bg;
      ctx.stroke(iconPath);
      ctx.restore();
    }
  }

  const badge = (dx: number, dy: number, fill: string, text: string, square: boolean) => {
    const cx = n.x + px(dx);
    const cy = n.y + px(dy);
    if (square) {
      ctx.beginPath();
      ctx.rect(cx - px(6), cy - px(6), px(12), px(12));
    } else {
      circle(px(6), cx, cy);
    }
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.fillStyle = palette.bg;
    ctx.font = '700 ' + px(9.5) + 'px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy);
  };

  const offset = radiusPx + 1.5;
  if (n.selected) {
    badge(-offset, -offset, palette.selected, '\u2713', false);
  }
  if (n.basicPrivacy) {
    badge(offset, -offset, palette.label, 'B', false);
  }
  if (n.flagged) {
    badge(offset, offset, palette.ring.secret, '!', true);
  }

  if (n.ring === 'secret') {
    const cx = n.x - px(offset);
    const cy = n.y + px(offset);
    const halfDiag = px(6.5);
    ctx.beginPath();
    ctx.moveTo(cx, cy - halfDiag);
    ctx.lineTo(cx + halfDiag, cy);
    ctx.lineTo(cx, cy + halfDiag);
    ctx.lineTo(cx - halfDiag, cy);
    ctx.closePath();
    ctx.fillStyle = palette.ring.secret;
    ctx.fill();
    circle(px(2.2), cx, cy);
    ctx.fillStyle = palette.bg;
    ctx.fill();
  } else if (n.ring === 'suggestion') {
    badge(-offset, offset, palette.ring.suggestion, '?', false);
  }

  if (n.label) {
    ctx.font = (n.strongLabel ? '700 ' : '500 ') + px(12) + 'px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = n.cited ? palette.cited : palette.label;
    ctx.fillText(n.label, n.x, n.y + r + px(9));
  }
}
