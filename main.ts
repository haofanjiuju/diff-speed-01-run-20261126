// main.ts: the program the harness runs with `node /bot/main.ts` (node 22).
// It reads every case from /input/cases.json (MAKEFUN_INPUT_DIR stands in
// for /input outside a container), answers each case on its own with run()
// from solve.js, and writes /output/answers.json (MAKEFUN_OUTPUT_DIR stands
// in for /output): a JSON array of the answers, one per case, in the cases'
// order. No case's answer is reused for another case, and run() is
// deterministic, so the two executions the harness makes agree byte for
// byte.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

// V8's incremental marking off, set before solve.js is imported so all of
// its work runs under it (the rules allow an entry to tune V8's flags this
// way, as the house baseline does).
setFlagsFromString('--no-incremental-marking');

/** solve.js, imported by its URL, typed by the contract it exports. */
const { run } = (await import(new URL('./solve.js', import.meta.url).href)) as {
  run: (input: unknown) => unknown;
};

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const cases = JSON.parse(readFileSync(join(INPUT_DIR, 'cases.json'), 'utf8')) as {
  id: string;
  input: unknown;
}[];
const answers: unknown[] = [];
for (const c of cases) answers.push(run(c.input));
writeFileSync(join(OUTPUT_DIR, 'answers.json'), JSON.stringify(answers));
