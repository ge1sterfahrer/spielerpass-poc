/* Geführte Eingabemaske für den BFV-Passantrag (Prototyp, läuft komplett im Browser). */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const val = (id) => $('#' + id).value.trim();
  const radio = (name) => ($(`input[name=${name}]:checked`) || {}).value || '';

  const STEPS = 5;
  let step = 1;
  let formOverride = null; // 'jugend' | 'erwachsene' | null = automatisch
  let pdfUrl = null;
  let pdfBytes = null;
  // Auf claude.ai läuft die Seite in einem abgeschirmten Rahmen: Downloads gehen dort nur
  // über die Plattform, und ein PDF lässt sich nicht in einem neuen Tab öffnen.
  const hosted = !!(window.claude && typeof window.claude.use === 'function');

  // ---------- Altersklassen ----------
  // Das Spieljahr beginnt am 1. Juli. Stichtag ist der 1. Januar: Jugend ist, wer im Jahr
  // des Saisonbeginns höchstens 18 wird (A-Jugend). Ab der D-Jugend (11 oder älter)
  // unterschreibt die Spielerin/der Spieler selbst mit.
  const today = new Date();
  const seasonYear = today.getMonth() >= 6 ? today.getFullYear() : today.getFullYear() - 1;
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  $('#geburtsdatum').max = todayIso;

  const birthYear = () => { const v = val('geburtsdatum'); return v ? +v.slice(0, 4) : null; };
  const autoForm = () => { const y = birthYear(); return y && seasonYear - y <= 18 ? 'jugend' : 'erwachsene'; };
  const formType = () => formOverride || autoForm();
  const isMinor = () => {
    const v = val('geburtsdatum'); if (!v) return false;
    const d18 = new Date(+v.slice(0, 4) + 18, +v.slice(5, 7) - 1, +v.slice(8, 10));
    return d18 > today;
  };
  const playerSigns = () => (formType() === 'jugend' ? seasonYear - birthYear() >= 11 : !isMinor());
  const guardianSigns = () => formType() === 'jugend' || isMinor();

  // ---------- Unterschriftsfelder ----------
  class SigPad {
    constructor(canvas) {
      this.c = canvas; this.ctx = canvas.getContext('2d'); this.strokes = []; this.cur = null;
      canvas.addEventListener('pointerdown', (e) => {
        e.preventDefault(); canvas.setPointerCapture(e.pointerId);
        this.cur = [this.pt(e)]; this.strokes.push(this.cur); this.draw();
        canvas.parentElement.classList.add('signed');
        clearError(canvas.closest('.sig'));
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!this.cur) return;
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        for (const ev of evs.length ? evs : [e]) this.cur.push(this.pt(ev));
        this.draw();
      });
      const end = () => { this.cur = null; };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointercancel', end);
      new ResizeObserver(() => this.resize()).observe(canvas);
    }
    pt(e) { const r = this.c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; }
    resize() {
      const r = this.c.getBoundingClientRect(); if (!r.width) return;
      const dpr = window.devicePixelRatio || 1;
      this.c.width = Math.round(r.width * dpr); this.c.height = Math.round(r.height * dpr);
      this.draw();
    }
    paint(ctx, w, h, lw) {
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = ctx.fillStyle = '#0a1a55';
      for (const s of this.strokes) {
        if (s.length === 1) { ctx.beginPath(); ctx.arc(s[0][0] * w, s[0][1] * h, lw / 2, 0, 7); ctx.fill(); continue; }
        ctx.beginPath(); ctx.moveTo(s[0][0] * w, s[0][1] * h);
        for (let i = 1; i < s.length; i++) ctx.lineTo(s[i][0] * w, s[i][1] * h);
        ctx.stroke();
      }
    }
    draw() { this.paint(this.ctx, this.c.width, this.c.height, Math.max(2, this.c.width / 240)); }
    clear() { this.strokes = []; this.draw(); this.c.parentElement.classList.remove('signed'); }
    // eine Unterschrift muss mehr sein als ein versehentlicher Tipper
    get signed() { return this.strokes.reduce((n, s) => n + s.length, 0) >= 8; }
    // PNG mit transparentem Hintergrund, auf die Unterschrift zugeschnitten
    toCanvas() {
      const W = 900, H = 300, pad = 12;
      let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
      for (const s of this.strokes) for (const [x, y] of s) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const full = document.createElement('canvas'); full.width = W; full.height = H;
      this.paint(full.getContext('2d'), W, H, 5);
      const cx = Math.max(0, x0 * W - pad), cy = Math.max(0, y0 * H - pad);
      const cw = Math.min(W, x1 * W + pad) - cx, ch = Math.min(H, y1 * H + pad) - cy;
      const out = document.createElement('canvas'); out.width = Math.max(1, Math.round(cw)); out.height = Math.max(1, Math.round(ch));
      out.getContext('2d').drawImage(full, cx, cy, cw, ch, 0, 0, out.width, out.height);
      return out;
    }
  }
  const pads = {};
  $$('canvas[data-pad]').forEach((c) => { pads[c.dataset.pad] = new SigPad(c); });
  $$('[data-clear]').forEach((b) => b.addEventListener('click', () => pads[b.dataset.clear].clear()));

  const canvasBytes = (canvas) => new Promise((res) => canvas.toBlob(async (b) => res(new Uint8Array(await b.arrayBuffer())), 'image/png'));

  // ---------- Unterschrift und Stempel des Vereins ----------
  // Liegen assets/vereinsunterschrift.png bzw. assets/vereinsstempel.png vor, werden sie verwendet,
  // sonst deutlich erkennbare Platzhalter.
  async function clubImage(file, placeholder) {
    try {
      const r = await fetch('assets/' + file);
      if (r.ok && (r.headers.get('content-type') || '').includes('png')) return new Uint8Array(await r.arrayBuffer());
    } catch (e) { /* Platzhalter verwenden */ }
    return canvasBytes(placeholder());
  }
  function placeholderSignature() {
    const c = document.createElement('canvas'); c.width = 600; c.height = 220; const x = c.getContext('2d');
    x.strokeStyle = '#0a1a55'; x.lineWidth = 5; x.lineCap = 'round'; x.beginPath();
    x.moveTo(30, 150); x.bezierCurveTo(70, 20, 110, 20, 100, 150); x.bezierCurveTo(95, 200, 160, 60, 190, 110);
    x.bezierCurveTo(215, 160, 240, 60, 270, 120); x.bezierCurveTo(300, 175, 330, 70, 370, 115); x.bezierCurveTo(420, 165, 470, 95, 570, 105);
    x.stroke();
    x.fillStyle = '#0a1a55'; x.font = '26px sans-serif'; x.fillText('Muster-Unterschrift Verein', 150, 205);
    return c;
  }
  function placeholderStamp() {
    const c = document.createElement('canvas'); c.width = 620; c.height = 300; const x = c.getContext('2d');
    x.strokeStyle = x.fillStyle = '#1b3fa0'; x.lineWidth = 8; x.strokeRect(8, 8, 604, 284);
    x.textAlign = 'center'; x.font = 'bold 42px sans-serif'; x.fillText('SV Coburg-Ketschendorf', 310, 95);
    x.font = 'bold 44px sans-serif'; x.fillText('1946 e.V.', 310, 160);
    x.font = '38px sans-serif'; x.fillText('MUSTER-STEMPEL', 310, 240);
    return c;
  }

  // ---------- Fehleranzeige ----------
  function setError(el, msg) {
    if (!el) return;
    el.classList.add('invalid');
    let e = $('.err', el);
    if (!e) { e = document.createElement('p'); e.className = 'err'; e.setAttribute('role', 'alert'); el.appendChild(e); }
    e.textContent = msg;
  }
  function clearError(el) { if (!el) return; el.classList.remove('invalid'); const e = $('.err', el); if (e) e.remove(); }
  const wrap = (id) => { const el = $('#' + id); return el.closest('.field') || el.closest('fieldset') || el.closest('.check') || el; };
  $('#form').addEventListener('input', (e) => clearError(e.target.closest('.field, fieldset, .check')));

  // ---------- Prüfung je Schritt ----------
  function validate(n) {
    const errs = [];
    const need = (id, msg) => { if (!val(id)) errs.push([wrap(id), msg]); };
    if (n === 1) {
      need('vorname', 'Bitte gib den Vornamen ein.');
      need('nachname', 'Bitte gib den Familiennamen ein.');
      const g = val('geburtsdatum');
      if (!g) errs.push([wrap('geburtsdatum'), 'Bitte gib das Geburtsdatum ein.']);
      else if (g > todayIso || g < '1930-01-01') errs.push([wrap('geburtsdatum'), 'Dieses Geburtsdatum kann nicht stimmen.']);
      else if (today.getFullYear() - +g.slice(0, 4) < 3) errs.push([wrap('geburtsdatum'), 'Bitte gib das Geburtsdatum der Spielerin/des Spielers ein, nicht das heutige Datum.']);
      if (!radio('geschlecht')) errs.push([$('#fs-geschlecht'), 'Bitte wähle eine Angabe aus.']);
      need('geburtsort', 'Bitte gib den Geburtsort ein.');
      need('staat', 'Bitte gib die Staatsangehörigkeit ein.');
    }
    if (n === 2) {
      need('strasse', 'Bitte gib Straße und Hausnummer ein.');
      if (!/^\d{5}$/.test(val('plz'))) errs.push([wrap('plz'), 'Die PLZ hat 5 Ziffern.']);
      need('ort', 'Bitte gib den Wohnort ein.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val('email'))) errs.push([wrap('email'), 'Bitte gib eine gültige E-Mail-Adresse ein.']);
    }
    if (n === 3) {
      const w = radio('wechsel');
      if (!w) errs.push([$('#fs-wechsel'), 'Bitte wähle eine Antwort aus.']);
      if (w === 'ja') {
        need('letzterVerein', 'Bitte gib den Namen des letzten Vereins ein.');
        const p = val('passnummer').replace(/\D/g, '');
        if (val('passnummer') && p.length !== 8) errs.push([wrap('passnummer'), 'Die Passnummer hat 8 Ziffern. Wenn du sie nicht kennst, lass das Feld leer.']);
        if (!$('#abmeldung').checked) errs.push([$('#chk-abmeldung'), 'Ohne diese Erlaubnis können wir den Vereinswechsel nicht beantragen.']);
      }
      if (radio('sperre') === 'ja') {
        need('sperreVon', 'Bitte gib an, seit wann die Sperre läuft.');
        if (val('sperreVon') && val('sperreBis') && val('sperreBis') < val('sperreVon')) errs.push([wrap('sperreBis'), 'Das Ende liegt vor dem Beginn.']);
      }
      if (radio('ausland') === 'ja') need('auslandOrt', 'Bitte gib den letzten Wohnort im Ausland ein.');
    }
    if (n === 4) {
      if (guardianSigns()) {
        need('erzName', 'Bitte gib den Namen der/des Erziehungsberechtigten ein.');
        if (!pads.erz.signed) errs.push([$('#sig-erz'), 'Bitte unterschreibe im Feld.']);
      }
      if (playerSigns() && !pads.spieler.signed) errs.push([$('#sig-spieler'), 'Bitte unterschreibe im Feld.']);
      if (!$('#richtig').checked) errs.push([$('#chk-richtig'), 'Bitte bestätige die Angaben.']);
      if (!$('#daten').checked) errs.push([$('#chk-daten'), 'Ohne diese Einwilligung kann der BFV keinen Pass ausstellen.']);
    }
    $$(`section[data-step="${n}"] .invalid`).forEach(clearError);
    errs.forEach(([el, msg]) => setError(el, msg));
    if (errs.length) {
      const first = errs[0][0];
      first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const f = $('input, select, canvas', first); if (f) f.focus({ preventScroll: true });
    }
    return !errs.length;
  }

  // ---------- Daten einsammeln ----------
  function collect() {
    const wechsel = radio('wechsel') === 'ja';
    const sperre = radio('sperre') === 'ja';
    const ausland = radio('ausland') === 'ja';
    return {
      vorname: val('vorname'), nachname: val('nachname'), geburtsdatum: val('geburtsdatum'), geschlecht: radio('geschlecht'),
      geburtsort: val('geburtsort'), staat: val('staat'),
      strasse: val('strasse'), plz: val('plz'), ort: val('ort'), email: val('email'),
      wechsel, letzterVerein: wechsel ? val('letzterVerein') : '', passnummer: wechsel ? val('passnummer').replace(/\D/g, '') : '',
      status: wechsel ? radio('status') : '',
      sperre, sperreVon: sperre ? val('sperreVon') : '', sperreBis: sperre ? val('sperreBis') : '',
      ausland, auslandOrt: ausland ? val('auslandOrt') : '', auslandVerein: ausland ? val('auslandVerein') : '',
      erzName: guardianSigns() ? val('erzName') : '',
      datum: todayIso,
    };
  }

  // ---------- Abhängige Bereiche ----------
  function refresh() {
    const type = formType();
    const kind = guardianSigns();
    $$('[data-du]').forEach((el) => { el.textContent = kind ? el.dataset.kind : el.dataset.du; });

    const info = $('#formInfo');
    if (birthYear()) {
      info.hidden = false;
      $('#formInfoText').textContent = type === 'jugend'
        ? 'Wir verwenden den Antrag für Juniorinnen und Junioren. '
        : 'Wir verwenden den Antrag für Erwachsene (Herren, Frauen, Senioren). ';
      $('#formToggle').textContent = type === 'jugend' ? 'Stattdessen Erwachsenen-Antrag' : 'Stattdessen Jugend-Antrag';
    } else info.hidden = true;

    $('#ausweisHinweis').hidden = !val('staat') || /^deutsch/i.test(val('staat'));
    $('#wechselBox').hidden = radio('wechsel') !== 'ja';
    $('#fs-status').hidden = type !== 'erwachsene';
    $('#sperreBox').hidden = radio('sperre') !== 'ja';
    $('#auslandBox').hidden = radio('ausland') !== 'ja';

    const p = playerSigns();
    $('#erzNameField').hidden = !kind;
    $('#sig-erz').hidden = !kind;
    $('#sig-spieler').hidden = !p;
    $('#sigLead').textContent = kind
      ? (p ? 'Bei Minderjährigen unterschreiben ein Elternteil und die Spielerin oder der Spieler selbst. Am besten direkt am Handy oder Tablet.'
           : 'Bei Kindern bis zur E-Jugend unterschreibt nur ein Elternteil. Am besten direkt am Handy oder Tablet.')
      : 'Unterschreibe mit dem Finger oder einem Stift – am besten direkt am Handy oder Tablet.';
    $('#spielerSigHint').textContent = kind && p ? `Hier unterschreibt ${val('vorname') || 'dein Kind'} selbst.` : '';
  }
  $('#form').addEventListener('change', refresh);
  $('#staat').addEventListener('input', refresh);
  $('#formToggle').addEventListener('click', () => {
    formOverride = formType() === 'jugend' ? 'erwachsene' : 'jugend';
    if (formOverride === autoForm()) formOverride = null;
    refresh();
  });
  $('#geburtsdatum').addEventListener('change', () => { formOverride = null; refresh(); });
  $('#passnummer').addEventListener('input', (e) => {
    const d = e.target.value.replace(/\D/g, '').slice(0, 8);
    e.target.value = d.length > 4 ? d.slice(0, 4) + '-' + d.slice(4) : d;
  });
  $('#plz').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 5); });

  // ---------- Zusammenfassung ----------
  const fmt = BFVFill.formatDate;
  function renderSummary() {
    const d = collect();
    const box = $('#summary'); box.textContent = '';
    const section = (title, toStep, rows) => {
      const h = document.createElement('h3'); h.textContent = title;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.textContent = 'Ändern';
      b.addEventListener('click', () => go(toStep));
      h.appendChild(b); box.appendChild(h);
      const dl = document.createElement('dl');
      for (const [k, v] of rows) {
        if (v === '' || v == null) continue;
        const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = k;
        if (v instanceof Node) dd.appendChild(v); else dd.textContent = v;
        row.append(dt, dd); dl.appendChild(row);
      }
      box.appendChild(dl);
    };
    const sigImg = (pad) => { const i = new Image(); i.src = pad.toCanvas().toDataURL(); i.alt = 'Unterschrift'; return i; };

    section('Spieler/in', 1, [
      ['Name', `${d.vorname} ${d.nachname}`], ['Geburtsdatum', fmt(d.geburtsdatum)],
      ['Geschlecht', d.geschlecht === 'w' ? 'weiblich' : 'männlich'], ['Geburtsort', d.geburtsort], ['Staatsangehörigkeit', d.staat],
      ['Antrag', formType() === 'jugend' ? 'Juniorinnen/Junioren' : 'Erwachsene'],
    ]);
    section('Adresse und Kontakt', 2, [['Adresse', `${d.strasse}, ${d.plz} ${d.ort}`], ['E-Mail', d.email]]);
    section('Fußball', 3, [
      ['Art des Antrags', d.wechsel ? 'Vereinswechsel' : 'Erstausstellung (erster Spielerpass)'],
      ['Letzter Verein', d.letzterVerein], ['Passnummer', d.passnummer ? d.passnummer.slice(0, 4) + '-' + d.passnummer.slice(4) : ''],
      ['Status', formType() === 'erwachsene' ? { amateur: 'Amateur', vertrag: 'Vertragsspieler', lizenz: 'Lizenzspieler' }[d.status] : ''],
      ['Abmeldung beim alten Verein', d.wechsel ? 'durch den SV Coburg-Ketschendorf erlaubt' : ''],
      ['Sperre / Verfahren', d.sperre ? `ja, von ${fmt(d.sperreVon)}${d.sperreBis ? ' bis ' + fmt(d.sperreBis) : ''}` : 'nein'],
      ['Letzter Wohnort im Ausland', d.auslandOrt], ['Letzter Verein im Ausland', d.auslandVerein],
    ]);
    section('Unterschriften', 4, [
      ['Erziehungsberechtigte/r', d.erzName],
      ['Unterschrift Erziehungsberechtigte/r', guardianSigns() ? sigImg(pads.erz) : ''],
      ['Unterschrift Spieler/in', playerSigns() ? sigImg(pads.spieler) : ''],
      ['Datum', fmt(d.datum)],
    ]);
  }

  // ---------- Navigation ----------
  function go(n) {
    step = n;
    $$('section[data-step]').forEach((s) => s.classList.toggle('active', +s.dataset.step === n));
    $$('#progress i').forEach((i, k) => i.classList.toggle('done', k < Math.min(n, STEPS)));
    $('#nav').hidden = n > STEPS;
    $('#back').hidden = n === 1;
    $('#next').textContent = n === STEPS ? 'Antrag abschicken' : 'Weiter';
    refresh();
    if (n === 4) Object.values(pads).forEach((p) => p.resize());
    if (n === 5) renderSummary();
    window.scrollTo({ top: 0 });
    const h = $(`section[data-step="${n}"] h2`); if (h) h.focus({ preventScroll: true });
  }
  $('#back').addEventListener('click', () => go(step - 1));
  $('#next').addEventListener('click', async () => {
    if (step < STEPS) { if (validate(step)) go(step + 1); return; }
    for (let i = 1; i <= 4; i++) if (!validate(i)) { go(i); validate(i); return; }
    await submit();
  });
  $('#form').addEventListener('submit', (e) => e.preventDefault());
  $('#form').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input:not([type=checkbox]):not([type=radio])')) { e.preventDefault(); $('#next').click(); }
  });
  $('#restart').addEventListener('click', () => location.reload());

  // ---------- PDF erzeugen ----------
  async function submit() {
    const btn = $('#next'), err = $('#submitErr');
    btn.disabled = true; btn.textContent = 'Antrag wird erstellt …'; err.hidden = true;
    try {
      const form = formType();
      const data = collect();
      const load = async (url) => {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`${url} konnte nicht geladen werden (${r.status})`);
        return new Uint8Array(await r.arrayBuffer());
      };
      const [template, fontBytes, verein, stempel] = await Promise.all([
        load(`assets/antrag-${form}.pdf`), load('assets/DejaVuSans.ttf'),
        clubImage('vereinsunterschrift.png', placeholderSignature), clubImage('vereinsstempel.png', placeholderStamp),
      ]);
      const images = {
        verein, stempel,
        spieler: playerSigns() ? await canvasBytes(pads.spieler.toCanvas()) : null,
        erz: guardianSigns() ? await canvasBytes(pads.erz.toCanvas()) : null,
      };
      const bytes = await BFVFill.fill({ PDFLib, fontkit, template, fontBytes, form, data, images });

      // Hier würde das fertige System das PDF an den Server geben, der es per E-Mail verschickt.
      pdfBytes = bytes;
      $('#preview').hidden = hosted;
      $('#dlMsg').hidden = true;
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      pdfUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const safe = (s) => s.normalize('NFKD').replace(/[^\w-]+/g, '');
      $('#download').href = pdfUrl;
      $('#download').download = `Spielberechtigung_${safe(data.nachname)}_${safe(data.vorname)}.pdf`;
      $('#preview').href = pdfUrl;
      $('#doneText').textContent = `Wir haben den Antrag für ${data.vorname} ${data.nachname} erhalten. Eine Kopie für deine Unterlagen geht an ${data.email}. Der Verein kümmert sich um den Rest und meldet sich, sobald der Pass da ist.`;
      go(6);
    } catch (e) {
      console.error(e);
      err.textContent = 'Der Antrag konnte nicht erstellt werden. Bitte versuch es noch einmal. (' + e.message + ')';
      err.hidden = false;
    } finally {
      btn.disabled = false; btn.textContent = 'Antrag abschicken';
    }
  }

  $('#download').addEventListener('click', async (e) => {
    if (!hosted) return; // normaler Browser-Download über den Link
    e.preventDefault();
    const msg = $('#dlMsg');
    const filename = e.currentTarget.download;
    const say = (t) => { msg.textContent = t; msg.hidden = false; };
    try {
      const downloads = await window.claude.use('downloads');
      if (!downloads) { say('In dieser Ansicht kann das PDF nicht gespeichert werden.'); return; }
      await downloads.save({ filename, data: new Blob([pdfBytes], { type: 'application/pdf' }) });
      say('Das PDF wurde gespeichert.');
    } catch (err) {
      say(err && err.code === 'declined' ? 'Speichern abgebrochen.' : 'Das PDF konnte hier nicht gespeichert werden.');
    }
  });

  // nur für Tests im Prototyp
  window.__bfv = { pads, go, collect, formType };
  go(1);
})();
