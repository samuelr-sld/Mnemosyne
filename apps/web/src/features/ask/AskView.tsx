import { Composer } from '../../components/ui';
import { useAskSlots, type AskSlotsProps } from './useAskSlots';

interface AskViewProps extends Omit<AskSlotsProps, 'onOpenMemoryInBrain'> {
  onInspectMemory?: (memoryId: string) => void;
}

// shortcut: one-element form of the hook for App.tsx until FE-1 calls useAskSlots itself; delete it then.
export function AskView({ onInspectMemory, ...props }: AskViewProps) {
  const { streamSlot, chatHistorySlot, composerProps } = useAskSlots({
    ...props,
    onOpenMemoryInBrain: onInspectMemory,
  });
  return (
    <div className="space-y-4">
      {streamSlot}
      <Composer {...composerProps} />
      {chatHistorySlot}
    </div>
  );
}
