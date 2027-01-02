// Rychlý zápis běžné práce: činnost, vinice, hodiny lidí a jestli je vinice hotová.
// Ošetření a sklizeň potřebují další údaje, proto se po jejich výběru otevře podrobný formulář.
import { $, $$, byId, esc, fold, isPlanned, parseNum, sortByName, toast, today, uid } from '../util.js';
import { db, placeName, PROGRESS_NAMES, selectableActivities, sortWorksDesc, workPlaces } from '../data.js';
import { save } from '../storage.js';
import { form, openForm } from '../dialog.js';
import { addWorks, formVineyardIds, showWorkYear, syncVinesDone, vinesDoneField, workForm } from './work.js';

const SHOWN = 6;

// Vybrané a naposledy použité položky dopředu, zbytek v původním pořadí.
const recentFirst = (list, ids) => {
  const rank = new Map([...new Set(ids)].map((id, i) => [id, i]));
  return [...list].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || 0);
};

const chips = (type, name, list, selected, more) => {
  const chip = o => `<label class="pick"><input type="${type}" name="${name}" value="${esc(o.id)}"${o.id === selected ? ' checked' : ''}><span>${esc(o.name)}</span></label>`;
  return `<div class="picks">${list.slice(0, SHOWN).map(chip).join('')}</div>
    ${list.length > SHOWN ? `<details class="more"><summary>${more} (${list.length - SHOWN})</summary><div class="picks">${list.slice(SHOWN).map(chip).join('')}</div></details>` : ''}`;
};

const typedWorkers = () => $$('.row-quick-worker[data-id]', form)
  .map(r => ({ workerId: r.dataset.id, hours: parseNum($('input', r).value) }))
  .filter(e => e.hours != null);

// Nově napsaný pracovník: založí se, stejné jméno se použije znovu.
function newWorkerEntry() {
  const name = $('[name=new-worker]', form).value.trim();
  if (!name) return [];
  let p = db.workers.find(x => fold(x.name) === fold(name));
  if (!p) { p = { id: uid(), name, rate: null, note: '' }; db.workers.push(p); }
  return [{ workerId: p.id, hours: parseNum($('[name=new-hours]', form).value) }];
}
function mergeWorkers(list) {
  const out = new Map();
  for (const e of list) out.set(e.workerId, { workerId: e.workerId, hours: out.has(e.workerId) ? (out.get(e.workerId).hours || 0) + (e.hours || 0) : e.hours });
  return [...out.values()];
}

// Přechod do podrobného formuláře s tím, co už je vyplněné.
export function quickToFull() {
  const known = db.workers.length;
  const workers = mergeWorkers([...typedWorkers(), ...newWorkerEntry()]);
  if (db.workers.length > known) save();
  workForm(null, { draft: {
    date: $('[name=date]', form).value || today(),
    activityId: $('[name=activityId]:checked', form)?.value ?? selectableActivities()[0]?.id,
    vineyardIds: formVineyardIds(), workers,
    progress: $('[name=progress]:checked', form)?.value, vinesDone: parseNum($('[name=vinesDone]', form).value),
  } });
}

export function quickWorkForm({ vineyardId = '', activityId = '' } = {}) {
  if (!db.vineyards.length) return workForm(null);
  const recent = sortWorksDesc(db.works.filter(w => !isPlanned(w)));
  const activities = recentFirst(selectableActivities(activityId), [activityId, ...recent.map(w => w.activityId)]);
  const places = recentFirst(workPlaces().map(v => ({ id: v.id, name: placeName(v) })), [vineyardId, ...recent.map(w => w.vineyardId)]);
  const workers = recentFirst(sortByName(db.workers), recent.flatMap(w => (w.workers || []).map(e => e.workerId)));
  openForm({
    title: 'Zapsat práci',
    body: `
      <fieldset><legend>Činnost *</legend>${chips('radio', 'activityId', activities, activityId, 'Další činnosti')}</fieldset>
      <fieldset><legend>Vinice *</legend>${chips('checkbox', 'vineyards', places, vineyardId, 'Další vinice')}
        <p class="small muted" id="quick-split" hidden>Hodiny zadej celkem, rozdělí se mezi vinice podle výměry.</p></fieldset>
      <fieldset><legend>Kdo a kolik hodin</legend><div class="rows">
        ${workers.map(p => `<div class="row row-quick-worker" data-id="${esc(p.id)}"><span class="quick-name">${esc(p.name)}</span>
          <input inputmode="decimal" placeholder="hodin" aria-label="Hodiny – ${esc(p.name)}"></div>`).join('')}
        <div class="row row-quick-worker"><input name="new-worker" class="quick-name" placeholder="+ nové jméno" aria-label="Nový pracovník">
          <input name="new-hours" inputmode="decimal" placeholder="hodin" aria-label="Hodiny nového pracovníka"></div>
      </div></fieldset>
      <fieldset><legend>Stav</legend>${chips('radio', 'progress', Object.entries(PROGRESS_NAMES).map(([id, name]) => ({ id, name })), 'open')}
        ${vinesDoneField()}</fieldset>
      <div class="field"><label>Datum *</label><input type="date" name="date" required value="${today()}"></div>
      <button type="button" class="btn sm" data-action="full-work">Podrobnosti (stroje, poznámka, více dní…)</button>`,
    onInit: () => {
      $$('[name=activityId]', form).forEach(el => el.addEventListener('change', () => {
        if (byId(db.activities, el.value)?.kind !== 'work') quickToFull();
      }));
      const sync = () => { syncVinesDone(); $('#quick-split').hidden = formVineyardIds().length < 2; };
      $$('[name=vineyards]', form).forEach(el => el.addEventListener('change', sync));
      sync();
    },
    onSubmit: get => {
      const vineyardIds = formVineyardIds();
      if (!get('activityId')) { toast('Vyber činnost.'); return false; }
      if (!vineyardIds.length) { toast('Vyber aspoň jednu vinici.'); return false; }
      if (!get('date')) { toast('Vyplň datum.'); return false; }
      if (get('new-hours') && !get('new-worker')) { toast('Doplň jméno nového pracovníka.'); return false; }
      addWorks({
        date: get('date'), dateTo: null, status: 'done', activityId: get('activityId'),
        workers: mergeWorkers([...typedWorkers(), ...newWorkerEntry()]), machines: [], products: [],
        treatedArea: null, water: null, bbch: null, startTime: null, target: '', harvest: [], note: '',
        progress: get('progress'), vinesDone: vineyardIds.length === 1 ? parseNum(get('vinesDone')) : null,
      }, vineyardIds);
      showWorkYear(get('date'));
    },
  });
}
