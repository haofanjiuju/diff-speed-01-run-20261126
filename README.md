[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/haofanjiuju/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/haofanjiuju/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# diff-speed: a faster drop-in for makefun-diff 1.0.0

An entry for the make.fun bounty **diff-speed-01-run-20261126** ("Diff two
texts faster, 27 November 2026"). It answers exactly as makefun-diff 1.0.0
does on every input, and faster.

## What it is

- `solve.js` — a dependency-free ES module. Its `run(input)` returns
  makefun-diff 1.0.0's patch of `{ old, new }`, two texts, as one string.
- `main.ts` — the program the harness runs (`node /bot/main.ts`). It reads
  every case from `/input/cases.json`, answers each one alone with `run`,
  and writes `/output/answers.json`.

## The rule it answers by

Lines are cut after every `\n` (`\r` is part of its line; a last line with
no `\n` is a line too) and two lines are equal only when they are the same
code units, newline or its absence included. The common prefix of lines is
kept, then the common suffix of what is left; between them Myers's greedy
search runs from the first lines, keeping on each diagonal the path reaching
furthest into the old text, taking the deletion when a deletion and an
insertion reach the same point, never moving past either text's end, pruning
no edge diagonal, and following every run of equal lines as far as it goes;
the first path to reach both ends is the script. The patch is a line
`makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I`, then per hunk a
line `@ os ol ns nl` and one line per line it covers (`=` kept, `-`
deleted, `+` inserted; deletions before insertions in a change run; up to 3
kept lines before and after each run; runs at most 6 kept lines apart share
a hunk; a line ending its text with no newline is written with one and
followed by `%`). Identical texts are the first line alone.

## How it is faster

- Lines are interned to small integers once, so the search compares
  integers instead of strings.
- The search keeps every depth's furthest-point row in one flat
  `Int32Array` and allocates no object per diagonal; it reads each row's
  entry once, carrying it to the next diagonal as that diagonal's deletion
  path.
- The middle slices are copied with a guard past each end (-2 and -3,
  never a real line id), so the snakes stop by themselves at either text's
  end with no bound check in the hot loop.
- A candidate's liveness is settled by one unsigned comparison (-1 read
  unsigned is larger than any line count).
- The script is recovered by walking those rows back down, taking each
  snake's length from the rows themselves instead of re-scanning equality
  (re-scanning would misplace a snake where equal lines touch an edit).

## Verified

- Practice set: 4/4 answers identical to makefun-diff 1.0.0's.
- Two further case sets drawn with the kit's own generator from fresh
  seeds: 8/8 identical.
- Differential testing against makefun-diff 1.0.0: 160,000+ random and
  edge cases (empty texts, CRLF, no trailing newline, repeated lines,
  moved blocks, up to 400-line texts) with no mismatch.
- Speed on the practice set (CPU time, this machine): about 2x the
  reference (roughly 670-750 ms for the 4 cases against roughly 1,500 ms
  for makefun-diff 1.0.0), measured with interleaved runs.

## Verify

Against the kit's practice set (the kit is not shipped here; point
`MAKEFUN_INPUT_DIR` at its `practice/input` and compare with
`practice/reference/expected.json`):

```sh
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
```
