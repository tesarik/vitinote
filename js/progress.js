// Postup prací: rozpracované činnosti na vinicích (karta na Přehledu) a stránka #/postup.
// Zápis běžné práce má `progress`: 'open' (pokračuje se) | 'finished' (celá vinice hotová); bez něj (starší zápisy) se do postupu nepočítá.
// Kolo (run) = zápisy jedné činnosti na jedné vinici až po ten, kterým je vinice hotová. Může přejít přes konec roku.
import { addDays, byId, esc, fmtDate, fmtNum, isPlanned, options } from './util.js';
import { activityName, db, inPeriod, isPrep, kindOf, placeName, vineCount, workEnd, workHours, workPlaces } from './data.js';
import { progressActivity, selectedYear } from './view-state.js';

// Ve stejný den je zápis „hotovo“ poslední, ať dodatečný zápis z téhož dne neotevře nové kolo.
const byTime = (a, b) => workEnd(a).localeCompare(workEnd(b)) || (a.progress === 'finished') - (b.progress === 'finished')
  || (a.created || 0) - (b.created || 0);

export function workRuns(works = db.works) {
  const open = new Map(), runs = [];
  for (const w of works.filter(x => x.progress && !isPlanned(x) && kindOf(x) === 'work').sort(byTime)) {
    const key = `${w.vineyardId}|${w.activityId}`;
    let run = open.get(key);
    if (!run) {
      run = { vineyardId: w.vineyardId, activityId: w.activityId, works: [], finished: false };
      open.set(key, run);
      runs.push(run);
    }
    run.works.push(w);
    if (w.progress === 'finished') { run.finished = true; open.delete(key); }
  }
  return runs;
}
// Zápisy, jejichž vinice je stále rozpracovaná (zápis 'open' z už dokončeného kola sem nepatří).
export const openWorkIds = () => new Set(workRuns().filter(r => !r.finished).flatMap(r => r.works.map(w => w.id)));
const lastOf = run => run.works.at(-1);
const byLastDesc = (a, b) => workEnd(lastOf(b)).localeCompare(workEnd(lastOf(a)));

function runDays(run) {
  const days = new Set();
  for (const w of run.works) for (let d = w.date; d <= workEnd(w); d = addDays(d, 1)) days.add(d);
  return days.size;
}
const daysLabel = n => `${n} ${n === 1 ? 'den' : n < 5 ? 'dny' : 'dní'}`;

function runMeta(run) {
  const hours = run.works.reduce((s, w) => s + workHours(w), 0);
  const vines = run.works.reduce((s, w) => s + (+w.vinesDone || 0), 0);
  const total = vineCount(byId(db.vineyards, run.vineyardId));
  return [
    daysLabel(runDays(run)), hours ? `${fmtNum(hours, 1)} h` : '',
    `${run.finished ? 'hotovo' : 'naposledy'} ${fmtDate(workEnd(lastOf(run)))}`,
    vines && !run.finished ? `zapsáno ${fmtNum(vines, 0)}${total ? ` z ${fmtNum(total, 0)}` : ''} keřů` : '',
  ].filter(Boolean).join(' · ');
}

const runItem = (run, { showActivity = true } = {}) => `
  <li class="item item-run" data-action="go" data-href="#/vinice/${esc(run.vineyardId)}">
    <div class="item-main">
      <div class="item-title">${showActivity ? `<span class="badge">${esc(activityName(run))}</span>` : ''}${esc(placeName(byId(db.vineyards, run.vineyardId)))}</div>
      <div class="item-meta">${runMeta(run)}</div>
    </div>
    ${run.finished ? '' : `<div class="item-actions">
      <button class="btn sm" data-action="quick-work" data-vineyard="${esc(run.vineyardId)}" data-activity="${esc(run.activityId)}">Pokračovat</button>
      <button class="btn sm ok" data-action="finish-run" data-id="${esc(lastOf(run).id)}" title="Celá vinice je hotová">✓ Hotovo</button>
    </div>`}
  </li>`;

const knownRuns = () => workRuns().filter(r => byId(db.vineyards, r.vineyardId));

export function renderOpenRuns() {
  const runs = knownRuns().filter(r => !r.finished).sort(byLastDesc);
  return runs.length ? `
    <div class="card" id="open-runs">
      <div class="page-head"><h2>Rozpracováno</h2><a href="#/postup">Postup prací →</a></div>
      <ul class="list">${runs.map(r => runItem(r)).join('')}</ul>
    </div>` : '';
}

// Která vinice je u vybrané činnosti hotová, rozpracovaná a nezačatá ve vybraném roce.
export function renderProgress() {
  const activities = db.activities.filter(a => a.kind === 'work' && (!a.hidden || a.id === progressActivity));
  const all = knownRuns();
  const activityId = activities.some(a => a.id === progressActivity) ? progressActivity
    : [...all].sort(byLastDesc).find(r => activities.some(a => a.id === r.activityId))?.activityId ?? activities[0]?.id;
  const last = new Map();
  for (const r of all) if (r.activityId === activityId && r.works.some(w => inPeriod(w, selectedYear))) last.set(r.vineyardId, r);
  const runs = [...last.values()].sort(byLastDesc);
  const open = runs.filter(r => !r.finished), done = runs.filter(r => r.finished);
  const rest = workPlaces().filter(v => !isPrep(v) && !last.has(v.id));
  // Starší zápisy bez stavu: vinice zůstane mezi nezačatými, ale s upozorněním.
  const untracked = id => db.works.some(w => w.vineyardId === id && w.activityId === activityId && !w.progress && !isPlanned(w) && inPeriod(w, selectedYear));
  const card = (id, title, items) => items.length ? `<div class="card" id="${id}"><h2>${title} (${items.length})</h2><ul class="list">${items.join('')}</ul></div>` : '';
  return `
    <p><a href="#/prace">← Práce</a></p>
    <h1>Postup prací ${selectedYear}</h1>
    <div class="field"><label for="progress-activity">Činnost</label>
      <select id="progress-activity" data-progress-activity>${options(activities, activityId)}</select></div>
    ${card('runs-open', 'Rozpracováno', open.map(r => runItem(r, { showActivity: false })))}
    ${card('runs-rest', 'Nezačato', rest.map(v => `
      <li class="item item-run">
        <div class="item-main"><div class="item-title">${esc(placeName(v))}</div>
          <div class="item-meta">${[v.area ? `${fmtNum(v.area, 4)} ha` : '', vineCount(v) ? `${fmtNum(vineCount(v), 0)} keřů` : '', untracked(v.id) ? 'je zapsaná práce bez stavu' : ''].filter(Boolean).join(' · ')}</div></div>
        <div class="item-actions"><button class="btn sm" data-action="quick-work" data-vineyard="${esc(v.id)}" data-activity="${esc(activityId)}">Zapsat</button></div>
      </li>`))}
    ${card('runs-done', 'Hotovo', done.map(r => runItem(r, { showActivity: false })))}`;
}
