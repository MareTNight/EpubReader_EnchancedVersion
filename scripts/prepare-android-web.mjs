import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const androidWebDir = path.join(root, 'dist-android');

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

if (!fs.existsSync(distDir)) {
  throw new Error('dist/ not found. Run `vite build` first.');
}

console.log('[prepare-android-web] Creating dist-android/ with full offline dictionaries + Kuromoji + Live2D Hibiki...');
fs.rmSync(androidWebDir, { recursive: true, force: true });
copyDirSync(distDir, androidWebDir);

// 1. Bundled Offline Dictionaries (Bee's Grammar + 219k JMdict/JLPT/Tatoeba/Pitch/KANJIDIC2)
// NOTE: Rename .gz -> .gzbin so Android AAPT2 does NOT auto-strip the .gz extension!
const dictDest = path.join(androidWebDir, 'dictionaries');
fs.mkdirSync(dictDest, { recursive: true });
const beeSrc = path.join(root, 'resources', 'dictionaries', 'bees-ultimate-grammar-dictionary-en.zip');
if (!fs.existsSync(beeSrc)) throw new Error(`Missing bundled dictionary: ${beeSrc}`);
fs.copyFileSync(beeSrc, path.join(dictDest, 'bees-ultimate-grammar-dictionary-en.zip'));

const vocabSrc = path.join(root, 'resources', 'dictionaries', 'vocab-bundle.json.gz');
if (!fs.existsSync(vocabSrc)) throw new Error(`Missing bundled dictionary: ${vocabSrc}`);
fs.copyFileSync(vocabSrc, path.join(dictDest, 'vocab-bundle.json.gzbin'));

// 2. Kuromoji prebuilt browser UMD + IPADIC dictionary (.dat.gz -> .dat.gzbin)
const vendorDest = path.join(androidWebDir, 'vendor');
fs.mkdirSync(vendorDest, { recursive: true });
fs.copyFileSync(
  path.join(root, 'node_modules', 'kuromoji', 'build', 'kuromoji.js'),
  path.join(vendorDest, 'kuromoji.js')
);
const kuromojiSrcDir = path.join(root, 'node_modules', 'kuromoji', 'dict');
const kuromojiDestDir = path.join(androidWebDir, 'kuromoji-dict');
fs.mkdirSync(kuromojiDestDir, { recursive: true });
for (const entry of fs.readdirSync(kuromojiSrcDir)) {
  const outName = entry.endsWith('.gz') ? `${entry}bin` : entry;
  fs.copyFileSync(path.join(kuromojiSrcDir, entry), path.join(kuromojiDestDir, outName));
}

// 3. Bundled Live2D Cubism 3/4 Hibiki model
const hibikiSrc = path.join(root, 'resources', 'live2d', 'hibiki');
if (fs.existsSync(hibikiSrc)) {
  copyDirSync(hibikiSrc, path.join(androidWebDir, 'live2d', 'hibiki'));
}

// 4. Sample Japanese EPUB book
const sampleSrc = path.join(root, 'resources', 'samples', 'sample-japanese-story.epub');
if (fs.existsSync(sampleSrc)) {
  const sampleDest = path.join(androidWebDir, 'samples');
  fs.mkdirSync(sampleDest, { recursive: true });
  fs.copyFileSync(sampleSrc, path.join(sampleDest, 'sample-japanese-story.epub'));
}

console.log('[prepare-android-web] Done! All offline Android assets staged in dist-android/.');
