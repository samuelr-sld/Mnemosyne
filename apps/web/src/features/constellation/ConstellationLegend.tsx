import { CodeIcon, FileTextIcon, GlobeIcon, Legend, LinkIcon, type LegendGroup } from '../../components/ui';
import {
  CONSTELLATION_GROUP_LABEL,
  CONSTELLATION_GROUP_ORDER,
  PRIVACY_RING_LABEL,
  TOPIC_COLOR_COUNT,
  type ConstellationNodeGroup,
  type TopicGroup,
  truncateNodeLabel,
} from './constellationHelpers';
import { NOTHING_TO_REVIEW_ALPHA } from './drawNode';

const SOURCE_ICONS: Record<ConstellationNodeGroup, typeof CodeIcon> = {
  typed: CodeIcon,
  file: FileTextIcon,
  link: LinkIcon,
  extension: GlobeIcon,
};

/** The same line styles the canvas draws, so the ring is readable without colour. */
function RingSample({ color, kind }: { color: string; kind: 'double' | 'dashed' | 'thin' }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" style={{ stroke: color }}>
      {kind === 'double' && (
        <>
          <circle cx="9" cy="9" r="7.5" strokeWidth="1.5" />
          <circle cx="9" cy="9" r="4" strokeWidth="1.5" />
        </>
      )}
      {kind === 'dashed' && <circle cx="9" cy="9" r="6.5" strokeWidth="2" strokeDasharray="3.5 2.6" />}
      {kind === 'thin' && <circle cx="9" cy="9" r="6.5" strokeWidth="1.2" />}
    </svg>
  );
}

function Mark({ text, square = false }: { text: string; square?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={
        'inline-flex h-3.5 w-3.5 items-center justify-center text-[10px] font-bold ' +
        (square
          ? 'bg-[var(--color-ring-secret)] text-[var(--color-canvas-bg)]'
          : 'rounded-full bg-[var(--color-canvas-label)] text-[var(--color-canvas-bg)]')
      }
    >
      {text}
    </span>
  );
}

export function ConstellationLegend({
  groups,
  defaultCollapsed = false,
}: {
  groups: readonly TopicGroup[];
  defaultCollapsed?: boolean;
}) {
  const legend: LegendGroup[] = [
    {
      title: 'Fill: topic (named after its most connected note)',
      items: groups.map((g) => ({
        id: 'topic-' + g.index,
        label: truncateNodeLabel(g.name, 32),
        swatchColor:
          g.index === TOPIC_COLOR_COUNT ? 'var(--color-topic-other)' : 'var(--color-topic-' + (g.index + 1) + ')',
      })),
    },
    {
      title: 'Ring: privacy',
      items: [
        { id: 'secret', label: PRIVACY_RING_LABEL.secret, icon: <RingSample kind="double" color="var(--color-ring-secret)" /> },
        { id: 'suggestion', label: PRIVACY_RING_LABEL.suggestion, icon: <RingSample kind="dashed" color="var(--color-ring-suggestion)" /> },
        { id: 'none', label: PRIVACY_RING_LABEL.none, icon: <RingSample kind="thin" color={'color-mix(in srgb, var(--color-canvas-label) ' + NOTHING_TO_REVIEW_ALPHA * 100 + '%, transparent)'} /> },
      ],
    },
    {
      title: 'Icon: source',
      items: CONSTELLATION_GROUP_ORDER.map((group) => {
        const Icon = SOURCE_ICONS[group];
        return { id: group, label: CONSTELLATION_GROUP_LABEL[group], icon: <Icon size={13} /> };
      }),
    },
    {
      title: 'Marks',
      items: [
        { id: 'cited', label: 'Gold glow: cited in last answer', swatchColor: 'var(--color-node-cited)' },
        { id: 'selected', label: 'White ring and tick: selected', icon: <Mark text={'\u2713'} /> },
        { id: 'basic', label: 'Basic privacy', icon: <Mark text="B" /> },
        { id: 'flagged', label: 'Flagged', icon: <Mark text="!" square /> },
      ],
    },
  ];
  return <Legend groups={legend} collapsible defaultCollapsed={defaultCollapsed} />;
}
