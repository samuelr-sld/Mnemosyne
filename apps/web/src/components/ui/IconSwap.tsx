import { useEffect, useState, type ReactNode } from 'react';
import { MOTION_DURATIONS, prefersReducedMotion } from './motion';

export interface IconSwapProps {
  iconKey: string;
  children: ReactNode;
  className?: string;
}

/**
 * Crossfades two icons with slight blur when iconKey changes while keeping
 * layout size stable and honoring prefers-reduced-motion.
 */
export function IconSwap({ iconKey, children, className = '' }: IconSwapProps) {
  const [settled, setSettled] = useState<{ key: string; node: ReactNode }>({
    key: iconKey,
    node: children,
  });
  const [outgoing, setOutgoing] = useState<{ key: string; node: ReactNode } | null>(null);

  if (iconKey !== settled.key) {
    setOutgoing(prefersReducedMotion() ? null : settled);
    setSettled({ key: iconKey, node: children });
  }

  useEffect(() => {
    if (!outgoing) {
      return;
    }
    const timer = window.setTimeout(() => {
      setOutgoing(null);
    }, MOTION_DURATIONS.exitSwap);
    return () => {
      window.clearTimeout(timer);
    };
  }, [outgoing]);

  return (
    <span className={`inline-grid place-items-center ${className}`}>
      {outgoing && (
        <span
          key={`out-${outgoing.key}`}
          aria-hidden="true"
          className="col-start-1 row-start-1 inline-flex items-center justify-center pointer-events-none animate-icon-swap-exit"
        >
          {outgoing.node}
        </span>
      )}
      <span
        key={`in-${iconKey}`}
        className="col-start-1 row-start-1 inline-flex items-center justify-center animate-icon-swap"
      >
        {children}
      </span>
    </span>
  );
}
