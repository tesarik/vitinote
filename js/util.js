// Obecné pomocné funkce: DOM, datumy, čísla, formátování, CSV, <option>.

export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
export const pad = n => String(n).padStart(2, '0');
export const toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => toISO(new Date());
export const thisMonth = () => today().slice(0, 7);
export const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return toISO(d); };
export const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5);
export const fmtDate = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${+d}. ${+m}. ${y}`; };
export const fmtMonth = ym => { const [y, m] = ym.split('-'); return new Date(+y, +m - 1, 1).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' }); };
export const WEEKDAYS = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const dateOf = iso => new Date(iso + 'T00:00:00');
// Den v týdnu 0 = pondělí … 6 = neděle.
export const weekday = iso => (dateOf(iso).getDay() + 6) % 7;
// Číslo týdne podle ISO 8601 (týden s prvním čtvrtkem roku je 1.).
export function isoWeek(iso) {
  const d = dateOf(iso);
  d.setDate(d.getDate() + 3 - weekday(iso));
  const firstThursday = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d - firstThursday) / 864e5 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
}
export const fmtNum = (v, digits = 2) => (+v || 0).toLocaleString('cs-CZ', { maximumFractionDigits: digits });
// Číslo do pole formuláře s desetinnou čárkou (parseNum přijímá obojí).
export const numVal = v => (v == null ? '' : String(v).replace('.', ','));
export const parseNum = v => { const n = parseFloat(String(v ?? '').replace(',', '.').replace(/\s/g, '')); return Number.isFinite(n) ? n : null; };
// Rozdělí množství (hodiny) podle výměr na setiny tak, aby součet přesně seděl.
// Když některá výměra chybí, dělí se rovným dílem.
export function splitByArea(total, areas) {
  if (total == null) return areas.map(() => null);
  const weights = areas.every(a => +a > 0) ? areas.map(Number) : areas.map(() => 1);
  const sum = weights.reduce((s, w) => s + w, 0);
  const cents = Math.round(total * 100);
  let used = 0, cum = 0;
  return weights.map(w => {
    cum += w;
    const part = Math.round(cents * cum / sum) - used;
    used += part;
    return part / 100;
  });
}
export const byId = (list, id) => list.find(x => x.id === id);
export const sortByName = list => [...list].sort((a, b) => a.name.localeCompare(b.name, 'cs'));
export const isPlanned = w => w.status === 'planned';
export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2500);
}

export function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// CSV pro český Excel: středník jako oddělovač, BOM kvůli diakritice, desetinná čárka.
export function toCsv(rows) {
  const cell = v => {
    const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '');
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map(r => r.map(cell).join(';')).join('\r\n');
}
export const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const options = (list, selected, { empty } = {}) =>
  (empty !== undefined ? `<option value="">${esc(empty)}</option>` : '') +
  list.map(o => {
    const [value, label] = typeof o === 'string' ? [o, o] : [o.id, o.name];
    return `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
  }).join('');
