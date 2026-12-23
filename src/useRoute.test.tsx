import { act, render, screen } from '@testing-library/preact';
import { useLayoutEffect } from 'preact/hooks';
import { expect, it } from 'vitest';
import { useRoute } from './router';

it('notices an address that changes while the app is still starting', async () => {
  function Page() {
    const route = useRoute();
    // Runs before effects do, like a tap on a link in the first moment.
    useLayoutEffect(() => { history.replaceState(null, '', '#/globe'); }, []);
    return <p>{route.name}</p>;
  }
  history.replaceState(null, '', '#/globe/sky');
  await act(() => { render(<Page />); });
  expect(screen.getByText('globe')).toBeTruthy();
});
