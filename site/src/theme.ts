export const theme = {
  color: { pink: '#e0207a', yellow: '#ffc61a', plum: '#3f0a63', ink: '#14110f', white: '#fff' },
  font: {
    medium: 'BricolageGrotesque_500Medium',
    bold: 'BricolageGrotesque_700Bold',
    heavy: 'BricolageGrotesque_800ExtraBold',
  },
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
