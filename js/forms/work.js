// Formulář práce: pracovníci, přípravky s povoleným použitím, sklizeň po odrůdách.
import { $, $$, byId, daysBetween, esc, fmtDate, fmtNum, numVal, options, parseNum, sortByName, splitByArea, toast, today, uid } from '../util.js';
import { db, HARVEST_COLORS, phiInfo, placeName, PROGRESS_NAMES, productStatus, selectableActivities, sprayDates, vineCount, vineyardName, workPlaces, workState } from '../data.js';
import { convertDose, useLabel } from '../registry-por.js';
import { selectedYear, setYear } from '../view-state.js';
import { form, openForm } from '../dialog.js';
import { vineyardForm } from './vineyard.js';
import { bbchAllowed, limitsLabel, useLimits } from '../por-limits.js';

export const machineRow = (e = {}) => `
  <div class="row row-machine">
    <select name="m-id" aria-label="Stroj">${options(sortByName(db.machines), e.machineId, { empty: '— stroj —' })}</select>
    <input name="m-hours" inputmode="decimal" placeholder="mth" value="${numVal(e.hours)}" aria-label="Motohodiny">
    <button type="button" class="icon-btn" data-action="remove-row" aria-label="Odebrat">✕</button>
  </div>`;

export const workerRow = (e = {}) => `
  <div class="row row-worker">
    <select name="w-id" aria-label="Pracovník">${options(sortByName(db.workers), e.workerId, { empty: '— pracovník —' })}</select>
    <input name="w-hours" inputmode="decimal" placeholder="hodin" value="${numVal(e.hours)}" aria-label="Hodiny">
    <button type="button" class="icon-btn" data-action="remove-row" aria-label="Odebrat">✕</button>
  </div>`;

export const useOptions = (prod, selected) =>
  options((prod?.uses || []).map(u => ({ id: u.id, name: useLabel(u) })), selected, { empty: '— povolené použití (proti čemu) —' });

export const productRow = (p = {}) => {
  const prod = byId(db.products, p.productId);
  return `
  <div class="row row-product">
    <select name="p-id" aria-label="Přípravek">${options(sortByName(db.products), p.productId, { empty: '— přípravek —' })}</select>
    <input name="p-dose" inputmode="decimal" placeholder="dávka/ha" value="${numVal(p.dose)}" aria-label="Dávka na hektar">
    <button type="button" class="icon-btn" data-action="remove-row" aria-label="Odebrat">✕</button>
    <select name="p-use" aria-label="Povolené použití"${prod?.uses?.length ? '' : ' hidden'}>${useOptions(prod, p.useId)}</select>
  </div>`;
};

// Dávka podle povoleného použití (horní mez), pokud jde převést na jednotku přípravku.
export function applyUseDose(row) {
  const prod = byId(db.products, $('[name=p-id]', row).value);
  const use = prod?.uses?.find(u => u.id === $('[name=p-use]', row).value);
  const dose = use && convertDose(use.doseMax ?? use.doseMin, use.doseUnit);
  if (dose && dose.unit === prod.unit) $('[name=p-dose]', row).value = String(dose.dose).replace('.', ',');
}

export const harvestRow = (h = {}, names = []) => `
  <div class="row row-harvest">
    <select name="h-variety" aria-label="Odrůda" style="flex:3">${harvestVarietyOptions(names, h.color && !h.variety ? '#' + h.color : h.variety)}</select>
    <input name="h-kg" inputmode="decimal" placeholder="kg" value="${numVal(h.kg)}" aria-label="Množství (kg)">
    <input name="h-sugar" inputmode="decimal" placeholder="°NM" value="${numVal(h.sugar)}" aria-label="Cukernatost (°NM)">
    <button type="button" class="icon-btn" data-action="remove-row" aria-label="Odebrat">✕</button>
  </div>`;

// Hodnota „#white“ / „#red“ = souhrn bílých / modrých hroznů bez rozpisu po odrůdách.
export const harvestVarietyOptions = (names, selected = '') =>
  options([
    ...(selected && !selected.startsWith('#') && !names.includes(selected) ? [...names, selected] : names),
    ...Object.entries(HARVEST_COLORS).map(([id, name]) => ({ id: '#' + id, name: `${name} (souhrn)` })),
  ], selected, { empty: '— celá vinice —' });
const harvestFromRow = r => {
  const v = $('[name=h-variety]', r).value;
  return { variety: v.startsWith('#') ? '' : v, ...(v.startsWith('#') && { color: v.slice(1) }),
    kg: parseNum($('[name=h-kg]', r).value), sugar: parseNum($('[name=h-sugar]', r).value) };
};

// Vinice vybrané v otevřeném formuláři práce (nová práce: zaškrtávátka, úprava: select).
export function formVineyardIds() {
  const sel = $('select[name=vineyardId]', form);
  return sel ? [sel.value] : $$('input[name=vineyards]:checked', form).map(c => c.value);
}

export function formVarietyNames() {
  const ids = formVineyardIds();
  if (ids.length !== 1) return [];
  return [...new Set((byId(db.vineyards, ids[0])?.varieties || []).map(x => x.name))];
}

export function refreshHarvestVarieties() {
  const names = formVarietyNames();
  $$('select[name=h-variety]', form).forEach(sel => { sel.innerHTML = harvestVarietyOptions(names, sel.value); });
  const ids = formVineyardIds();
  const date = $('[name=date]', form).value;
  const block = ids.length === 1 && date && phiInfo(ids[0], { at: date, excludeId: form.dataset.workId });
  $('#harvest-hint').textContent = ids.length > 1 ? 'Sklizeň zapisuj pro každou vinici zvlášť – vyber jen jednu.'
    : block && block.until > date ? `⚠ Ochranná lhůta běží do ${fmtDate(block.until)} (${block.product.name}).` : '';
  // Ošetřená plocha jde zadat jen u jedné vinice; prázdná = celá výměra.
  const treated = $('[name=treatedArea]', form);
  const area = ids.length === 1 ? byId(db.vineyards, ids[0])?.area : null;
  treated.disabled = ids.length > 1;
  treated.placeholder = ids.length > 1 ? 'celé vinice' : area ? `celá: ${fmtNum(area, 4)} ha` : 'celá vinice';
}

// Kontrola povoleného použití z registru: počet aplikací za rok, odstup od minulé aplikace, fenofáze.
function sprayWarnings(products, vineyardIds, date, bbch, excludeId) {
  const warnings = [];
  for (const p of products) {
    const prod = byId(db.products, p.productId);
    const use = prod?.uses?.find(u => u.id === p.useId);
    if (!use) continue;
    const limits = useLimits(use);
    for (const vineyardId of vineyardIds) {
      const prior = sprayDates(vineyardId, p.productId, { year: date.slice(0, 4), excludeId });
      if (limits.maxApplications && prior.length >= limits.maxApplications) {
        warnings.push(`${prod.name}: na vinici ${vineyardName(vineyardId)} by to byla ${prior.length + 1}. aplikace v roce (povoleno max. ${limits.maxApplications}×).`);
      }
      const last = prior.filter(d => d <= date).at(-1);
      if (limits.minIntervalDays && last && daysBetween(last, date) < limits.minIntervalDays) {
        warnings.push(`${prod.name}: od minulé aplikace na vinici ${vineyardName(vineyardId)} (${fmtDate(last)}) uplyne jen ${daysBetween(last, date)} dní, odstup má být aspoň ${limits.minIntervalDays} dní.`);
      }
    }
    if (bbch != null && !bbchAllowed(limits.bbch, bbch)) {
      warnings.push(`${prod.name}: fenofáze BBCH ${bbch} je mimo povolené období (${limitsLabel({ ...limits, maxApplications: null, minIntervalDays: null })}).`);
    }
  }
  return warnings;
}

// Nepovinný počet hotových keřů u běžné práce.
export const vinesDoneField = (value = null) => `
  <div class="field" id="vines-done"><label>Hotových keřů <span class="muted">(nepovinné, stačí odhad)</span></label>
    <input name="vinesDone" inputmode="numeric" value="${numVal(value)}"></div>`;

// Nabídka stavů podle činnosti. „Provedeno“ bez postupu jen u ošetření a sklizně, nebo u staršího zápisu, který ho tak má.
const stateOptions = (kind, selected, legacy) => options([
  { id: 'planned', name: 'Plánováno' },
  ...(kind === 'work'
    ? [...Object.entries(PROGRESS_NAMES).map(([id, name]) => ({ id, name })), ...(legacy ? [{ id: 'done', name: 'Provedeno (bez stavu)' }] : [])]
    : [{ id: 'done', name: 'Provedeno' }]),
], selected);

// Počet keřů jde zadat jen u jedné vinice.
export function syncVinesDone() {
  const ids = formVineyardIds();
  const input = $('[name=vinesDone]', form);
  const total = ids.length === 1 ? vineCount(byId(db.vineyards, ids[0]) ?? {}) : 0;
  input.disabled = ids.length > 1;
  input.placeholder = ids.length > 1 ? 'jen u jedné vinice' : total ? `z ${fmtNum(total, 0)}` : '';
}

// Nová práce: záznam pro každou vinici. Hodiny lidí a strojů jsou zadané celkem za všechny vybrané vinice.
export function addWorks(fields, vineyardIds) {
  const areas = vineyardIds.map(id => byId(db.vineyards, id)?.area);
  const split = entries => entries.map(e => splitByArea(e.hours, areas));
  const workerParts = split(fields.workers), machineParts = split(fields.machines);
  const withPart = (entries, parts, i) => entries.map((e, n) => ({ ...e, hours: parts[n][i] }));
  vineyardIds.forEach((vineyardId, i) => {
    db.works.push({
      ...structuredClone(fields), id: uid(), vineyardId, created: Date.now(),
      ...(vineyardIds.length > 1 && { workers: withPart(fields.workers, workerParts, i), machines: withPart(fields.machines, machineParts, i) }),
    });
  });
  toast(vineyardIds.length > 1 ? `Zapsáno do ${vineyardIds.length} vinic.` : 'Práce zapsána.');
}

// Ať práce po uložení nezmizí z obrazovky: přepnout na její rok.
export function showWorkYear(date) {
  const workYear = date.slice(0, 4);
  if (workYear === selectedYear) return;
  setYear(workYear);
  toast(`Uloženo do roku ${workYear} – přepínám na něj.`);
}

// `draft` = rozepsané hodnoty z rychlého zápisu (vineyardIds může být víc).
export function workForm(w, { copy = false, vineyardId = '', planned = false, draft = null } = {}) {
  const isNew = !w || copy;
  const src = w || {};
  const data = copy
    ? { ...structuredClone(src), id: undefined, date: today(), dateTo: null, status: 'done', progress: 'open', vinesDone: null }
    : (w || { date: today(), status: planned ? 'planned' : 'done', vineyardId, activityId: selectableActivities()[0]?.id, ...draft });
  const checkedIds = draft?.vineyardIds ?? [data.vineyardId];
  // Starší provedené zápisy běžné práce stav postupu nemají a bez výběru ho ani nedostanou.
  const kindById = id => byId(db.activities, id)?.kind;
  const legacy = !isNew && kindById(data.activityId) === 'work' && workState(data) === 'done';
  const firstState = isNew && data.status === 'done' ? data.progress ?? 'open' : workState(data);

  if (!db.vineyards.length) {
    toast('Nejdřív přidej aspoň jednu vinici.');
    vineyardForm();
    return;
  }

  // U nové práce lze vybrat víc vinic najednou (vytvoří se záznam pro každou).
  const vineyardField = isNew
    ? `<fieldset><legend>Vinice *</legend><div class="checks">
        ${workPlaces().map(v => `<label><input type="checkbox" name="vineyards" value="${v.id}"${checkedIds.includes(v.id) ? ' checked' : ''}> ${esc(placeName(v))}</label>`).join('')}
       </div><p class="small muted">Při výběru více vinic se zapíše samostatný záznam pro každou – hodiny lidí a strojů zadej celkem, rozdělí se podle výměry (když u některé výměra chybí, rovným dílem).</p></fieldset>`
    : `<div class="field"><label>Vinice *</label><select name="vineyardId">${options(workPlaces().map(v => ({ id: v.id, name: placeName(v) })), data.vineyardId)}</select></div>`;

  openForm({
    title: copy ? 'Kopie práce' : isNew ? (data.status === 'planned' ? 'Naplánovat práci' : 'Zapsat práci') : 'Upravit práci',
    body: `
      <div class="grid2">
        <div class="field"><label>Datum (od) *</label><input type="date" name="date" required value="${data.date}"></div>
        <div class="field"><label>Do <span class="muted">(nepovinné)</span></label><input type="date" name="dateTo" value="${data.dateTo ?? ''}" min="${data.date}"></div>
      </div>
      <div class="field"><label>Činnost *</label><select name="activityId">${options(selectableActivities(data.activityId), data.activityId)}</select></div>
      <div class="field"><label>Stav</label><select name="status"></select></div>
      ${vineyardField}
      <fieldset>
        <legend>Pracovníci a hodiny <span class="small muted">(celkem za celou dobu)</span></legend>
        <div class="rows" id="worker-rows">${(data.workers?.length ? data.workers : [{}]).map(workerRow).join('')}</div>
        <button type="button" class="btn sm" data-action="add-worker-row">+ pracovník</button>
        ${db.workers.length ? '' : '<p class="small muted">Pracovníky přidáš v sekci Lidé.</p>'}
      </fieldset>
      ${db.machines.length ? `
      <fieldset>
        <legend>Stroje a motohodiny <span class="small muted">(celkem za celou dobu)</span></legend>
        <div class="rows" id="machine-rows">${(data.machines?.length ? data.machines : [{}]).map(machineRow).join('')}</div>
        <button type="button" class="btn sm" data-action="add-machine-row">+ stroj</button>
      </fieldset>` : ''}
      <fieldset id="products-section">
        <legend>Přípravky / hnojiva</legend>
        <div class="rows" id="product-rows">${(data.products?.length ? data.products : [{}]).map(productRow).join('')}</div>
        <button type="button" class="btn sm" data-action="add-product-row">+ přípravek</button>
        <div class="grid2" style="margin-top:10px">
          <div class="field"><label>Ošetřená plocha (ha)</label><input name="treatedArea" inputmode="decimal" value="${numVal(data.treatedArea)}"></div>
          <div class="field"><label>Voda (l/ha)</label><input name="water" inputmode="decimal" value="${numVal(data.water)}"></div>
        </div>
        <div class="grid2">
          <div class="field"><label>Čas zahájení</label><input type="time" name="startTime" value="${esc(data.startTime)}"></div>
          <div class="field"><label>Fenofáze (BBCH)</label><input name="bbch" inputmode="numeric" value="${data.bbch ?? ''}" placeholder="např. 61"></div>
        </div>
        <div class="field"><label>Proti čemu / účel</label><input name="target" value="${esc(data.target)}" placeholder="např. peronospora"></div>
        ${db.products.length ? '' : '<p class="small muted">Přípravky přidáš v sekci Přípravky.</p>'}
      </fieldset>
      <fieldset id="harvest-section">
        <legend>Sklizeň <span class="small muted">(odrůda, kg, °NM)</span></legend>
        <div class="rows" id="harvest-rows">${(data.harvest?.length ? data.harvest : [{}]).map(h => harvestRow(h)).join('')}</div>
        <button type="button" class="btn sm" data-action="add-harvest-row">+ odrůda</button>
        <p class="small muted" id="harvest-hint"></p>
      </fieldset>
      ${vinesDoneField(data.vinesDone)}
      <div class="field"><label>Poznámka</label><textarea name="note">${esc(data.note)}</textarea></div>`,
    onInit: () => {
      const typeSel = $('select[name=activityId]', form);
      const stateSel = $('[name=status]', form);
      let state = firstState;
      const sync = () => {
        const kind = kindById(typeSel.value);
        // Při změně činnosti stav převést: provedeno ↔ rozpracováno / hotovo.
        const shown = state === 'planned' ? state : kind !== 'work' ? 'done' : state === 'done' && !legacy ? 'open' : state;
        stateSel.innerHTML = stateOptions(kind, shown, legacy);
        $('#products-section').hidden = kind !== 'spray';
        $('#harvest-section').hidden = kind !== 'harvest';
        $('#vines-done').hidden = kind !== 'work' || shown === 'planned';
      };
      typeSel.addEventListener('change', sync);
      stateSel.addEventListener('change', () => { state = stateSel.value; sync(); });
      sync();
      form.dataset.workId = isNew ? '' : w.id;
      const dateFrom = $('[name=date]', form);
      dateFrom.addEventListener('change', () => { $('[name=dateTo]', form).min = dateFrom.value; });
      refreshHarvestVarieties();
      syncVinesDone();
      $$('input[name=vineyards], select[name=vineyardId]', form).forEach(el => el.addEventListener('change', syncVinesDone));
      $$('input[name=vineyards], select[name=vineyardId], input[name=date]', form).forEach(el => el.addEventListener('change', refreshHarvestVarieties));
      // Po výběru přípravku nabídnout jeho povolená použití a předvyplnit dávku.
      $('#product-rows').addEventListener('change', e => {
        const row = e.target.closest('.row-product');
        if (e.target.name === 'p-use') return applyUseDose(row);
        if (e.target.name !== 'p-id') return;
        const prod = byId(db.products, e.target.value);
        const useSel = $('[name=p-use]', row);
        useSel.innerHTML = useOptions(prod, prod?.uses?.length === 1 ? prod.uses[0].id : '');
        useSel.hidden = !prod?.uses?.length;
        const dose = $('[name=p-dose]', row);
        if (prod?.uses?.length === 1) applyUseDose(row);
        else if (prod?.defaultDose && !dose.value) dose.value = String(prod.defaultDose).replace('.', ',');
      });
    },
    onSubmit: (get, fd) => {
      const vineyardIds = isNew ? fd.getAll('vineyards') : [get('vineyardId')];
      if (!get('date')) { toast('Vyplň datum.'); return false; }
      if (get('dateTo') && get('dateTo') < get('date')) { toast('Datum „do“ nesmí být před datem „od“.'); return false; }
      if (!vineyardIds.length || !vineyardIds[0]) { toast('Vyber aspoň jednu vinici.'); return false; }

      const activityId = get('activityId');
      const state = get('status');
      const kind = byId(db.activities, activityId)?.kind;
      if (!kind) { toast('Vyber činnost.'); return false; }
      if (kind === 'harvest' && vineyardIds.length > 1) { toast('Sklizeň zapisuj pro každou vinici zvlášť.'); return false; }
      const machines = $$('.row-machine', form)
        .map(r => ({ machineId: $('[name=m-id]', r).value, hours: parseNum($('[name=m-hours]', r).value) }))
        .filter(e => e.machineId);
      const workers = $$('.row-worker', form)
        .map(r => ({ workerId: $('[name=w-id]', r).value, hours: parseNum($('[name=w-hours]', r).value) }))
        .filter(e => e.workerId);
      const hasProducts = kind === 'spray';
      const products = hasProducts
        ? $$('.row-product', form)
            .map(r => {
              const productId = $('[name=p-id]', r).value;
              const use = byId(db.products, productId)?.uses?.find(u => u.id === $('[name=p-use]', r).value);
              // Údaje použití se uloží k záznamu, aby se historie nezměnila s aktualizací registru.
              return { productId, dose: parseNum($('[name=p-dose]', r).value),
                ...(use && { useId: use.id, pest: use.pest, phi: use.phi, phiDays: use.phiDays }) };
            })
            .filter(p => p.productId)
        : [];
      const fullArea = byId(db.vineyards, vineyardIds[0])?.area;
      const treated = parseNum(get('treatedArea'));
      if (hasProducts && vineyardIds.length === 1 && treated != null) {
        if (treated <= 0) { toast('Ošetřená plocha musí být kladná.'); return false; }
        if (fullArea && treated > fullArea) { toast(`Ošetřená plocha je větší než výměra vinice (${fmtNum(fullArea, 4)} ha).`); return false; }
      }
      for (const p of products) {
        const prod = byId(db.products, p.productId);
        const status = productStatus(prod, get('date'));
        if (status?.level === 'danger' && !confirm(`${prod.name}: ${status.text}. Opravdu zapsat?`)) return false;
      }
      const bbch = parseNum(get('bbch'));
      const warnings = sprayWarnings(products, vineyardIds, get('date'), bbch, isNew ? undefined : w.id);
      if (warnings.length && !confirm(`${warnings.join('\n')}\n\nOpravdu zapsat?`)) return false;
      // Sklizeň v ochranné lhůtě.
      if (kind === 'harvest' && state !== 'planned') {
        const block = phiInfo(vineyardIds[0], { at: get('date'), excludeId: isNew ? undefined : w.id });
        if (block && block.until > get('date') && !confirm(`Na vinici běží ochranná lhůta do ${fmtDate(block.until)} (${block.product.name}, ošetřeno ${fmtDate(block.date)}). Opravdu zapsat sklizeň?`)) return false;
      }
      const tracked = kind === 'work' && state !== 'planned';
      const fields = {
        date: get('date'), dateTo: get('dateTo') && get('dateTo') !== get('date') ? get('dateTo') : null,
        status: state === 'planned' ? 'planned' : 'done', activityId, workers, machines, products,
        treatedArea: hasProducts && vineyardIds.length === 1 && treated != null && treated !== fullArea ? treated : null,
        water: hasProducts ? parseNum(get('water')) : null,
        bbch: hasProducts ? bbch : null,
        startTime: hasProducts ? get('startTime') || null : null,
        target: hasProducts ? (get('target') || [...new Set(products.map(p => p.pest).filter(Boolean))].join(', ')) : '',
        harvest: kind === 'harvest'
          ? $$('.row-harvest', form)
              .map(harvestFromRow)
              .filter(h => h.kg != null || h.sugar != null)
          : [],
        note: get('note'),
        progress: tracked && state !== 'done' ? state : undefined,
        vinesDone: tracked && vineyardIds.length === 1 ? parseNum(get('vinesDone')) : null,
      };

      if (isNew) addWorks(fields, vineyardIds);
      else Object.assign(w, fields, { vineyardId: vineyardIds[0] });
      showWorkYear(fields.date);
    },
    onDelete: isNew ? null : () => {
      if (!confirm('Smazat tento záznam práce?')) return false;
      db.works = db.works.filter(x => x.id !== w.id);
    },
  });
}
