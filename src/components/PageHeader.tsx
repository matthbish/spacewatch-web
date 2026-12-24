import type { ComponentChildren } from 'preact';
import { useLayoutEffect } from 'preact/hooks';
import { Icon } from '../icons';
import { goBack } from '../router';

const APP_TITLE = 'SpaceWatch — upcoming rocket launches';

/**
 * Top app bar on mobile, a quiet page heading on desktop. [busy] draws a thin progress line along
 * its bottom edge, the page-wide "something is loading" signal; [busyLabel] says what is. The browser
 * tab follows [title], which can change while a page loads.
 */
export function PageHeader({ title, back = false, center = false, busy = false, busyLabel = 'Refreshing launch data', children }: {
  title: string;
  back?: boolean;
  center?: boolean;
  busy?: boolean;
  busyLabel?: string;
  children?: ComponentChildren;
}) {
  useLayoutEffect(() => {
    document.title = title === 'SpaceWatch' ? APP_TITLE : `${title} · SpaceWatch`;
    return () => { document.title = APP_TITLE; };
  }, [title]);
  return (
    <header class={`page-header${center ? ' page-header--center' : ''}`}>
      {back && (
        <button type="button" class="icon-button" aria-label="Back" onClick={goBack}>
          <Icon name="arrowBack" />
        </button>
      )}
      <h1 class="page-header__title" tabIndex={-1}>{title}</h1>
      <div class="page-header__actions">{children}</div>
      {busy && <div class="page-header__progress" role="progressbar" aria-label={busyLabel} />}
    </header>
  );
}
