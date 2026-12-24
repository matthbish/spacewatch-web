import { type Launch, type LaunchStatus, isFinal, netFields, statusFromAbbrev } from './domain';

/** How one launch ended, or in the schedule file where it stands, as published by scripts/launches.mjs. */
export interface LaunchResult {
  id: string;
  status: LaunchStatus;
  net: number;
  precision: string | null;
  /** When Launch Library last changed its record of the launch. */
  changed: number | null;
  reason: string | null;
}

export interface LaunchResults {
  /** When the file was made. */
  updated: number;
  /** When this device last fetched it. */
  checkedAt: number;
  launches: LaunchResult[];
}

const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const isAnyStatus = () => true;

/** Reads a published file. Entries that make no sense are skipped; throws if the whole thing doesn't. */
export function readResults(body: unknown, checkedAt: number, wanted: (s: LaunchStatus) => boolean = isFinal): LaunchResults {
  const { updated, launches } = (body ?? {}) as Record<string, unknown>;
  if (!isTime(updated) || !Array.isArray(launches)) throw new SyntaxError('Malformed launch results');
  return {
    updated,
    checkedAt,
    launches: launches.flatMap((raw) => {
      const { id, status, net, precision, changed, reason } = (raw ?? {}) as Record<string, unknown>;
      const result = statusFromAbbrev(typeof status === 'string' ? status : null);
      if (typeof id !== 'string' || !wanted(result) || !isTime(net)) return [];
      return [{
        id,
        status: result,
        net,
        precision: typeof precision === 'string' ? precision : null,
        changed: isTime(changed) ? changed : null,
        reason: typeof reason === 'string' && reason.trim() ? reason : null,
      }];
    }),
  };
}

export const readSchedule = (body: unknown, checkedAt: number) => readResults(body, checkedAt, isAnyStatus);

export function isLaunchResults(v: unknown, wanted: (s: LaunchStatus) => boolean = isFinal): boolean {
  const r = v as LaunchResults | null;
  return !!r && isTime(r.updated) && isTime(r.checkedAt) && Array.isArray(r.launches)
    && r.launches.every((l) => !!l && typeof l.id === 'string' && wanted(l.status) && isTime(l.net));
}

export const isSchedule = (v: unknown) => isLaunchResults(v, isAnyStatus);

function withResult(launch: Launch, result: LaunchResult): Launch {
  if (isFinal(launch.status)) {
    // Why a launch failed is often posted hours after the fact that it did.
    return result.reason && !launch.failureReason && launch.status === result.status ? { ...launch, failureReason: result.reason } : launch;
  }
  // Both times are Launch Library's own: the app may have seen a later version than the file did.
  if (launch.updatedAt && result.changed && result.changed < launch.updatedAt) return launch;
  return {
    ...launch,
    ...netFields(result.net, result.precision),
    status: result.status,
    failureReason: result.reason,
    updatedAt: result.changed ?? launch.updatedAt,
    webcastLive: false,
  };
}

/** Fills in how saved launches ended. Never adds one, and returns the same list when there's nothing to fill in. */
export function applyResults(launches: Launch[], results: LaunchResults | null): Launch[] {
  if (!results) return launches;
  const byId = new Map(results.launches.map((r) => [r.id, r]));
  const next = launches.map((l) => {
    const result = byId.get(l.id);
    return result ? withResult(l, result) : l;
  });
  return next.some((l, i) => l !== launches[i]) ? next : launches;
}
