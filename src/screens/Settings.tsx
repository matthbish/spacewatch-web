import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { CalendarFeed } from '../components/CalendarFeed';
import { JellyfishInfo } from '../components/JellyfishInfo';
import { LocationForm } from '../components/LocationForm';
import { PageHeader } from '../components/PageHeader';
import { APP_VERSION, CACHE_TTL_HOURS, CLOUD_AHEAD_HOURS, NEAR_LAUNCH_TTL_HOURS, REPO_URL } from '../config';
import { formatLastUpdated } from '../domain';
import type { SettingsSection } from '../router';
import { INSTALL_STEPS, installPlatform, promptInstall } from '../install';
import { needsHomeScreenInstall, requestPermission, usePermission } from '../notifications';
import { type Settings, type ThemeMode, refreshNow, updateSettings, useStore } from '../store';

function Toggle({ id, title, subtitle, checked, onChange, nested = false, info }: {
  id: string;
  title: string;
  subtitle?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  nested?: boolean;
  info?: ComponentChildren;
}) {
  return (
    <div class={`setting-row${nested ? ' setting-row--nested' : ''}`}>
      <label for={id} class="setting-row__text">
        <span>{title}</span>
        {subtitle && <small id={`${id}-desc`}>{subtitle}</small>}
      </label>
      {info}
      <input
        id={id}
        type="checkbox"
        role="switch"
        class="switch"
        checked={checked}
        aria-describedby={subtitle ? `${id}-desc` : undefined}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ComponentChildren }) {
  const id = `settings-${title.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <section class="settings-section" aria-labelledby={id}>
      <h2 class="settings-section__title" id={id} tabIndex={-1}>{title}</h2>
      {children}
    </section>
  );
}

function PermissionNotice({ enabled }: { enabled: boolean }) {
  const permission = usePermission();
  if (!enabled) return null;
  if (permission === 'unsupported') {
    return (
      <p class="notice" data-testid="permission-notice" data-permission="unsupported">
        {needsHomeScreenInstall()
          ? 'On iPhone and iPad, notifications work once SpaceWatch is added to your Home Screen (Share → Add to Home Screen).'
          : "This browser doesn't support notifications. Favorites still work — you just won't get reminders here."}
      </p>
    );
  }
  if (permission === 'denied') {
    return (
      <p class="notice" data-testid="permission-notice" data-permission="denied">
        Notifications are blocked for this site. Allow them in your browser's site settings to get launch reminders.
      </p>
    );
  }
  if (permission === 'default') {
    return (
      <div class="notice notice--action" data-testid="permission-notice" data-permission="default">
        <p>Your browser needs permission before SpaceWatch can send reminders.</p>
        <button type="button" class="button button--tonal" onClick={() => void requestPermission()}>Allow notifications</button>
      </div>
    );
  }
  return null;
}

function InstallSection() {
  const installed = useStore((s) => s.installed);
  const canPrompt = useStore((s) => s.canPromptInstall);
  const suggest = useStore((s) => s.settings.suggestInstall);
  if (installed) {
    return <p class="setting-copy" data-testid="install-status">SpaceWatch is installed on this device.</p>;
  }
  return (
    <>
      <p class="setting-copy">
        Install SpaceWatch for one-tap access from your home screen or desktop, its own window, and launch data
        that stays available offline.
      </p>
      {canPrompt ? (
        <button type="button" class="button button--tonal install-action" onClick={() => void promptInstall()}>Install SpaceWatch</button>
      ) : (
        <p class="notice" data-testid="install-steps">
          {INSTALL_STEPS[installPlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints)]}
        </p>
      )}
      <Toggle
        id="suggest-install"
        title="Suggest installing"
        subtitle="Show a small Install app link at the bottom of pages"
        checked={suggest}
        onChange={(v) => updateSettings({ suggestInstall: v })}
      />
    </>
  );
}

const THEMES: [ThemeMode, string][] = [['SYSTEM', 'System'], ['LIGHT', 'Light'], ['DARK', 'Dark']];

export function SettingsScreen({ section }: { section?: SettingsSection }) {
  const settings = useStore((s) => s.settings);
  const lastRefresh = useStore((s) => s.lastRefresh);
  const refreshing = useStore((s) => s.refreshing || s.manualRefreshing);
  const set = (patch: Partial<Settings>) => updateSettings(patch);

  // Arriving from an "Install app" or "Set location" link: bring that section into view and focus it. Runs after
  // the app shell's own scroll/focus handling for the route, so it wins.
  useEffect(() => {
    if (!section) return;
    const heading = document.getElementById(section === 'install' ? 'settings-install-app' : 'settings-your-location');
    heading?.scrollIntoView({ block: 'start' });
    heading?.focus({ preventScroll: true });
  }, [section]);

  return (
    <>
      <PageHeader title="Settings" center />
      <div class="settings">
        <Section title="Notifications">
          <Toggle
            id="notifications-enabled"
            title="Launch notifications"
            subtitle="Get notified before your favorited launches"
            checked={settings.notificationsEnabled}
            onChange={(enabled) => {
              set({ notificationsEnabled: enabled });
              if (enabled) void requestPermission();
            }}
          />
          <PermissionNotice enabled={settings.notificationsEnabled} />
          {settings.notificationsEnabled && (
            <>
              <Toggle nested id="notify-24h" title="Notify 24 hours before" checked={settings.notify24h} onChange={(v) => set({ notify24h: v })} />
              <Toggle nested id="notify-1h" title="Notify 1 hour before" checked={settings.notify1h} onChange={(v) => set({ notify1h: v })} />
              <Toggle
                nested
                id="notify-time-changes"
                title="Launch time changes"
                subtitle="Notify when a favorited launch or jellyfish candidate gets a new or firm time"
                checked={settings.notifyTimeChanges}
                onChange={(v) => set({ notifyTimeChanges: v })}
              />
              <Toggle
                nested
                id="notify-new"
                title="New launches for your favorites"
                subtitle="Notify when a new launch is added for a favorited rocket, provider, launch site, or region"
                checked={settings.notifyNewFavoriteMatches}
                onChange={(v) => set({ notifyNewFavoriteMatches: v })}
              />
              <Toggle
                nested
                id="notify-jellyfish"
                info={<JellyfishInfo />}
                title="Jellyfish candidates"
                subtitle="Also notify 15 minutes before launches that may glow in your sky"
                checked={settings.notifyJellyfish}
                onChange={(v) => set({ notifyJellyfish: v })}
              />
              <p class="hint" data-testid="notification-limitation">
                Browsers only deliver SpaceWatch notifications while it's open in a tab or running as an installed
                app — websites can't schedule notifications while fully closed.
              </p>
            </>
          )}
        </Section>

        <Section title="Calendar">
          <p class="setting-copy">
            Subscribe to have upcoming launches on your calendar, kept up to date even while SpaceWatch is closed. For just one
            provider, open its page from any of its launches.
          </p>
          <CalendarFeed />
        </Section>

        <Section title="Your location">
          <p class="setting-copy">
            Finds jellyfish launches you could see. <JellyfishInfo />
          </p>
          <LocationForm />
          <Toggle
            id="cloud-forecast"
            title="Cloud forecast"
            subtitle="Show how cloudy it should be when there's something to see. This sends your rough location to Open-Meteo."
            checked={settings.cloudForecast}
            onChange={(v) => set({ cloudForecast: v })}
          />
        </Section>

        <Section title="Appearance">
          <fieldset class="radio-group">
            <legend>Theme</legend>
            {THEMES.map(([mode, label]) => (
              <label key={mode} class="radio-row">
                <input type="radio" name="theme" value={mode} checked={settings.theme === mode} onChange={() => set({ theme: mode })} />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
        </Section>

        <Section title="Install app">
          <InstallSection />
        </Section>

        <Section title="Data">
          <div class="setting-row">
            <div class="setting-row__text">
              <span>Refresh launch data</span>
              <small>{lastRefresh ? `Last updated ${formatLastUpdated(lastRefresh)}` : 'Not yet updated'}</small>
            </div>
            <button type="button" class="text-button" disabled={refreshing} aria-busy={refreshing} onClick={() => void refreshNow()}>
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
          <p class="hint">Cached data is refreshed automatically every {CACHE_TTL_HOURS} hours, or every {NEAR_LAUNCH_TTL_HOURS} within a day of a launch.</p>
        </Section>

        <Section title="About">
          <dl class="about">
            <div class="about__row"><dt>Version</dt><dd>{APP_VERSION}</dd></div>
            <div class="about__row about__row--stacked">
              <dt>Data source</dt>
              <dd>Launch data provided by <a href="https://thespacedevs.com/llapi" target="_blank" rel="noopener noreferrer">The Space Devs — Launch Library 2</a></dd>
            </div>
            <div class="about__row about__row--stacked">
              <dt>Cloud forecast</dt>
              <dd>Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo.com</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>), put into words by SpaceWatch</dd>
            </div>
            <div class="about__row about__row--stacked">
              <dt>Source code</dt>
              <dd>SpaceWatch is open source (MIT). <a href={REPO_URL} target="_blank" rel="noopener noreferrer">View it on GitHub</a></dd>
            </div>
          </dl>
          <h3 class="about__privacy-title">Privacy</h3>
          <p class="hint">
            SpaceWatch stores everything — favorites, settings, your location, and cached launches — locally in your browser on this
            device. It does not collect personal information, does not use analytics or tracking, and does not require
            an account. The only network requests it makes are to fetch public launch schedule data and launch photos
            from The Space Devs, public launch results from GitHub when a saved launch is missing how it ended, a public list of launches from GitHub when a favorite launch is no longer among the next 30, public satellite orbits from GitHub if you open the globe, a check that a launch's webcast link works when you
            open that launch (sent to the site hosting it, such as YouTube), a place lookup with Open-Meteo or OpenStreetMap, only when you type a place and tap Find, and the cloud forecast, only if you turn it on.
            Your saved location is rounded to about a kilometer and stays on this device unless you turn on the cloud forecast. Then, when a
            screen shows something to see in the next {CLOUD_AHEAD_HOURS / 24} days, it's rounded again, to about 10 kilometers (6 miles), and sent to Open-Meteo to
            get the forecast. Turning that off stops it and deletes the forecast. If you subscribe to a launch calendar, your calendar app
            gets it from GitHub, not from SpaceWatch, which isn't told. The globe's camera view shows video on your screen only; nothing is recorded or sent.
          </p>
        </Section>
      </div>
    </>
  );
}
