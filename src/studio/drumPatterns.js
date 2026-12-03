// Authored starting points, rescaled to the project's actual bar length.
const rows = ['kick', 'snare', 'hat', 'openhat', 'clap', 'perc'];
export const GENRE_PATTERNS = {
  // The six requested starters first (Empty clears the grid), then the
  // earlier patterns, which stay available.
  Empty: {},
  Trap: { kick: [0, 7, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14, 15], perc: [11], rolls: { hat: { 14: 3, 15: 4 } } },
  'Boom Bap': { kick: [0, 7, 8, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], openhat: [14], swing: 0.3 },
  House: { kick: [0, 4, 8, 12], clap: [4, 12], hat: [2, 6, 10, 14], openhat: [6, 14], perc: [7, 15] },
  'Lo-Fi': { kick: [0, 6, 9], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], perc: [11, 15], swing: 0.42 },
  Afrobeats: { kick: [0, 7, 8], clap: [4, 12], hat: [0, 2, 3, 4, 6, 8, 10, 11, 12, 14], perc: [3, 6, 10, 14], swing: 0.12 },
  'Hip-hop': { kick: [0, 6, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], perc: [15], swing: 0.25 },
  'Drum & bass': { kick: [0, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], openhat: [7, 15], perc: [3, 11] },
  Rock: { kick: [0, 2, 8, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], openhat: [14] },
  Reggaeton: { kick: [0, 8], snare: [3, 6, 11, 14], hat: [0, 2, 4, 6, 8, 10, 12, 14], perc: [7, 15] },
};

export function genrePattern(name, steps, barSteps = 16) {
  const source = GENRE_PATTERNS[name];
  if (!source) throw new Error(`Unknown drum pattern: ${name}`);
  const pattern = { steps, rows: {}, rolls: {}, swing: source.swing || 0 };
  for (const row of rows) {
    pattern.rows[row] = Array(steps).fill(0);
    pattern.rolls[row] = Array(steps).fill(1);
    for (let start = 0; start < steps; start += barSteps) {
      for (const step of source[row] || []) {
        const at = start + Math.floor(step / 16 * barSteps);
        if (at >= steps) continue;
        pattern.rows[row][at] = row === 'kick' || row === 'snare' || row === 'clap' ? 2 : 1;
        pattern.rolls[row][at] = source.rolls?.[row]?.[step] || 1;
      }
    }
  }
  return pattern;
}
