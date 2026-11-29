import { TOPIC_COLOR_COUNT, type ConstellationNodeGroup, type PrivacyRing } from './constellationHelpers';

/** Opacity of the label colour that gives the grey "Nothing to review" ring. The legend uses the same. */
export const NOTHING_TO_REVIEW_ALPHA = 0.5;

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
  label: string | null;
  strongLabel: boolean;
}

export function drawConstellationNode(ctx: CanvasRenderingContext2D, palette: CanvasPalette, n: DrawNodeInput): void {
  const scale = Number.isFinite(n.scale) && n.scale > 0 ? n.scale : 1;
  const px = (v: number) => v / scale; // all sizes are screen pixels
  const r = px(11);
  const circle = (radius: number, cx = n.x, cy = n.y) => {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  };
  const strokeCircle = (radius: number, color: string, width: number) => {
    circle(radius);
    ctx.lineWidth = px(width);
    ctx.strokeStyle = color;
    ctx.stroke();
  };

  ctx.save();

  if (n.cited) {
    circle(r + px(12));
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = palette.cited;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  circle(r);
  ctx.fillStyle = palette.topics[n.topic] ?? palette.topics[TOPIC_COLOR_COUNT];
  ctx.fill();

  // The gap between fill and ring keeps a ring readable next to a fill of a similar hue.
  if (n.ring === 'secret') {
    strokeCircle(r + px(3.5), palette.ring.secret, 2);
    strokeCircle(r + px(7), palette.ring.secret, 2);
  } else if (n.ring === 'suggestion') {
    ctx.setLineDash([px(4), px(3)]);
    strokeCircle(r + px(4.5), palette.ring.suggestion, 2.5);
    ctx.setLineDash([]);
  } else if (n.ring === 'none') {
    // Faint grey: this state needs no action, so it must not compete with the two that do.
    ctx.globalAlpha = NOTHING_TO_REVIEW_ALPHA;
    strokeCircle(r + px(4), palette.label, 1.25);
    ctx.globalAlpha = 1;
  }

  if (n.cited) {
    strokeCircle(r + px(10), palette.cited, 2);
  }
  if (n.selected || n.active) {
    strokeCircle(r + px(13), palette.selected, n.selected ? 2.5 : 1.25);
  }

  ctx.save();
  ctx.translate(n.x - px(7), n.y - px(7));
  ctx.scale(px(14) / 24, px(14) / 24);
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = palette.bg;
  ctx.stroke(new Path2D(SOURCE_PATHS[n.source]));
  ctx.restore();

  const badge = (dx: number, dy: number, fill: string, text: string, square: boolean) => {
    const cx = n.x + px(dx);
    const cy = n.y + px(dy);
    if (square) {
      ctx.beginPath();
      ctx.rect(cx - px(6), cy - px(6), px(12), px(12));
    } else {
      circle(px(6.5), cx, cy);
    }
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.fillStyle = palette.bg;
    ctx.font = '700 ' + px(10) + 'px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy);
  };
  if (n.selected) {
    badge(-13, -13, palette.selected, '\u2713', false);
  }
  if (n.basicPrivacy) {
    badge(13, -13, palette.label, 'B', false);
  }
  if (n.flagged) {
    badge(13, 13, palette.ring.secret, '!', true);
  }

  if (n.label) {
    ctx.font = (n.strongLabel ? '700 ' : '500 ') + px(12) + 'px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = n.cited ? palette.cited : palette.label;
    ctx.fillText(n.label, n.x, n.y + r + px(17));
  }

  ctx.restore();
}
