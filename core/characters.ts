/**
 * Everyone has one of these. The database keeps the same ids, and a test compares the two. The first seven are the
 * original characters; the rest are recolors of them.
 */
export const CHARACTERS = [
  { id: 'pink-puffs', name: 'Pink Puffs' },
  { id: 'red-cube', name: 'Loud Cube' },
  { id: 'pink-donut', name: 'Angry Donut' },
  { id: 'blue-triangle', name: 'Sharp Triangle' },
  { id: 'blue-cap', name: 'Cap Kid' },
  { id: 'double-buns', name: 'Bun Boss' },
  { id: 'white-spikes', name: 'Storm Spikes' },
  { id: 'lime-cube', name: 'Sour Cube' },
  { id: 'lemon-donut', name: 'Lemon Donut' },
  { id: 'orange-triangle', name: 'Cheddar Wedge' },
  { id: 'red-cap', name: 'Red Alert' },
  { id: 'mint-spikes', name: 'Mint Spikes' },
]

export const characterName = (id: string) => CHARACTERS.find((c) => c.id === id)?.name ?? ''
