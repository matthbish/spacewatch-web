/** Something held in the hand, as opposed to a laptop, whose camera and compass can be pointed at the sky. */
export const isPhone = () => matchMedia('(pointer: coarse)').matches;
