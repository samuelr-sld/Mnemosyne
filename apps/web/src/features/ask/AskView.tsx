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
    // App.tsx frames this old form in a fixed dark panel, so it resolves the dark tokens in both themes.
    <div data-theme="dark" className="space-y-4">
      {streamSlot}
      <Composer {...composerProps} />
      {chatHistorySlot}
    </div>
  );
}
