// Statistika výsadby (#/statistika): odrůdy, barva hroznů, stáří a hustota vysazených vinic.
// Je to současný stav, nezávisí na vybraném pracovním roce. Pozemky v přípravě se nepočítají.
import { esc, fmtNum, fold } from './util.js';
import { plantedVineyards, vineCount, vName } from './data.js';
import { varietyColor } from './harvest-declaration.js';
import { currentYear } from './view-state.js';

const AGE_GROUPS = [[4, 'do 4 let'], [9, '5–9 let'], [19, '10–19 let'], [29, '20–29 let'], [Infinity, '30 let a víc']];
const COLOR_NAMES = { white: 'Bílé odrůdy', red: 'Modré odrůdy', '': 'Neznámá barva' };

const add = (map, key, init, area) => {
  const g = map.get(key) ?? { ...init(), area: 0 };
  g.area += area;
  map.set(key, g);
  return g;
};

// Hustota (keřů/ha) jen z odrůd, které mají vyplněnou výměru i počet keřů.
function density(varieties) {
  const full = varieties.filter(x => +x.area > 0 && +x.vines > 0);
  const area = full.reduce((s, x) => s + +x.area, 0);
  return area ? { perHa: full.reduce((s, x) => s + +x.vines, 0) / area, partial: full.length < varieties.length } : null;
}

export function plantingStats(vineyards, year) {
  const varieties = new Map(), colors = new Map(), ages = new Map();
  let missingArea = 0;
  for (const v of vineyards) {
    for (const x of v.varieties || []) {
      const area = +x.area || 0;
      if (!area) missingArea++;
      const g = add(varieties, fold(x.name).replace(/[\s-]+/g, ' ').trim(), () => ({ name: x.name, vines: 0, places: new Map() }), area);
      g.vines += +x.vines || 0;
      g.places.set(v.id, vName(v));
      add(colors, varietyColor(x.name) ?? '', () => ({}), area);
      const planted = String(x.year || v.plantedDate || v.plantedYear || '').match(/^\d{4}(?=$|-\d\d)/)?.[0];
      add(ages, planted ? AGE_GROUPS.findIndex(([max]) => year - planted <= max) : AGE_GROUPS.length, () => ({}), area);
    }
  }
  const all = vineyards.flatMap(v => v.varieties || []);
  return {
    area: vineyards.reduce((s, v) => s + (+v.area || 0), 0),
    vines: vineyards.reduce((s, v) => s + vineCount(v), 0),
    varietyArea: all.reduce((s, x) => s + (+x.area || 0), 0),
    missingArea,
    density: density(all),
    varieties: [...varieties.values()].sort((a, b) => b.area - a.area || a.name.localeCompare(b.name, 'cs')),
    colors: Object.keys(COLOR_NAMES).filter(k => colors.has(k)).map(k => ({ name: COLOR_NAMES[k], area: colors.get(k).area })),
    ages: [...ages.entries()].sort(([a], [b]) => a - b).map(([i, g]) => ({ name: AGE_GROUPS[i]?.[1] ?? 'bez roku výsadby', area: g.area })),
    densities: vineyards.map(v => ({ id: v.id, name: vName(v), ...density(v.varieties || []) }))
      .filter(d => d.perHa).sort((a, b) => b.perHa - a.perHa),
  };
}

// Vodorovné pruhy od nuly; hodnota je vždy napsaná, pruh je jen pro porovnání. `name` a `meta` jsou hotové HTML.
function bars(rows) {
  const max = Math.max(...rows.map(r => r.value));
  return `<ul class="bars">${rows.map(r => `
    <li>
      <div class="bar-head"><span class="bar-name">${r.name}</span><span class="bar-value">${r.label}</span></div>
      <div class="bar" aria-hidden="true"><span style="width:${max ? (r.value / max * 100).toFixed(1) : 0}%"></span></div>
      ${r.meta ? `<div class="item-meta">${r.meta}</div>` : ''}
    </li>`).join('')}</ul>`;
}

export function renderStatistics() {
  const s = plantingStats(plantedVineyards(), +currentYear());
  const vineyardLink = (id, name) => `<a href="#/vinice/${esc(id)}">${esc(name)}</a>`;
  const areaLabel = a => `<strong>${fmtNum(a, 2)} ha</strong> · ${fmtNum(s.varietyArea ? a / s.varietyArea * 100 : 0, 0)} %`;
  const areaBars = rows => bars(rows.map(r => ({ name: esc(r.name), value: r.area, label: areaLabel(r.area) })));
  const head = `
    <p class="no-print"><a href="#/vinice">← Vinice</a></p>
    <h1>Statistika výsadby</h1>`;
  if (!s.varieties.length) return `${head}<div class="card"><p class="empty">Zatím žádné odrůdy. Doplň je u vinic nebo naimportuj z Registru vinic.</p></div>`;
  return `${head}
    <p class="small muted">Současný stav vysazených vinic, bez pozemků v přípravě. Podíly jsou z výměry odrůd.</p>
    <div class="stats">
      <div class="stat"><div class="v">${fmtNum(s.area, 2)} ha</div><div class="l">výměra vinic</div></div>
      <div class="stat"><div class="v">${s.varieties.length}</div><div class="l">odrůd</div></div>
      ${s.vines ? `<div class="stat"><div class="v">${fmtNum(s.vines, 0)}</div><div class="l">keřů</div></div>` : ''}
      ${s.density ? `<div class="stat"><div class="v">${fmtNum(s.density.perHa, 0)}</div><div class="l">keřů na ha v průměru</div></div>` : ''}
    </div>
    ${s.missingArea ? `<p class="small muted">⚠ Výměra chybí u ${s.missingArea} zápisů odrůd, v podílech proto nejsou.</p>` : ''}
    <div class="card" id="stat-varieties">
      <h2>Odrůdy podle výměry</h2>
      ${bars(s.varieties.map(g => ({
        name: esc(g.name), value: g.area, label: areaLabel(g.area),
        meta: [g.vines ? `${fmtNum(g.vines, 0)} keřů` : '', [...g.places].map(([id, name]) => vineyardLink(id, name)).join(', ')].filter(Boolean).join(' · '),
      })))}
    </div>
    <div class="card" id="stat-colors"><h2>Bílé a modré</h2>${areaBars(s.colors)}</div>
    <div class="card" id="stat-ages"><h2>Stáří výsadby</h2>${areaBars(s.ages)}</div>
    ${s.densities.length ? `
    <div class="card" id="stat-density">
      <h2>Hustota výsadby <span class="small muted">(keřů na ha)</span></h2>
      ${bars(s.densities.map(d => ({
        name: vineyardLink(d.id, d.name), value: d.perHa, label: `<strong>${fmtNum(d.perHa, 0)}</strong>`,
        meta: d.partial ? 'jen z odrůd s výměrou i počtem keřů' : '',
      })))}
    </div>` : ''}`;
}
