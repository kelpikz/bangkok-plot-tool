// Print a saved result again. Usage: npm run bench:show -- [file.json] [--full]
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { printResult } from './lib/report.mjs';

const resultsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'results');
const args = process.argv.slice(2);
let file = args.find(a => !a.startsWith('--'));
if (!file) {
  const names = (await fs.readdir(resultsDir)).filter(f => f.endsWith('.json') && !f.includes('.trace.')).sort();
  file = names.at(-1);
}
const target = await fs.access(file).then(() => file, () => path.join(resultsDir, file));
printResult(JSON.parse(await fs.readFile(target, 'utf8')), { full: args.includes('--full') });
