import type { ComponentChildren, ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { CouldNotLoad } from '../components/CouldNotLoad';
import { PageHeader } from '../components/PageHeader';
import { Icon } from '../icons';
import { isPhone } from '../platform';
import { paths } from '../router';

/** The globe is a third of the app's code on its own, so it stays out of every other screen's way. */
function OnDemand<P extends object>({ title, back = false, action, load, props }: {
  title: string; back?: boolean; action?: ComponentChildren; load: () => Promise<ComponentType<P>>; props: P;
}) {
  const [View, setView] = useState<ComponentType<P> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    load().then((loaded) => { if (current) setView(() => loaded); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, []);
  return (
    <div class="globe always-dark">
      <PageHeader title={title} center={!back} back={back} busy={!View && !failed} busyLabel={`Loading the ${title.toLowerCase()}`}>{action}</PageHeader>
      {View && <View {...props} />}
      {failed && <CouldNotLoad title={title} />}
    </div>
  );
}

export const GlobeScreen = () => (
  <OnDemand title="Globe" load={() => import('../globe/GlobeView').then((m) => m.GlobeView)} props={{}}
    action={isPhone() && <a class="pill-link globe__sky" href={paths.sky} aria-label="Sky: find satellites with your camera"><Icon name="camera" />Sky</a>} />
);
export const SkyScreen = ({ find }: { find?: number }) => (
  <OnDemand title="Sky" back load={() => import('../globe/SkyView').then((m) => m.SkyView)} props={{ find }} />
);
