/** Something held in the hand, as opposed to a laptop, whose camera and compass can be pointed at the sky. */
export const isPhone = () => matchMedia('(pointer: coarse)').matches;

/** Runs [work] in one tab at a time, so that several open ones don't all make the same request. */
export const inOneTab = (name: string, signal: AbortSignal, work: () => Promise<void>): Promise<void> =>
  navigator.locks ? navigator.locks.request(name, { signal }, work) : work();
