// The colours of the hops. Five steps for each colour scheme, hop 1 the strongest against the map's surface;
// hops 5 and later share the last step. The steps differ in hue as well as in lightness, so that two hops can be
// told apart, and the lightness changes in one direction, so that their order still reads.
//
// Light scheme, on #ffffff: violet, blue, steel blue, green, ochre. Dark scheme, on #14171c: pale yellow, lime,
// teal, blue, violet. Each step is at least 3:1 against its surface, and every pair of steps stays apart in
// OKLab under simulated protan, deutan and tritan vision; test/palette.test.mjs computes all of it.
// No access to the document.

export const SURFACE = { light: '#ffffff', dark: '#14171c' };
export const RAMP = {
  light: ['#361961', '#231abf', '#176394', '#228b66', '#b08927'],
  dark: ['#fde899', '#84e936', '#34c7b1', '#4797e1', '#7d4df4'],
};
export const HOP_STEPS = RAMP.light.length;

/** The colour of a hop (1 is the first) in a colour scheme, 'light' or 'dark'. */
export const hopColorIn = (scheme, hop) => RAMP[scheme][Math.min(Math.max(hop, 1), HOP_STEPS) - 1];
