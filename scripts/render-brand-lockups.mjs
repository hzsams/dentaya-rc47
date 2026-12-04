// Render high-resolution brand lockups without rewriting installed logo assets.
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';

const read = relative => fs.readFile(new URL(relative, import.meta.url));
const {logos} = JSON.parse(await read('../electron/brand-catalog.json'));
const output = new URL('../public/brand/lockups/', import.meta.url);
await fs.mkdir(output, {recursive: true});
for (const {file} of logos) {
  const svg = await read(`../public/logos/${file}_light.svg`);
  await sharp(svg, {density: 288}).resize({width: 2048}).png({compressionLevel: 9})
    .toFile(fileURLToPath(new URL(`${file}.png`, output)));
}
console.log(`Rendered ${logos.length} full-size DentAYA PNG lockups.`);
