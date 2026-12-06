import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../resources/dictionaries');
const OUT_FILE = path.join(OUT_DIR, 'bees-ultimate-grammar-dictionary-en.zip');
const RELEASE_URL =
  'https://github.com/bee-san/bees-ultimate-grammar-dictionary/releases/download/v2026.11.30.2/bees-ultimate-grammar-dictionary-en.zip';

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Ttsu-Grammar-Reader' } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        download(res.headers.location, dest).then(resolve).catch(reject);
        return;
      }
      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
        return;
      }
      const total = Number(res.headers['content-length'] || 0);
      let received = 0;
      const out = fs.createWriteStream(dest);
      res.on('data', (chunk) => {
        received += chunk.length;
        if (total > 0 && received % (5 * 1024 * 1024) < chunk.length) {
          process.stdout.write(`Downloaded ${(received / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB\n`);
        }
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve()));
      out.on('error', reject);
    });
    req.on('error', reject);
  });
}

fs.mkdirSync(OUT_DIR, { recursive: true });
console.log(`Downloading Bee's Ultimate Grammar Dictionary (English v2026.11.30.2)...`);
await download(RELEASE_URL, OUT_FILE);
const stat = fs.statSync(OUT_FILE);
console.log(`Saved ${OUT_FILE} (${(stat.size / 1048576).toFixed(2)} MB)`);
