import { refresh } from '../store';
import { LaunchListSkeleton } from './LaunchListSkeleton';
import { MessageState } from './MessageState';

/** Stands in for launches that haven't arrived yet, so a page never says there are none before knowing. */
export function FirstLoad({ state }: { state: 'loading' | 'failed' }) {
  if (state === 'loading') return <LaunchListSkeleton />;
  return (
    <MessageState icon="wifiOff" title="Couldn't load launches" body="Check your connection and try again.">
      <button type="button" class="button" onClick={() => void refresh(true)}>Retry</button>
    </MessageState>
  );
}
