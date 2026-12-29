import { MessageState } from './MessageState';

/** For part of the app itself that didn't arrive. Only a reload asks for the current version of it. */
export function CouldNotLoad({ title }: { title: string }) {
  return (
    <MessageState icon="wifiOff" title={`Couldn't load the ${title.toLowerCase()}`} body="Check your connection and try again.">
      <button type="button" class="button" onClick={() => location.reload()}>Reload</button>
    </MessageState>
  );
}
