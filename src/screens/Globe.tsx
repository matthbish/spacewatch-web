import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { MessageState } from '../components/MessageState';
import { PageHeader } from '../components/PageHeader';

/** The globe is a third of the app's code on its own, so it stays out of every other screen's way. */
export function GlobeScreen() {
  const [View, setView] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    import('../globe/GlobeView').then(
      (m) => { if (current) setView(() => m.GlobeView); },
      () => { if (current) setFailed(true); },
    );
    return () => { current = false; };
  }, []);
  return (
    <div class="globe always-dark">
      <PageHeader title="Globe" center busy={!View && !failed} busyLabel="Loading the globe" />
      {View && <View />}
      {failed && (
        <MessageState icon="wifiOff" title="Couldn't load the globe" body="Check your connection and try again.">
          <button type="button" class="button" onClick={() => location.reload()}>Reload</button>
        </MessageState>
      )}
    </div>
  );
}
