// Aligning the song-writer's own lyrics to a recording. The words are theirs and
// are never replaced: the speech recogniser only says *when* things are sung.
// Its words (with corrected times) are lined up with the written words in order,
// allowing for words it heard wrongly, missed, or heard extra (ad-libs, noise),
// the way two versions of a text are compared. A written word paired with a heard
// one takes its time; written words between paired ones are spread over the gap
// and marked as estimates; a line with nothing heard stays untimed. Where the
// singing and the text differ, that is reported, not hidden.

const norm = (w) => String(w).toLowerCase().normalize('NFKD').replace(/[^a-z0-9']/g, '').replace(/'/g, '');

function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
/** How alike two words are, 0..1 (spelling distance). */
export function wordSimilarity(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  return 1 - lev(x, y) / Math.max(x.length, y.length);
}
const SAME = 0.6; // at least this alike: the same word (allowing for the recogniser's spelling)
// a sung word can be held, but not for longer than this; a longer "word" is the
// recogniser running on into a break
const MAX_WORD = 3;
// a line's words take at least this long each, at most MAX_WORD each: outside that the times can't be right
const MIN_PER_WORD = 0.08;

/**
 * Line up written words with heard words in order (global alignment). Returns, for each
 * written word, the index of the heard word it pairs with (or -1) and whether they agree.
 */
export function alignSequences(written, heard) {
  const n = written.length, m = heard.length;
  const GAP_W = -0.6, GAP_H = -0.4; // a written word not heard; a heard word not written
  const score = new Float64Array((n + 1) * (m + 1));
  const move = new Uint8Array((n + 1) * (m + 1)); // 1 diagonal, 2 skip written, 3 skip heard
  const at = (i, j) => i * (m + 1) + j;
  for (let i = 1; i <= n; i++) { score[at(i, 0)] = i * GAP_W; move[at(i, 0)] = 2; }
  for (let j = 1; j <= m; j++) { score[at(0, j)] = j * GAP_H; move[at(0, j)] = 3; }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const s = wordSimilarity(written[i - 1], heard[j - 1]);
      const diag = score[at(i - 1, j - 1)] + (s >= SAME ? 1 + s : s - 0.9);
      const up = score[at(i - 1, j)] + GAP_W;
      const left = score[at(i, j - 1)] + GAP_H;
      if (diag >= up && diag >= left) { score[at(i, j)] = diag; move[at(i, j)] = 1; } else if (up >= left) { score[at(i, j)] = up; move[at(i, j)] = 2; } else { score[at(i, j)] = left; move[at(i, j)] = 3; }
    }
  }
  const pair = new Array(n).fill(-1);
  const same = new Array(n).fill(false);
  const extra = []; // heard words that pair with nothing written
  let i = n, j = m;
  while (i > 0 || j > 0) {
    const mv = move[at(i, j)];
    if (mv === 1) { pair[i - 1] = j - 1; same[i - 1] = wordSimilarity(written[i - 1], heard[j - 1]) >= SAME; i--; j--; } else if (mv === 2) i--; else { extra.push(j - 1); j--; }
  }
  return { pair, same, extra: extra.reverse() };
}

/**
 * Time written lines from heard words.
 * lines: [{ id, text }]; heard: [{ w, t, e }] in seconds (the recording's time).
 * Returns { lines: [{ id, start, end, words: [{ w, t, e, how }], uncertain, found }], differences, coverage }.
 * `how` per word: 'heard' (paired, same word), 'heard-as' (paired, the recogniser heard
 * another word there), 'spread' (placed between paired words), or null (no time).
 */
export function alignLyrics(lines, heard, { onsets = [], offsets = [] } = {}) {
  const written = [];
  lines.forEach((l, li) => String(l.text).split(/\s+/).filter(Boolean).forEach((w) => { if (norm(w)) written.push({ w, li }); }));
  const H = heard.filter((h) => norm(h.w)).map((h) => ({ ...h, e: h.e == null ? null : Math.min(h.e, h.t + MAX_WORD) }));
  const { pair, same, extra } = alignSequences(written.map((x) => x.w), H.map((h) => h.w));
  const timed = written.map((x, k) => ({ ...x, t: pair[k] >= 0 ? H[pair[k]].t : null, e: pair[k] >= 0 ? H[pair[k]].e ?? null : null, how: pair[k] < 0 ? null : same[k] ? 'heard' : 'heard-as', heardAs: pair[k] >= 0 ? H[pair[k]].w : null }));
  // a paired word out of order (earlier than the one before it) can't be right: drop its time
  let last = -Infinity;
  for (const x of timed) { if (x.t == null) continue; if (x.t < last) { x.t = null; x.e = null; x.how = null; } else last = x.t; }
  const out = lines.map((l, li) => {
    const ws = timed.filter((x) => x.li === li);
    // spread unpaired words between the paired words around them (within the line only)
    for (let k = 0; k < ws.length; k++) {
      if (ws[k].t != null) continue;
      let a = k - 1; while (a >= 0 && ws[a].t == null) a--;
      let b = k + 1; while (b < ws.length && ws[b].t == null) b++;
      if (a < 0 || b >= ws.length) continue; // before the first or after the last heard word of the line: unknown
      const from = ws[a].e ?? ws[a].t, to = ws[b].t;
      const chars = ws.slice(a + 1, b).map((x) => x.w.length + 1);
      const total = chars.reduce((p, c) => p + c, 0);
      let acc = 0;
      for (let q = a + 1; q < b; q++) { const s = from + ((to - from) * acc) / total; acc += chars[q - a - 1]; ws[q].t = s; ws[q].e = from + ((to - from) * acc) / total; ws[q].how = 'spread'; }
    }
    let known = ws.filter((x) => x.t != null);
    const found = ws.filter((x) => x.how === 'heard').length;
    // nothing clearly heard and an impossible pace (a pile of words at one instant, or spread
    // over far too long): the recogniser lost its place here, so the line stays untimed
    if (known.length && found === 0) {
      const span = Math.max(...known.map((x) => x.e ?? x.t)) - known[0].t;
      if (span < MIN_PER_WORD * ws.length || span > MAX_WORD * ws.length) { for (const x of ws) { x.t = null; x.e = null; x.how = null; } known = []; }
    }
    return {
      id: l.id,
      start: known.length ? known[0].t : null,
      end: known.length ? Math.max(...known.map((x) => x.e ?? x.t)) : null,
      words: ws.map((x) => ({ w: x.w, t: x.t, e: x.e, how: x.how })),
      found,
      total: ws.length,
      // estimated when no word was clearly heard, or the line's ends had to be guessed
      uncertain: !known.length || found === 0 || ws[0].t == null || ws.at(-1).t == null,
    };
  });
  // Lines the recogniser lost, between two timed lines: when the voice clearly starts exactly
  // as many times in that gap as there are lines (an isolated vocal has pauses), each line
  // starts at one of those onsets and ends where the voice stops before the next. Estimates.
  for (let i = 0; i < out.length; i++) {
    if (out[i].start != null) continue;
    let j = i; while (j < out.length && out[j].start == null) j++;
    const before = out.slice(0, i).reverse().find((l) => l.start != null);
    const after = out[j];
    const lo = before ? before.end + 0.05 : -Infinity, hi = after ? after.start - 0.05 : Infinity;
    const gap = onsets.filter((o) => o > lo && o < hi);
    if (before && after && gap.length === j - i) {
      for (let k = i; k < j; k++) {
        const s = gap[k - i];
        const next = k + 1 < j ? gap[k - i + 1] : hi;
        const stop = offsets.filter((o) => o > s && o <= next).at(-1) ?? Math.min(next, s + MAX_WORD * out[k].total);
        out[k].start = s; out[k].end = stop; out[k].uncertain = true; out[k].fromOnsets = true;
        out[k].words = out[k].words.map((w, q, arr) => ({ ...w, t: s + ((stop - s) * q) / arr.length, e: s + ((stop - s) * (q + 1)) / arr.length, how: 'spread' }));
      }
    }
    i = j;
  }
  // where singing and text differ: written words heard as something else or not at all, and heard words not written
  const differences = [];
  lines.forEach((l, li) => {
    const ws = timed.filter((x) => x.li === li);
    const changed = ws.filter((x) => x.how === 'heard-as').map((x) => `${x.w}→${x.heardAs}`);
    const missing = ws.filter((x) => x.how == null || x.how === 'spread').map((x) => x.w);
    if (changed.length || missing.length) differences.push({ lineId: l.id, text: l.text, heardAs: changed, notHeard: missing });
  });
  const extras = extra.map((j) => H[j]);
  return {
    lines: out,
    differences,
    extraHeard: extras.map((h) => ({ w: h.w, t: h.t })),
    coverage: { written: written.length, heard: timed.filter((x) => x.how === 'heard').length, heardAs: timed.filter((x) => x.how === 'heard-as').length, spread: timed.filter((x) => x.how === 'spread').length, untimed: timed.filter((x) => x.t == null).length, linesTimed: out.filter((l) => l.start != null).length, linesFromOnsets: out.filter((l) => l.fromOnsets).length, lines: out.length },
  };
}
