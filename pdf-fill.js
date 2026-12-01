/*
 * Überträgt die Formulardaten in die Original-PDFs des BFV.
 * Die PDFs enthalten keine Formularfelder, deshalb wird an festen Koordinaten
 * gezeichnet (PDF-Punkte, Ursprung unten links, Rechteck = [x, y, Breite, Höhe]).
 * Stand der Vorlagen: 24.06.2026 – bei einer neuen BFV-Version Koordinaten prüfen.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BFVFill = factory();
})(this, function () {
  const CLUB = { nummer: '5061', name: 'SV Coburg-Ketschendorf 1946 e.V.' };

  const BOX = 13.2; // Kantenlänge der Ankreuzkästchen
  const W = 230.7, H = 15.8;
  const MARK = 19; // Breite des aufgedruckten „X“ links in den Unterschriftsfeldern

  // Seite 2 (Ausland) und Seite 3 (Einverständniserklärung) sind in beiden Formularen gleich.
  const SHARED = {
    auslandOrt: [60, 239.8, W, H],
    auslandVerein: [303.9, 239.8, W, H],
    p3Nachname: [60, 620.1, W, H],
    p3Vorname: [303.9, 620.1, W, H],
    p3Geburtsdatum: [60.5, 576.5, 230, 16],
    p3NeuerVerein: [181.1, 533.7, W, H],
    p3AlterVerein: [142.3, 492.3, W, H],
    p3Unterschrift: [60, 432.1, W, 39.5],
  };

  const LAYOUT = {
    jugend: Object.assign({}, SHARED, {
      vereinsnummer: [60.5, 650.5, 108, 15],
      vereinsname: [60, 619.2, W, H],
      letzterVerein: [60, 588.1, W, H],
      pass1: [303.5, 588.5, 68, 15],
      pass2: [385.5, 588.5, 68, 15],
      nachname: [60, 557.1, W, H],
      vorname: [303.9, 557.1, W, H],
      maennlich: [65.7, 522.9],
      weiblich: [125.1, 522.9],
      geburtsdatum: [303.5, 525.5, 231, 16],
      strasse: [60, 495, W, H],
      plz: [303.9, 495, 68.1, H],
      ort: [385.2, 495, 149.4, H],
      staat: [60, 463.9, W, H],
      geburtsort: [303.9, 463.9, W, H],
      sperreJa: [65.6, 427.9],
      sperreNein: [250.5, 427.9],
      sperreVon: [99.5, 428.3, 56.2, BOX],
      sperreBis: [162.9, 428.3, 56.2, BOX],
      erstausstellung: [65.6, 389.1],
      vereinswechsel: [176.6, 389.1],
      sigSpieler: [60, 106.7, 149.4, 39.5],
      sigErz: [222.6, 106.7, 149.4, 39.5],
      sigVerein: [385.2, 106.7, 149.4, 39.5],
    }),
    erwachsene: Object.assign({}, SHARED, {
      vereinsnummer: [60.5, 641.5, 108, 16],
      vereinsname: [182.5, 641.9, 271.5, H],
      letzterVerein: [60, 610.3, W, H],
      pass1: [303.5, 610.5, 68, 15],
      pass2: [385.5, 610.5, 68, 15],
      nachname: [60, 578.6, W, H],
      vorname: [303.9, 578.6, W, H],
      maennlich: [65.7, 543.9],
      weiblich: [125.1, 543.9],
      geburtsdatum: [303.5, 546.5, 231, 16],
      strasse: [60, 515.4, W, H],
      plz: [303.9, 515.4, 68.1, H],
      ort: [385.2, 515.4, 149.4, H],
      staat: [60, 484.4, W, H],
      geburtsort: [303.9, 484.4, W, H],
      statusAmateur: [65.6, 447.1],
      statusVertrag: [145.5, 447.1],
      statusLizenz: [225.5, 447.1],
      sperreJa: [309.5, 447.1],
      sperreNein: [494.4, 447.1],
      sperreVon: [343.4, 447.5, 56.2, BOX],
      sperreBis: [406.8, 447.5, 56.2, BOX],
      erstausstellung: [65.6, 409.4],
      vereinswechsel: [166, 409.4],
      sigSpieler: [60, 93, W, 39.5],
      sigVerein: [303.9, 93, W, 39.5],
    }),
  };

  function formatDate(iso) {
    if (!iso) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
  }

  /**
   * @param {object} o
   * @param {object} o.PDFLib   pdf-lib
   * @param {object} o.fontkit  @pdf-lib/fontkit
   * @param {Uint8Array|ArrayBuffer} o.template  leeres BFV-Formular
   * @param {Uint8Array|ArrayBuffer} o.fontBytes Schrift mit vollem Zeichensatz (z. B. DejaVu Sans)
   * @param {'jugend'|'erwachsene'} o.form
   * @param {object} o.data    Formulardaten (siehe app.js → collect())
   * @param {object} o.images  PNG-Bytes: spieler, erz, verein, stempel (jeweils optional)
   * @returns {Promise<Uint8Array>}
   */
  async function fill({ PDFLib, fontkit, template, fontBytes, form, data, images = {} }) {
    const { PDFDocument, rgb } = PDFLib;
    const L = LAYOUT[form];
    if (!L) throw new Error('Unbekanntes Formular: ' + form);

    const doc = await PDFDocument.load(template);
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(fontBytes, { subset: true });
    const [p1, p2, p3] = doc.getPages();
    const ink = rgb(0.04, 0.09, 0.3);

    const text = (page, value, box, opts = {}) => {
      value = (value == null ? '' : String(value)).trim();
      if (!value) return;
      const [x, y, w, h] = box;
      let size = opts.size || 10;
      while (size > 5 && font.widthOfTextAtSize(value, size) > w - 6) size -= 0.5;
      page.drawText(value, { x: x + 3, y: y + (h - size * 0.72) / 2, size, font, color: ink });
    };
    const cross = (page, pos) => {
      const [x, y] = pos, p = 2.6;
      const line = (a, b) => page.drawLine({ start: a, end: b, thickness: 1.4, color: ink });
      line({ x: x + p, y: y + p }, { x: x + BOX - p, y: y + BOX - p });
      line({ x: x + p, y: y + BOX - p }, { x: x + BOX - p, y: y + p });
    };
    const embed = async (bytes) => (bytes ? doc.embedPng(bytes) : null);
    const image = (page, img, x, y, w, h) => {
      if (!img) return;
      const s = Math.min(w / img.width, h / img.height);
      page.drawImage(img, { x, y: y + (h - img.height * s) / 2, width: img.width * s, height: img.height * s });
    };
    // Unterschriftsfeld: Datum links, Unterschrift rechts daneben
    const signature = (page, img, box, datum) => {
      if (!img) return;
      const [x, y, w, h] = box;
      let left = MARK; // rechts neben dem aufgedruckten „X“ beginnen
      if (datum) {
        page.drawText(datum, { x: x + left, y: y + 4, size: 7.5, font, color: ink });
        left += font.widthOfTextAtSize(datum, 7.5) + 5;
      }
      image(page, img, x + left, y + 2, w - left - 4, h - 4);
    };

    const sigSpieler = await embed(images.spieler);
    const sigErz = await embed(images.erz);
    const sigVerein = await embed(images.verein);
    const stempel = await embed(images.stempel);
    const datum = formatDate(data.datum);
    const geb = formatDate(data.geburtsdatum);

    // ---- Seite 1: Antrag ----
    text(p1, CLUB.nummer, L.vereinsnummer);
    text(p1, CLUB.name, L.vereinsname);
    text(p1, data.nachname, L.nachname);
    text(p1, data.vorname, L.vorname);
    text(p1, geb, L.geburtsdatum);
    cross(p1, data.geschlecht === 'w' ? L.weiblich : L.maennlich);
    text(p1, data.strasse, L.strasse);
    text(p1, data.plz, L.plz);
    text(p1, data.ort, L.ort);
    text(p1, data.staat, L.staat);
    text(p1, data.geburtsort, L.geburtsort);

    if (data.wechsel) {
      cross(p1, L.vereinswechsel);
      text(p1, data.letzterVerein, L.letzterVerein);
      const pass = (data.passnummer || '').replace(/\D/g, '');
      if (pass) {
        text(p1, pass.slice(0, 4), L.pass1);
        text(p1, pass.slice(4), L.pass2);
      }
      if (form === 'erwachsene') {
        const s = { amateur: L.statusAmateur, vertrag: L.statusVertrag, lizenz: L.statusLizenz }[data.status];
        if (s) cross(p1, s);
      }
    } else {
      cross(p1, L.erstausstellung);
    }

    if (data.sperre) {
      cross(p1, L.sperreJa);
      text(p1, formatDate(data.sperreVon), L.sperreVon, { size: 8 });
      text(p1, formatDate(data.sperreBis), L.sperreBis, { size: 8 });
    } else {
      cross(p1, L.sperreNein);
    }

    if (form === 'jugend') {
      signature(p1, sigSpieler, L.sigSpieler, datum);
      signature(p1, sigErz, L.sigErz, datum);
    } else {
      // „Spieler/Spielerin (ggf. Erziehungsberechtigte)“
      signature(p1, sigSpieler || sigErz, L.sigSpieler, datum);
    }
    {
      const [x, y, w, h] = L.sigVerein;
      const half = stempel ? w * 0.5 : w;
      image(p1, sigVerein, x + MARK, y + 2, half - MARK - 2, h - 4);
      image(p1, stempel, x + half, y + 2, w - half - 3, h - 4);
    }

    // ---- Seite 2: Angaben bei Zuzug aus dem Ausland ----
    if (data.ausland) {
      text(p2, data.auslandOrt, L.auslandOrt);
      text(p2, data.auslandVerein, L.auslandVerein);
    }

    // ---- Seite 3: Einverständniserklärung (nur bei Vereinswechsel) ----
    if (data.wechsel) {
      text(p3, data.nachname, L.p3Nachname);
      text(p3, data.vorname, L.p3Vorname);
      text(p3, geb, L.p3Geburtsdatum);
      text(p3, CLUB.name, L.p3NeuerVerein);
      text(p3, data.letzterVerein, L.p3AlterVerein);
      signature(p3, sigErz || sigSpieler, L.p3Unterschrift, datum);
    }

    doc.setTitle(`Antrag auf Spielberechtigung – ${data.vorname} ${data.nachname}`);
    return doc.save();
  }

  return { fill, formatDate, CLUB, LAYOUT };
});
