// Erzeugt Test-PDFs mit Musterdaten, um die Koordinaten zu prüfen: node tools/test-fill.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const PDFLib = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');
const { fill } = require('../pdf-fill.js');

const root = path.join(__dirname, '..');

// kleines PNG mit einer Zickzacklinie als Ersatz-Unterschrift
function scribblePng(w = 300, h = 100) {
  const px = Buffer.alloc(w * h * 4);
  for (let x = 4; x < w - 4; x++) {
    const y = Math.round(h / 2 + Math.sin(x / 9) * (h / 3) * Math.cos(x / 50));
    for (let d = -1; d <= 1; d++) {
      const i = ((y + d) * w + x) * 4;
      px[i] = 10; px[i + 1] = 25; px[i + 2] = 90; px[i + 3] = 255;
    }
  }
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const data = {
  vorname: 'Łukasz-Maximilian', nachname: 'Müller-Özdemirović', geburtsdatum: '2013-04-09', geschlecht: 'm',
  geburtsort: 'Coburg', staat: 'deutsch', strasse: 'Musterstraße 99', plz: '96450', ort: 'Coburg',
  wechsel: true, letzterVerein: 'TSV Musterhausen 1899', passnummer: '12345678', status: 'amateur',
  sperre: true, sperreVon: '2026-10-01', sperreBis: '2026-10-22',
  ausland: true, auslandOrt: 'Kraków', auslandVerein: 'Wisła Kraków', datum: '2026-12-01',
};
const sig = scribblePng();

(async () => {
  fs.mkdirSync(path.join(root, 'out'), { recursive: true });
  for (const form of ['jugend', 'erwachsene']) {
    const bytes = await fill({
      PDFLib, fontkit, form, data,
      template: fs.readFileSync(path.join(root, `assets/antrag-${form}.pdf`)),
      fontBytes: fs.readFileSync(path.join(root, 'assets/DejaVuSans.ttf')),
      images: { spieler: sig, erz: sig, verein: sig, stempel: sig },
    });
    const out = path.join(root, `out/test-${form}.pdf`);
    fs.writeFileSync(out, bytes);
    console.log(out, bytes.length);
  }
})();
