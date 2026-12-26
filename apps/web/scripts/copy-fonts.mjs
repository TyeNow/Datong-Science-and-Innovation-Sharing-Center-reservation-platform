import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dest = path.join(root, 'public', 'fonts');
fs.mkdirSync(dest, { recursive: true });

const copies = [
  ['@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-400-normal.woff2', 'NotoSansSC-Regular.woff2'],
  ['@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-500-normal.woff2', 'NotoSansSC-Medium.woff2'],
  ['@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-600-normal.woff2', 'NotoSansSC-SemiBold.woff2'],
  ['@fontsource/source-sans-3/files/source-sans-3-latin-400-normal.woff2', 'SourceSans3-Regular.woff2'],
  ['@fontsource/source-sans-3/files/source-sans-3-latin-500-normal.woff2', 'SourceSans3-Medium.woff2'],
  ['@fontsource/source-sans-3/files/source-sans-3-latin-600-normal.woff2', 'SourceSans3-SemiBold.woff2'],
  ['@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2', 'IBMPlexMono-Regular.woff2'],
  ['@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2', 'IBMPlexMono-Medium.woff2'],
];

for (const [fromRel, toName] of copies) {
  const from = path.join(root, 'node_modules', fromRel);
  const to = path.join(dest, toName);
  if (!fs.existsSync(from)) {
    console.warn('skip missing font', fromRel);
    continue;
  }
  fs.copyFileSync(from, to);
  console.log('copied', toName);
}
