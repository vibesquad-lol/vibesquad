export const theme = {
  // Danger (6.6 to 1 on white) is only for destructive menu items, destructive quiet buttons, and the action of a
  // destructive confirmation.
  color: { pink: '#e0207a', yellow: '#ffc61a', plum: '#3f0a63', ink: '#14110f', white: '#fff', danger: '#b3261e' },
  font: {
    medium: 'BricolageGrotesque_500Medium',
    bold: 'BricolageGrotesque_700Bold',
    heavy: 'BricolageGrotesque_800ExtraBold',
    /** A command to type, in the computer's own fixed-width letters, as terminals and docs show them. */
    code: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  /** Behind a command or a sentence to copy: a pale plum. */
  wash: '#f5eff9',
  // The buttons for signing in follow Google's rules for its own: these colors, this font, the G at the left, and 14px
  // words in a 40px button. All of it is 8/7 as big here, so the words are 16px.
  // https://developers.google.com/identity/branding-guidelines
  provider: {
    fill: '#fff',
    stroke: '#747775',
    text: '#1f1f1f',
    font: 'GoogleSans_500Medium',
    fontSize: 16,
    lineHeight: 23,
    height: 46,
    mark: 23,
    side: 14,
    gap: 11,
    // Apple's rules for its own: black words 43% as high as the button, and the logo's file as high as its inside.
    // https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple
    appleText: '#000',
    appleFontSize: 19.75,
    appleLogo: 44,
  },
  stage: {
    byline: '#714a8c',
    /** Bold words on a board in a post's strong color. */
    bold: '#ffe27a',
    /** What big characters stand on, for each of the five stages. */
    floor: {
      '#8be3ae': '#62cf8f', '#ffb9d6': '#ff8dbd', '#ffe9a0': '#ffd84a', '#d3bbff': '#b897fa', '#8fe3e1': '#58cbc9',
    } as Readonly<Record<string, string>>,
    ink: {
      '#8be3ae': '#12352a', '#d3bbff': '#4a1d80', '#8fe3e1': '#0c5552',
    } as Readonly<Record<string, string>>,
  },
  like: { verb: 'Yay!', done: 'Yay!', one: 'yay', many: 'yays' },
  text: { min: 16 },
  tap: { min: 44 },
} as const
