import { type DataStatus, formatLastUpdated } from '../domain';
import { Icon, type IconName } from '../icons';

export function describeDataStatus(status: DataStatus, lastUpdated: number | null): string | null {
  if (status === 'FRESH') return null;
  const when = lastUpdated === null ? null : formatLastUpdated(lastUpdated);
  if (when && status === 'OFFLINE') return `You're offline. Showing launches from ${when}. Reconnect and refresh for the latest.`;
  if (when && status === 'REFRESH_FAILED') return `Refresh failed. Showing the last saved launch data from ${when}.`;
  return `This launch data is more than 24 hours old${when ? `, from ${when}` : ''}. Connect to the internet and refresh for the latest.`;
}

const ICONS: Record<Exclude<DataStatus, 'FRESH'>, IconName> = { OFFLINE: 'cloudOff', REFRESH_FAILED: 'errorOutline', STALE: 'schedule' };

/** Never lets cached data pass as current: offline, stale, and failed refreshes all say so. */
export function DataStatusBanner({ status, lastUpdated }: { status: DataStatus; lastUpdated: number | null }) {
  if (status === 'FRESH') return null;
  return (
    <div class="banner" role="status" data-testid="data-status-banner" data-status={status}>
      <Icon name={ICONS[status]} />
      <p>{describeDataStatus(status, lastUpdated)}</p>
    </div>
  );
}
