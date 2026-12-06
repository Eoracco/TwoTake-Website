// Draws the QR code shown next to the download buttons on the home page.
// Run it again only if the address changes:  node scripts/make-qr.mjs
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import qrcode from '../assets/qrcode.mjs';

const TARGET = 'https://twotake.vercel.app/get';
const MARGIN = 2; // modules of white around the code; the white card it sits on adds the rest

const qr = qrcode(0, 'M');
qr.addData(TARGET);
qr.make();
const n = qr.getModuleCount(), size = n + MARGIN * 2;
let d = '';
for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + MARGIN} ${r + MARGIN}h1v1h-1z`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><title>${TARGET}</title><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#1d1d1f"/></svg>\n`;
await writeFile(fileURLToPath(new URL('../assets/qr-download.svg', import.meta.url)), svg);
console.log(`assets/qr-download.svg: ${n}x${n} modules for ${TARGET}`);
