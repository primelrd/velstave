// Print a compact table from a mix-report JSON file.
import { readFileSync } from 'node:fs';

const text = readFileSync(process.argv[2], 'utf8');
const r = JSON.parse(text.slice(text.indexOf('{')));
console.log('mix (before limiter)', JSON.stringify(r.mixBeforeLimiter), 'master', r.masterVolume);
console.log('sections', JSON.stringify(r.sections));
for (const [n, t] of Object.entries(r.tracks)) {
  console.log(`${n.padEnd(12)} peak ${String(t.peakDb).padStart(6)} rms ${String(t.rmsDb).padStart(6)} low ${t.lowShare} s/m ${t.sideMidDb} vol ${t.volume} ${JSON.stringify(t.sections)}`);
}
