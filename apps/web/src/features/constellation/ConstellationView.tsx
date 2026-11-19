import { useEffect, useState } from 'react';
import type { Graph } from '@hybrid/contracts';
import { useServices } from '../../app/services';

export function ConstellationView({ refreshKey }: { refreshKey: number }) {
  const { graph } = useServices();
  const [data, setData] = useState<Graph | null>(null);

  useEffect(() => {
    let active = true;
    void graph.build().then((built) => {
      if (active) {
        setData(built);
      }
    });
    return () => {
      active = false;
    };
  }, [graph, refreshKey]);

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Memory Constellation</h2>
            <p className="mt-1 text-xs text-slate-400">
              Sanitized node labels and 3-nearest-neighbor links returned by GraphService.build()
              (react-force-graph-2d render installs at P3-FE-01).
            </p>
          </div>
          {data && (
            <span className="rounded bg-slate-800 px-2.5 py-1 font-mono text-xs text-slate-300">
              {data.nodes.length} nodes | {data.links.length} links
            </span>
          )}
        </div>

        {data && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {data.nodes.map((node) => {
              const neighbors = data.links
                .filter((l) => l.source === node.id || l.target === node.id)
                .map((l) => (l.source === node.id ? l.target : l.source));
              return (
                <div
                  key={node.id}
                  className={
                    node.protection === 'rules_only'
                      ? 'rounded-lg border border-dashed border-amber-400/70 bg-slate-950 p-3'
                      : 'rounded-lg border border-slate-700 bg-slate-950 p-3'
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-100">{node.label}</span>
                    <span
                      className={
                        node.channel === 'extension'
                          ? 'rounded bg-purple-500/20 px-2 py-0.5 text-[11px] text-purple-300'
                          : 'rounded bg-sky-500/20 px-2 py-0.5 text-[11px] text-sky-300'
                      }
                    >
                      {node.channel}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">
                    {node.id} | {node.type} | {node.protection}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    neighbors: {neighbors.join(', ') || 'none'}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
