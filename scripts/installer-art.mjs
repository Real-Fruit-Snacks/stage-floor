// Draw Windows installer art from the same master and operator as the README.
import { chromium } from 'playwright-core';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const brand = process.env.RFS_BRAND_DIR || resolve(root, '../rfs-brand');
const panel = await readFile(resolve(brand, 'docs/assets/cover-art.svg'), 'utf8');
const start = '<g transform="translate(-223.2 0) scale(0.56)">';
const flock = '<g class="birds"';
if (!panel.includes(start) || !panel.includes(flock)) throw new Error('Check the RFS cover panel and flock positions');
// The sidebar is only 154 pixels wide. Center the whole flock above the desk.
const art = panel.replace(start, '<g>').replace(flock, flock + ' transform="translate(-280 16)"');
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800">' + art + '</svg>';
const asImage = (bytes, format = 'svg+xml') => 'data:image/' + format + ';base64,' + Buffer.from(bytes).toString('base64');
const images = [asImage(svg), asImage(await readFile(resolve(root, 'docs/assets/operator.svg'))),
  asImage(await readFile(resolve(root, 'docs/icon-192.png')), 'png')];

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const output = await page.evaluate(async sources => {
    const input = async src => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img;
    };
    const [lake, bot, icon] = await Promise.all(sources.map(input));
    const art = {};
    const frames = [
      ['welcome', 493, 312, 154], ['sidebar', 164, 314, 164],
      ['header', 150, 57], ['banner', 493, 58]
    ];
    for (const [label, width, height, column] of frames) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const out = canvas.getContext('2d', { alpha: false });
      out.fillStyle = 'white';
      out.fillRect(0, 0, width, height);
      if (column) {
        // Supersample the narrow sidebar to keep the headset and birds crisp.
        const detail = document.createElement('canvas');
        detail.width = column * 3;
        detail.height = height * 3;
        const ctx = detail.getContext('2d');
        ctx.scale(3, 3);
        const skyHeight = column * 1.59;
        ctx.fillStyle = '#050d1b';
        ctx.fillRect(0, 0, column, height);
        ctx.drawImage(lake, column * .5 - skyHeight * 1.09, 41, skyHeight * 2, skyHeight);
        const top = ctx.createLinearGradient(0, 40, 0, 69);
        top.addColorStop(0, '#050d1b');
        top.addColorStop(1, '#050d1b00');
        ctx.fillStyle = top;
        ctx.fillRect(0, 40, column, 31);
        const scale = column / 374;
        ctx.drawImage(bot, column * .5 - 544 * scale, height - 448 * scale, 976 * scale, 448 * scale);
        out.imageSmoothingQuality = 'high';
        out.drawImage(detail, 0, 0, column, height);
      } else {
        // MSI and NSIS reserve opposite ends of the banner for text.
        const right = label === 'banner';
        out.drawImage(lake, right ? width - 150 : -12, 0, 150, 75);
        const fade = out.createLinearGradient(right ? width : 0, 0, right ? width - 126 : 126, 0);
        fade.addColorStop(0, '#fff0');
        fade.addColorStop(.78, '#fff0');
        fade.addColorStop(1, '#fff');
        out.fillStyle = fade;
        out.fillRect(0, 0, width, height);
        out.imageSmoothingQuality = 'high';
        out.drawImage(icon, right ? width - 50 : 10, 8, 40, 40);
      }

      // Windows expects uncompressed, bottom-up 24-bit BGR with four-byte row alignment.
      const rgba = out.getImageData(0, 0, width, height).data;
      const row = (width * 3 + 3) & ~3;
      const bytes = new Uint8Array(54 + row * height);
      const sink = new DataView(bytes.buffer);
      const fields = [[2, bytes.length], [10, 54], [14, 40], [18, width], [22, height],
        [34, height * row], [38, 3780], [42, 3780]];
      for (const [offset, num] of fields) sink.setUint32(offset, num, true);
      sink.setUint16(0, 0x4d42, true);
      sink.setUint16(26, 1, true);
      sink.setUint16(28, 24, true);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const offset = 54 + row * (height - 1 - y) + 3 * x;
          const i = 4 * (y * width + x);
          bytes[offset] = rgba[i + 2];
          bytes[offset + 1] = rgba[i + 1];
          bytes[offset + 2] = rgba[i];
        }
      }
      const file = new Blob([bytes], { type: 'image/bmp' });
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const bmp = await input(data);
      if (bmp.width !== width || bmp.height !== height) throw new Error('Invalid ' + label + ' bitmap');
      art[label] = data.split(',')[1];
    }
    return art;
  }, images);
  for (const [name, bytes] of Object.entries(output)) {
    await writeFile(resolve(root, 'src-tauri/installer', name + '.bmp'), Buffer.from(bytes, 'base64'));
    console.log('[ok] Wrote ' + name + '.bmp');
  }
} finally {
  await browser.close();
}
