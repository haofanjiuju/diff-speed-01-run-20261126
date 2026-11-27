// A faster drop-in for makefun-diff 1.0.0 (make.fun's own line diff).
//
// The rule it answers by: a text is cut after every '\n' (a '\r' is part of
// its line; a last line with no '\n' is a line too) and two lines are equal
// only when they are the same code units, newline or its absence included.
// The lines both texts share at the start are kept, then the lines both
// share at the end of what is left; between them Myers's greedy search runs
// from the first lines, keeping on each diagonal the path that reaches
// furthest into the old text, taking the deletion when a deletion and an
// insertion reach the same point, never moving past either text's end,
// pruning no edge diagonal, and following every run of equal lines as far as
// it goes; the first path to reach both ends is the script. The patch is a
// line 'makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I', then per
// hunk a line '@ os ol ns nl' and one line per line it covers ('=' kept,
// '-' deleted, '+' inserted; a change run lists its deletions before its
// insertions; up to 3 kept lines show before and after each run; two runs at
// most 6 kept lines apart share a hunk; a line ending its text with no
// newline is written with one and followed by '%'). Identical texts are the
// first line alone.
//
// How this module is faster while answering exactly the same: lines are
// interned to small integers once, so the search compares integers instead
// of strings; the search keeps every depth's furthest-point row in one flat
// Int32Array, allocating no object per diagonal, and reads each row's entry
// once, carrying it to the next diagonal as that diagonal's deletion path;
// and the script is recovered by walking those rows back down, taking each
// snake's length from the rows themselves rather than re-scanning equality
// (re-scanning would misplace a snake where equal lines touch an edit).

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** One text's lines: the text of each line without its '\n', and an interned id per line (its low bit says it had one). */
function splitLines(text, intern) {
  const raw = text.split('\n');
  const last = raw.length - 1;
  const count = last + (raw[last] !== '' ? 1 : 0);
  const parts = new Array(count);
  const ids = new Int32Array(count);
  for (let i = 0, j = 0; i < last; i++, j++) {
    const s = raw[i];
    parts[j] = s;
    let base = intern.get(s);
    if (base === undefined) {
      base = intern.size;
      intern.set(s, base);
    }
    ids[j] = base * 2 + 1;
  }
  if (raw[last] !== '') {
    const s = raw[last];
    parts[last] = s;
    let base = intern.get(s);
    if (base === undefined) {
      base = intern.size;
      intern.set(s, base);
    }
    ids[last] = base * 2;
  }
  return { parts, ids };
}

/**
 * The edit script of A into B, as runs [{ kind, count }] in order, by the
 * rule in the header: Myers's greedy search with the deletion tie-break,
 * then a walk back down the rows it kept. Positions here are counts of
 * lines consumed (x old, y new, k = x - y). A and B are the middle slices
 * with one guard element each past their end (-2 and -3, never a real line
 * id), so a snake stops by itself at the end: the guard of one side never
 * equals the other side's guard or any of its lines.
 */
function myersRuns(A, B) {
  const n = A.length - 1;
  const m = B.length - 1;
  // Every depth's furthest-point row in one flat array: row d starts at d*d
  // and holds 2d + 1 entries for k = -d..d in steps of 2, each the furthest
  // old-line count reached on that diagonal after its snake, or -1 when no
  // path of that depth reaches the diagonal.
  let cap = 1 << 20;
  let V = new Int32Array(cap);
  // Depth 0: the snake from the first lines (the guards stop it at either end).
  let x = 0;
  while (A[x] === B[x]) x++;
  V[0] = x;
  if (x === n && x === m) return x > 0 ? [{ kind: KEEP, count: x }] : [];
  let D = -1;
  let K = 0;
  for (let d = 1; d <= n + m; d++) {
    const need = (d + 1) * (d + 1);
    if (need > cap) {
      let ncap = cap;
      while (ncap < need) ncap *= 2;
      const grown = new Int32Array(ncap);
      grown.set(V);
      V = grown;
      cap = ncap;
    }
    const base = d * d;
    const prev = (d - 1) * (d - 1);
    // Row d-1's entry for k + 1 is row d's entry for k - 1 two steps on, so
    // one read a diagonal serves as the next diagonal's deletion path: the
    // value read here is carried over as vCarry. vp/vb walk the two rows.
    let vp = prev;
    let vb = base;
    let vCarry = -1;
    for (let k = -d; k <= d; k += 2) {
      // The deletion's path is row d-1's entry for k-1 (carried); the
      // insertion's is row d-1's entry for k+1 (read now). Either is out of
      // its row at the edges, which is no candidate there. A candidate is
      // live only while a line is left for it to take; -1 means no path, and
      // reading it unsigned makes it larger than any line count, so one
      // unsigned comparison settles each candidate. The deletion wins the
      // tie, so the larger candidate is the search's, -1 when none.
      const vIns = k <= d - 2 ? V[vp] : -1;
      const vDel = vCarry;
      const delCand = (vDel >>> 0) < n ? vDel + 1 : -1;
      const insCand = ((vIns >>> 0) - k - 1) < m ? vIns : -1;
      const postX = delCand >= insCand ? delCand : insCand;
      if (postX < 0) {
        V[vb] = -1;
      } else {
        // The snake: follow equal lines as far as they go on this diagonal;
        // the guards stop it at either text's end.
        let xx = postX;
        while (A[xx] === B[xx - k]) xx++;
        V[vb] = xx;
        if (xx === n && xx - k === m) {
          D = d;
          K = k;
          break;
        }
      }
      vCarry = vIns;
      vp += 2;
      vb += 2;
    }
    if (D >= 0) break;
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  // Walk back down: at each depth the row itself says which predecessor the
  // search took, and the post-edit point it landed on, so each snake's
  // length is the gap between the row's point and that landing point.
  const rev = [];
  const pushRev = (kind, count) => {
    if (count <= 0) return;
    const lastRun = rev[rev.length - 1];
    if (lastRun !== undefined && lastRun.kind === kind) lastRun.count += count;
    else rev.push({ kind, count });
  };
  let d = D;
  let k = K;
  let xx = V[D * D + K + D];
  while (d > 0) {
    const prev = (d - 1) * (d - 1);
    const j = k + d;
    const vDel = j >= 2 ? V[prev + j - 2] : -1;
    const vIns = j <= 2 * d - 2 ? V[prev + j] : -1;
    const delOk = vDel >= 0 && vDel < n;
    const insOk = vIns >= 0 && vIns - k - 1 < m;
    if (delOk && (!insOk || vDel + 1 >= vIns)) {
      pushRev(KEEP, xx - (vDel + 1));
      pushRev(DELETE, 1);
      xx = vDel;
      k -= 1;
    } else if (insOk) {
      pushRev(KEEP, xx - vIns);
      pushRev(INSERT, 1);
      xx = vIns;
      k += 1;
    } else {
      throw new Error('makefun-diff: the search ended without reaching both ends');
    }
    d--;
  }
  pushRev(KEEP, xx);
  rev.reverse();
  return rev;
}

/** A line as the patch writes it: its op, the line, a newline, and '%' on a line of its own when it had none. */
function written(op, text, i) {
  return text.ids[i] & 1 ? `${op}${text.parts[i]}\n` : `${op}${text.parts[i]}\n%\n`;
}

/** make.fun's own patch of oldText into newText (the header's rule). */
export function diffPatch(oldText, newText) {
  const intern = new Map();
  const a = splitLines(oldText, intern);
  const b = splitLines(newText, intern);
  const n = a.ids.length;
  const m = b.ids.length;
  const A = a.ids;
  const B = b.ids;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  // The middle slices, each with a guard past its end (-2 and -3) so the
  // search's snakes stop by themselves at either text's end.
  const midA = new Int32Array(n - suffix - prefix + 1);
  midA.set(A.subarray(prefix, n - suffix));
  midA[n - suffix - prefix] = -2;
  const midB = new Int32Array(m - suffix - prefix + 1);
  midB.set(B.subarray(prefix, m - suffix));
  midB[m - suffix - prefix] = -3;
  runs.push(...myersRuns(midA, midB));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a, at));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a, c.o + i));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b, c.p + i));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a, at));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  return diffPatch(input.old, input.new);
}
