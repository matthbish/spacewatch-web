import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { MessageState } from '../components/MessageState';
import { PageHeader } from '../components/PageHeader';

/** The globe is a third of the app's code on its own, so it stays out of every other screen's way. */
function OnDemand({ title, back = false, load }: { title: string; back?: boolean; load: () => Promise<ComponentType> }) {
  const [View, setView] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    load().then((loaded) => { if (current) setView(() => loaded); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, []);
  return (
    <div class="globe always-dark">
      <PageHeader title={title} center={!back} back={back} busy={!View && !failed} busyLabel={`Loading the ${title.toLowerCase()}`} />
      {View && <View />}
      {failed && (
        <MessageState icon="wifiOff" title={`Couldn't load the ${title.toLowerCase()}`} body="Check your connection and try again.">
          <button type="button" class="button" onClick={() => location.reload()}>Reload</button>
        </MessageState>
      )}
    </div>
  );
}

export const GlobeScreen = () => <OnDemand title="Globe" load={() => import('../globe/GlobeView').then((m) => m.GlobeView)} />;
export const SkyScreen = () => <OnDemand title="Sky" back load={() => import('../globe/SkyView').then((m) => m.SkyView)} />;
