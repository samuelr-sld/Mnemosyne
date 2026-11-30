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

const SOURCE_ICONS: Record<ConstellationNodeGroup, typeof CodeIcon> = {
  typed: CodeIcon,
  file: FileTextIcon,
  link: LinkIcon,
  extension: GlobeIcon,
};

/** Ring-free privacy glyphs matching the canvas node glow and non-colour corner marks. */
function PrivacySample({ kind }: { kind: 'secret' | 'suggestion' | 'none' }) {
  if (kind === 'secret') {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-4 w-4 items-center justify-center rounded-full"
        style={{ background: 'color-mix(in srgb, var(--color-danger) 20%, transparent)' }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <polygon points="6,0.5 11.5,6 6,11.5 0.5,6" fill="var(--color-danger)" />
          <circle cx="6" cy="6" r="1.9" fill="var(--color-bg)" />
        </svg>
      </span>
    );
  }
  if (kind === 'suggestion') {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-4 w-4 items-center justify-center rounded-full"
        style={{ background: 'color-mix(in srgb, var(--color-soft) 20%, transparent)' }}
      >
        <span className="inline-flex h-3 w-3 items-center justify-center rounded-full bg-[var(--color-soft)] text-[9px] font-bold text-[var(--color-bg)]">
          ?
        </span>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-3 w-3 rounded-full bg-[var(--color-text-muted)]"
    />
  );
}

function Mark({ text, square = false }: { text: string; square?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={
        'inline-flex h-3.5 w-3.5 items-center justify-center text-[10px] font-bold ' +
        (square
          ? 'bg-[var(--color-danger)] text-[var(--color-bg)]'
          : 'rounded-full bg-[var(--color-text)] text-[var(--color-bg)]')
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
          g.index === TOPIC_COLOR_COUNT ? 'var(--color-text-muted)' : 'var(--color-cluster-' + (g.index + 1) + ')',
      })),
    },
    {
      title: 'Privacy',
      items: [
        { id: 'secret', label: PRIVACY_RING_LABEL.secret, icon: <PrivacySample kind="secret" /> },
        { id: 'suggestion', label: PRIVACY_RING_LABEL.suggestion, icon: <PrivacySample kind="suggestion" /> },
        { id: 'none', label: PRIVACY_RING_LABEL.none, icon: <PrivacySample kind="none" /> },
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
        { id: 'cited', label: 'Gold glow: cited in last answer', swatchColor: 'var(--color-primary-strong)' },
        { id: 'selected', label: 'Larger node and tick: selected', icon: <Mark text={'\u2713'} /> },
        { id: 'basic', label: 'Basic privacy', icon: <Mark text="B" /> },
        { id: 'flagged', label: 'Flagged', icon: <Mark text="!" square /> },
      ],
    },
  ];
  return <Legend groups={legend} collapsible defaultCollapsed={defaultCollapsed} />;
}
