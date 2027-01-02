import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { withApp, startServer, saved, addVineyard, closeBrowser, FIXTURES, APP_DIR, PHP_HAS_XML } from './helpers.mjs';

after(closeBrowser);

// Soubor se čte asynchronně – počkat, až se otevře náhled.
async function importRegistry(page) {
  await page.setInputFiles('[data-import-rv]', join(FIXTURES, 'registr-vinic.xml'));
  await page.waitForSelector('#dlg[open] input[name=rv]');
}

const text = async (page, sel) => (await page.innerText(sel)).replace(/\s+/g, ' ').trim();

// Podrobný formulář práce přes rychlý zápis.
async function openWorkForm(page, scope = '.topbar') {
  await page.click(`${scope} [data-action=quick-work]`);
  await page.click('#dlg [data-action=full-work]');
}

async function addWorker(page, name, rate) {
  await page.goto(page.url().replace(/#.*$/, '') + '#/pracovnici');
  await page.click('.page-head [data-action=new-worker]');
  await page.fill('[name=name]', name);
  await page.fill('[name=rate]', rate);
  await page.click('#dlg button[type=submit]');
  await saved(page);
}

async function addProduct(page, name, { phi = '', dose = '' } = {}) {
  await page.goto(page.url().replace(/#.*$/, '') + '#/pripravky');
  await page.click('.page-head [data-action=new-product]');
  await page.fill('[name=name]', name);
  await page.fill('[name=phiDays]', phi);
  await page.fill('[name=defaultDose]', dose);
  await page.click('#dlg button[type=submit]');
  await saved(page);
}

test('vinice: přidání s odrůdami, úprava a smazání z detailu', () => withApp(async ({ page, readData }) => {
  await addVineyard(page, { name: 'Pod lesem', area: '1,25', varieties: [{ name: 'Pálava', area: '0,5' }, { name: 'Sauvignon' }] });
  let v = readData().vineyards[0];
  assert.equal(v.area, 1.25);
  assert.deepEqual(v.varieties.map(x => [x.name, x.area]), [['Pálava', 0.5], ['Sauvignon', null]]);

  await page.click('.list .item');
  await page.click('[data-action=edit-vineyard]');
  await page.fill('[name=name]', 'Pod lesem horní');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.equal(readData().vineyards[0].name, 'Pod lesem horní');

  await page.click('main [data-action=delete-vineyard]');
  await saved(page);
  assert.equal(await page.evaluate(() => location.hash), '#/vinice');
  assert.equal(readData().vineyards.length, 0);
}));

test('dlaždice na přehledu vedou do sekcí', () => withApp(async ({ page }) => {
  await addVineyard(page, { name: 'Pod lesem', area: '1' });
  await page.goto(page.url().split('#')[0] + '#/');
  assert.deepEqual(await page.$$eval('.stats a.stat', e => e.map(a => a.getAttribute('href'))),
    ['#/vinice', '#/vinice', '#/pracovnici', '#/prace']);
  await page.click('.stats a.stat[href="#/prace"]');
  await page.waitForSelector('input.search');
  assert.equal(await page.evaluate(() => location.hash), '#/prace');
}));

test('postřik do dvou vinic: hodiny, náklady, spotřeba a ochranná lhůta', () => withApp(async ({ page, readData }) => {
  await addVineyard(page, { name: 'A', area: '1,2' });
  await addVineyard(page, { name: 'B', area: '0,8' });
  await addWorker(page, 'Jan', '200');
  await addProduct(page, 'Kuprikol', { phi: '21', dose: '2,5' });
  await page.goto(page.url().replace(/#.*$/, '') + '#/pracovnici');
  await page.click('[data-action=new-machine]');
  await page.fill('[name=name]', 'Traktor');
  await page.click('#dlg button[type=submit]');
  await saved(page);

  await openWorkForm(page);
  await page.selectOption('[name=activityId]', { label: 'Postřik' });
  await page.check('input[name=vineyards] >> nth=0');
  await page.check('input[name=vineyards] >> nth=1');
  await page.selectOption('[name=m-id]', { label: 'Traktor' });
  await page.fill('[name=m-hours]', '2');
  await page.selectOption('[name=w-id]', { label: 'Jan' });
  await page.fill('[name=w-hours]', '3');
  await page.selectOption('[name=p-id]', { label: 'Kuprikol' });
  assert.equal(await page.inputValue('[name=p-dose]'), '2,5', 'obvyklá dávka se předvyplní');
  await page.click('#dlg button[type=submit]');
  await saved(page);

  assert.equal(readData().works.length, 2);
  assert.deepEqual(readData().works.map(w => w.workers[0].hours), [1.8, 1.2], '3 h rozdělené podle výměry');
  assert.deepEqual(readData().works.map(w => w.machines[0].hours), [1.2, 0.8], '2 mth rozdělené podle výměry');
  await page.goto(page.url().replace(/#.*$/, '') + '#/pracovnici');
  assert.match(await text(page, 'tfoot'), /Celkem 3 600 Kč/, 'hodiny se nenásobí počtem vinic');

  await page.goto(page.url().replace(/#.*$/, '') + '#/pripravky');
  assert.match(await text(page, '.list'), /letos spotřebováno 5 l/, '2,5 l/ha × (1,2 + 0,8) ha');

  await page.goto(page.url().replace(/#.*$/, '') + '#/');
  assert.match(await text(page, 'main'), /Běžící ochranné lhůty.*ještě 21 dní/);
}));

test('tlačítko + Práce v záhlaví předvybere vinici z detailu', () => withApp(async ({ page }) => {
  await addVineyard(page, { name: 'Alfa' });
  await addVineyard(page, { name: 'Beta' });
  await page.getByText('Beta', { exact: true }).click();
  await openWorkForm(page);
  const checked = await page.$$eval('input[name=vineyards]:checked', els => els.map(e => e.parentElement.textContent.trim()));
  assert.deepEqual(checked, ['Beta']);
}));

test('sklizeň po odrůdách a souhrn v detailu vinice', () => withApp(async ({ page, readData }) => {
  await addVineyard(page, { name: 'A', area: '1', varieties: [{ name: 'Pálava', area: '0,4' }, { name: 'Sauvignon', area: '0,6' }] });
  await addVineyard(page, { name: 'B' });
  const id = readData().vineyards.find(v => v.name === 'A').id;

  // Sklizeň do dvou vinic najednou se odmítne.
  await openWorkForm(page);
  await page.selectOption('[name=activityId]', { label: 'Sklizeň' });
  await page.check('input[name=vineyards] >> nth=0');
  await page.check('input[name=vineyards] >> nth=1');
  await page.click('#dlg button[type=submit]');
  assert.ok(await page.evaluate(() => document.querySelector('#dlg').open), 'dialog zůstane otevřený');
  await page.click('#dlg [data-action=close-dialog] >> nth=0');

  await page.goto(page.url().replace(/#.*$/, '') + '#/vinice/' + id);
  await openWorkForm(page, 'main');
  await page.selectOption('[name=activityId]', { label: 'Sklizeň' });
  const opts = await page.$$eval('select[name=h-variety] option', o => o.map(x => x.textContent));
  assert.deepEqual(opts, ['— celá vinice —', 'Pálava', 'Sauvignon', 'Bílé hrozny (souhrn)', 'Modré hrozny (souhrn)']);
  await page.selectOption('.row-harvest >> nth=0 >> select', 'Pálava');
  await page.fill('.row-harvest >> nth=0 >> [name=h-kg]', '2000');
  await page.fill('.row-harvest >> nth=0 >> [name=h-sugar]', '22');
  await page.click('[data-action=add-harvest-row]');
  await page.selectOption('.row-harvest >> nth=1 >> select', 'Sauvignon');
  await page.fill('.row-harvest >> nth=1 >> [name=h-kg]', '3000');
  await page.click('#dlg button[type=submit]');
  await saved(page);

  const w = readData().works[0];
  assert.deepEqual(w.harvest, [{ variety: 'Pálava', kg: 2000, sugar: 22 }, { variety: 'Sauvignon', kg: 3000, sugar: null }]);
  const table = await text(page, 'main table');
  assert.match(table, /Pálava 2 000 5 22/, '2 t z 0,4 ha = 5 t/ha');
  assert.match(table, /Sauvignon 3 000 5 –/);
}));

test('starší data se převedou (odrůda jako text, sklizeň jedním číslem)', () => withApp(async ({ page }) => {
  await page.goto(page.url().replace(/#.*$/, '') + '#/vinice/v1');
  await page.selectOption('#year', '2025');
  assert.match(await text(page, '.kv'), /Odrůdy Ryzlink.*Veltlín/);
  assert.match(await text(page, 'main'), /celá vinice 1 500 kg 20 °NM/);
}, {
  initialData: {
    version: 1, workers: [], products: [],
    vineyards: [{ id: 'v1', name: 'Stará', area: 1, variety: 'Ryzlink, Veltlín' }],
    works: [{ id: 'w1', vineyardId: 'v1', date: '2025-09-20', type: 'Sklizeň', status: 'done', workers: [], products: [], harvestKg: 1500, sugar: 20 }],
  },
}));

test('import z Registru vinic: náhled, uložení, párování podle DPB a opakovaný import', () => withApp(async ({ page, readData }) => {
  // Ručně založená vinice se stejným blokem DPB se má spárovat, ne zdvojit.
  await addVineyard(page, { name: 'Moje stráň' });
  await page.click('.list .item');
  await page.click('[data-action=edit-vineyard]');
  await page.fill('[name=dpb]', '0202/3');
  await page.click('#dlg button[type=submit]');
  await saved(page);

  await page.goto(page.url().replace(/#.*$/, '') + '#/nastaveni');
  await importRegistry(page);
  assert.equal(await page.textContent('#dlg-title'), 'Import z Registru vinic (2)');
  assert.deepEqual(await page.$$eval('#dlg .item-title .badge', b => b.map(x => x.textContent)), ['nová', 'aktualizace']);
  await page.click('#dlg button[type=submit]');
  await saved(page);

  const data = readData();
  assert.equal(data.vineyards.length, 2);
  const za = data.vineyards.find(v => v.regNo === '999999/0001');
  assert.equal(za.name, 'Za humny 999999/0001');
  assert.equal(za.area, 0.25);
  assert.equal(za.dpb, '600-1100 0101/1');
  assert.equal(za.plantedYear, '2005–2019');
  assert.equal(za.varieties.length, 3);
  assert.deepEqual(za.varieties[0], { name: 'Ryzlink rýnský', code: 'VIT00032', area: 0.1, year: '2005', vines: 400, training: 'Střední' });
  const matched = data.vineyards.find(v => v.regNo === '999999/0002');
  assert.equal(matched.name, 'Moje stráň', 'název ručně založené vinice zůstane');
  assert.equal(matched.area, 0.12);
  const raw = JSON.stringify(data);
  assert.ok(!raw.includes('12345678') && !raw.includes('Testovací vinařství'), 'údaje o subjektu se neukládají');

  // Uložení přes formulář nesmí změnit data z registru → opakovaný import je „beze změny“.
  await page.goto(page.url().replace(/#.*$/, '') + '#/vinice/' + za.id);
  await page.click('[data-action=edit-vineyard]');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  await page.goto(page.url().replace(/#.*$/, '') + '#/nastaveni');
  await importRegistry(page);
  assert.deepEqual(await page.$$eval('#dlg .item-title .badge', b => b.map(x => x.textContent)), ['beze změny', 'beze změny']);
  assert.equal(await page.$$eval('#dlg input[name=rv]:checked', c => c.length), 0);
}));

test('ukládání na disk: jiný prohlížeč vidí data, výpadek serveru se dorovná', () => withApp(async ({ page, server, readData, newPage }) => {
  await addVineyard(page, { name: 'Sdílená' });
  const other = await newPage();
  await other.goto(server.url + '#/vinice');
  await other.waitForSelector('.list .item');
  assert.match(await text(other, '.list'), /Sdílená/);

  await server.stop();
  await addVineyard(page, { name: 'Offline' }, { wait: false });
  await page.waitForSelector('#sync[data-state=local]', { state: 'attached' });
  assert.ok(!readData().vineyards.some(v => v.name === 'Offline'));

  const restarted = await startServer({ port: server.port, dataFile: server.dataFile });
  server.stop = restarted.stop; // ať withApp ukončí nový proces
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await saved(page);
  assert.ok(readData().vineyards.some(v => v.name === 'Offline'));
}));

test('pozdní odpověď serveru nepřepíše novější místní změnu', () => withApp(async ({ page, readData }) => {
  await addVineyard(page, { name: 'První' });
  // Zdržet načtení dat ze serveru (stará verze) až za uložení nové vinice.
  let release;
  const gate = new Promise(r => { release = r; });
  await page.route('**/api/data', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    await gate;
    await route.fulfill({ response });
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await addVineyard(page, { name: 'Druhá' });
  release();
  await page.waitForTimeout(300);
  await page.unroute('**/api/data');

  const local = await page.evaluate(() => JSON.parse(localStorage.getItem('vitinote:v1')).vineyards.map(v => v.name));
  assert.deepEqual(local.sort(), ['Druhá', 'První']);
  assert.deepEqual(readData().vineyards.map(v => v.name).sort(), ['Druhá', 'První']);
  await page.goto(page.url().replace(/#.*$/, '') + '#/vinice');
  assert.match(await text(page, '.list'), /Druhá/);
}));

test('výběr roku přepíná práce, detail vinice, lidi i export', () => {
  const cy = String(new Date().getFullYear());
  const work = (id, date, extra) => ({ id, vineyardId: 'v1', date, status: 'done', workers: [{ workerId: 'p1', hours: 4 }], products: [], harvest: [], ...extra });
  return withApp(async ({ page }) => {
    const base = page.url().replace(/#.*$/, '');
    assert.equal(await page.inputValue('#year'), cy, 'výchozí je letošní rok');
    assert.deepEqual(await page.$$eval('#year option', o => o.map(x => x.textContent)), [cy, '2024']);

    await page.goto(base + '#/prace');
    assert.equal(await text(page, 'main h1'), `Práce ${cy}`);
    assert.match(await text(page, 'main p.muted'), /^1 záznamů/);

    await page.selectOption('#year', '2024');
    assert.ok(await page.$eval('#year', el => el.classList.contains('past')), 'minulý rok je zvýrazněný');
    assert.equal(await text(page, 'main h1'), 'Práce 2024');
    assert.equal(await text(page, 'main p.muted'), '2 záznamů · 8 odpracovaných hodin');
    await page.selectOption('[data-filter=month]', '09');
    assert.match(await text(page, 'main p.muted'), /^1 záznamů/);

    await page.goto(base + '#/vinice/v1');
    const main = await text(page, 'main');
    assert.match(main, /odpracováno v roce 2024/);
    assert.match(main, /Sklizeň 2024 Odrůda kg t\/ha °NM Pálava 4 000 4 19/);
    assert.match(main, new RegExp(`Sklizeň po letech Rok kg t/ha °NM ${cy} 5 000 5 21 2024 4 000 4 19`));
    await page.click(`[data-action=set-year][data-year="${cy}"]`);
    assert.equal(await page.inputValue('#year'), cy);
    assert.match(await text(page, 'main'), /Sklizeň \d{4} Odrůda kg t\/ha °NM Pálava 5 000 5 21/);

    await page.selectOption('#year', '2024');
    await page.goto(base + '#/pracovnici');
    assert.equal(await page.inputValue('[data-filter=workersPeriod]'), '', 'u minulého roku celý rok');
    assert.match(await text(page, 'main'), /Rok 2024.*Celkem 8 1 600 Kč/);

    await page.goto(base + '#/nastaveni');
    assert.equal(await page.inputValue('#export-year'), '2024');

    // Nová práce s letošním datem při vybraném roce 2024 → přepne na letošek.
    await openWorkForm(page);
    await page.check('input[name=vineyards] >> nth=0');
    await page.click('#dlg button[type=submit]');
    await saved(page);
    assert.equal(await page.inputValue('#year'), cy);
  }, {
    initialData: {
      version: 1,
      vineyards: [{ id: 'v1', name: 'Vinice', area: 1, varieties: [{ name: 'Pálava', area: 1 }] }],
      workers: [{ id: 'p1', name: 'Jan', rate: 200 }],
      products: [],
      works: [
        work('a', '2024-04-02', { type: 'Řez' }),
        work('b', '2024-09-20', { type: 'Sklizeň', harvest: [{ variety: 'Pálava', kg: 4000, sugar: 19 }] }),
        work('c', `${cy}-01-15`, { type: 'Sklizeň', harvest: [{ variety: 'Pálava', kg: 5000, sugar: 21 }] }),
      ],
    },
  });
});

const isoDaysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('číselník činností: přidání, přejmenování, skrytí, řazení a ochrana použitých', () => withApp(async ({ page, readData }) => {
  const base = page.url().replace(/#.*$/, '');
  const activities = () => readData().activities.map(a => a.name);
  await page.goto(base + '#/nastaveni');

  await page.click('[data-action=new-activity]');
  await page.fill('[name=name]', 'Listové hnojení');
  await page.selectOption('[name=kind]', 'spray');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.equal(activities().at(-1), 'Listové hnojení');

  await page.click('[data-action=edit-activity] >> text=Řez');
  await page.fill('[name=name]', 'Zimní řez');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  await page.click('[data-action=edit-activity] >> text=Vázání');
  await page.check('[name=hidden]');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  await page.click('[data-action=move-activity][data-dir="-1"] >> nth=-1');   // Listové hnojení o jedno výš
  await saved(page);
  assert.deepEqual(activities().slice(-2), ['Listové hnojení', 'Jiné']);

  // Stará práce s textovou činností „Řez“ se převedla a ukazuje nový název.
  await page.goto(base + '#/prace');
  assert.match(await text(page, '.list'), /Zimní řez/);
  assert.equal(readData().works[0].activityId, 'act-rez');

  // Použitou činnost nejde smazat.
  await page.goto(base + '#/nastaveni');
  await page.click('[data-action=edit-activity] >> text=Zimní řez');
  await page.click('#dlg-delete');
  assert.ok(await page.evaluate(() => document.querySelector('#dlg').open));
  assert.ok(activities().includes('Zimní řez'));
  await page.click('#dlg [data-action=close-dialog] >> nth=0');

  // Skrytá se nenabízí, nová s chováním „ošetření“ zobrazí přípravky.
  await openWorkForm(page);
  const offered = await page.$$eval('[name=activityId] option', o => o.map(x => x.textContent));
  assert.ok(!offered.includes('Vázání') && offered.includes('Listové hnojení'));
  await page.selectOption('[name=activityId]', { label: 'Listové hnojení' });
  assert.ok(await page.isVisible('#products-section'));
}, {
  initialData: {
    version: 1, workers: [], products: [],
    vineyards: [{ id: 'v1', name: 'Vinice', area: 1, varieties: [] }],
    works: [{ id: 'w1', vineyardId: 'v1', date: isoDaysAgo(1), type: 'Řez', status: 'done', workers: [], products: [] }],
  },
}));

test('převod činností ze starého pevného seznamu', () => withApp(async ({ page, readData }) => {
  // Pevné datum: na začátku ledna by práce „před pár dny“ patřily do loňska.
  await page.clock.setFixedTime(new Date(2026, 6, 15, 10));
  await page.reload();
  await saved(page);
  await page.goto(page.url().replace(/#.*$/, '') + '#/prace');
  assert.match(await text(page, '.list'), /Osečkování/);
  assert.match(await text(page, '.list'), /Zelené práce/);
  await openWorkForm(page);
  const offered = await page.$$eval('[name=activityId] option', o => o.map(x => x.textContent));
  assert.deepEqual(offered, ['Řez', 'Vázání', 'Čištění kmínků', 'Podlom', 'Zastrkování', 'Vylamování zálistků',
    'Odlistění zóny hroznů', 'Osečkování', 'Postřik', 'Hnojení', 'Kultivace / mulčování', 'Sklizeň', 'Jiné']);
  await page.click('#dlg [data-action=close-dialog] >> nth=0');
  // Převod se uloží až s první změnou; v datech pak zůstane zrušená činnost jako skrytá.
  await addVineyard(page, { name: 'Další' });
  const zp = readData().activities.find(a => a.name === 'Zelené práce');
  assert.equal(zp.hidden, true);
  assert.ok(!readData().activities.some(a => a.name === 'Zastřihování'));
}, {
  initialData: {
    version: 1, workers: [], products: [],
    vineyards: [{ id: 'v1', name: 'Vinice', area: 1, varieties: [] }],
    works: [
      { id: 'w1', vineyardId: 'v1', date: '2026-07-13', type: 'Zastřihování', status: 'done', workers: [], products: [] },
      { id: 'w2', vineyardId: 'v1', date: '2026-07-14', type: 'Zelené práce', status: 'done', workers: [], products: [] },
    ],
  },
}));

test('registr ÚKZÚZ: aktualizace, přípravek z registru, použití u postřiku, OL a export POR', { skip: !PHP_HAS_XML && 'PHP bez rozšíření XMLReader (php-xml)' }, () => withApp(async ({ page, readData, dialogs, answerDialogs }) => {
  const base = page.url().replace(/#.*$/, '');
  await addVineyard(page, { name: 'Vinice', area: '1' });

  await page.goto(base + '#/pripravky');
  await page.click('[data-action=update-registry]');
  await page.waitForSelector('text=2 povolených přípravků pro révu');

  const addFromRegistry = async query => {
    await page.click('.page-head [data-action=new-product]');
    await page.fill('#por-search', query);
    await page.click('.por-hit');
    await page.click('#dlg button[type=submit]');
    await saved(page);
  };
  await page.click('.page-head [data-action=new-product]');
  await page.fill('#por-search', 'testc');
  await page.click('.por-hit');
  assert.equal(await page.inputValue('[name=name]'), 'Testcupro 50 WP');
  assert.equal(await page.inputValue('[name=regNo]'), '9001-1');
  assert.equal(await page.inputValue('[name=kind]'), 'Fungicid');
  assert.equal(await page.inputValue('[name=unit]'), 'kg');
  assert.equal(await page.inputValue('[name=defaultDose]'), '2');
  assert.equal(await page.inputValue('[name=phiDays]'), '21');
  assert.match(await text(page, '#por-info'), /plíseň révová.*černá skvrnitost révy · 1,5 kg\/ha · OL AT/);
  await page.click('#dlg button[type=submit]');
  await saved(page);
  await addFromRegistry('9002-1');
  const list = await text(page, '.list');
  assert.match(list, /Testcupro 50 WP Fungicid reg\. č\. 9001-1 · 2 povolených použití/);
  assert.match(list, /Starotox 10 EC Insekticid nelze použít – zásoby šlo použít do 1\. 1\. 2021/);

  const spray = async (productLabel, useIndex) => {
    await openWorkForm(page);
    await page.selectOption('[name=activityId]', { label: 'Postřik' });
    await page.check('input[name=vineyards] >> nth=0');
    await page.selectOption('[name=p-id]', { label: productLabel });
    if (useIndex != null) await page.selectOption('[name=p-use]', { index: useIndex });
    await page.click('#dlg button[type=submit]');
  };
  // Použití s OL „AT“ → bez pevné ochranné lhůty, dávka podle použití.
  await spray('Testcupro 50 WP', 2);
  await saved(page);
  let w = readData().works.at(-1);
  assert.deepEqual(w.products[0], { productId: w.products[0].productId, dose: 1.5, useId: '102', pest: 'černá skvrnitost révy', phi: 'AT', phiDays: null });
  assert.equal(w.target, 'černá skvrnitost révy');
  await page.goto(base + '#/');
  assert.doesNotMatch(await text(page, 'main'), /Běžící ochranné lhůty/);

  // Použití s OL 21 dní.
  await spray('Testcupro 50 WP', 1);
  await saved(page);
  assert.match(await text(page, 'main'), /Běžící ochranné lhůty.*ještě 21 dní/);

  // Přípravek po konci spotřeby zásob → potvrzení; při odmítnutí se nic neuloží.
  answerDialogs(false);
  const count = readData().works.length;
  await spray('Starotox 10 EC');
  assert.match(dialogs.at(-1), /Starotox 10 EC: nelze použít/);
  assert.equal(readData().works.length, count);
  await page.click('#dlg [data-action=close-dialog] >> nth=0');

  // Export evidence POR obsahuje reg. číslo, účel a OL podle použití.
  await page.goto(base + '#/nastaveni');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export-por]')]);
  const csv = (await import('node:fs')).readFileSync(await download.path(), 'utf8');
  assert.match(csv, /Testcupro 50 WP;9001-1;Fungicid;1,5;kg;1,5;;černá skvrnitost révy;AT/);
  assert.match(csv, /Testcupro 50 WP;9001-1;Fungicid;2;kg;2;;plíseň révová;21/);
}));

test('sklizeň v ochranné lhůtě: upozornění ve formuláři a potvrzení', () => withApp(async ({ page, readData, dialogs, answerDialogs }) => {
  const base = page.url().replace(/#.*$/, '');
  await page.goto(base + '#/vinice/v1');
  await openWorkForm(page, 'main');
  await page.selectOption('[name=activityId]', { label: 'Sklizeň' });
  assert.match(await text(page, '#harvest-hint'), /Ochranná lhůta běží do .* \(Fungi\)/);
  await page.fill('[name=h-kg]', '1000');

  answerDialogs(false);
  await page.click('#dlg button[type=submit]');
  assert.match(dialogs.at(-1), /Na vinici běží ochranná lhůta/);
  assert.equal(readData().works.length, 1);

  answerDialogs(true);
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.equal(readData().works.length, 2);

  // Sklizeň s datem po konci lhůty projde bez dotazu.
  const before = dialogs.length;
  await openWorkForm(page, 'main');
  await page.selectOption('[name=activityId]', { label: 'Sklizeň' });
  await page.fill('[name=date]', isoDaysAgo(-20));
  await page.dispatchEvent('[name=date]', 'change');
  assert.equal(await text(page, '#harvest-hint'), '');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.equal(dialogs.length, before);
}, {
  initialData: {
    version: 1, workers: [],
    vineyards: [{ id: 'v1', name: 'Vinice', area: 1, varieties: [] }],
    products: [{ id: 'p1', name: 'Fungi', kind: 'Fungicid', unit: 'l', phiDays: 21 }],
    works: [{ id: 'w1', vineyardId: 'v1', date: isoDaysAgo(5), type: 'Postřik', status: 'done', workers: [], products: [{ productId: 'p1', dose: 1 }] }],
  },
}));

test('vícedenní práce: zobrazení rozsahu, rozpočítání hodin do měsíců a let, kontrola dat', () => withApp(async ({ page, readData }) => {
  const base = page.url().replace(/#.*$/, '');
  await page.selectOption('#year', '2025');

  // Zápis rozsahem: „do“ před „od“ se odmítne.
  await openWorkForm(page);
  await page.check('input[name=vineyards] >> nth=0');
  await page.fill('[name=date]', '2025-03-10');
  await page.fill('[name=dateTo]', '2025-03-08');
  await page.click('#dlg button[type=submit]');
  assert.ok(await page.evaluate(() => document.querySelector('#dlg').open));
  await page.fill('[name=dateTo]', '2025-03-12');
  await page.selectOption('[name=w-id]', { label: 'Jan' });
  await page.fill('[name=w-hours]', '9');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.equal(readData().works.find(w => w.date === '2025-03-10').dateTo, '2025-03-12');

  // Řez 28. 1. – 3. 2. (7 dní, 14 h) → leden 8 h, únor 6 h.
  await page.goto(base + '#/prace');
  assert.match(await text(page, '.list'), /28\. 1\. – 3\. 2\. 2025 · 14 h/);
  assert.match(await text(page, '.list'), /10\.–12\. 3\. 2025 · 9 h/);
  await page.selectOption('[data-filter=month]', '02');
  assert.equal(await text(page, 'main p.muted'), '1 záznamů · 6 odpracovaných hodin');

  await page.goto(base + '#/pracovnici');
  await page.selectOption('[data-filter=workersPeriod]', '01');
  assert.match(await text(page, 'tfoot'), /Celkem 12 2 400 Kč/, 'leden: 8 h z řezu + 4 h z práce přes přelom roku');
  await page.selectOption('[data-filter=workersPeriod]', '02');
  assert.match(await text(page, 'tfoot'), /Celkem 6 1 200 Kč/);

  // Práce přes přelom roku (30. 12. 2024 – 2. 1. 2025, 8 h) se objeví v obou letech, hodiny napůl.
  await page.selectOption('[data-filter=workersPeriod]', '');
  assert.match(await text(page, 'tfoot'), /Celkem 27 /, '14 + 9 + 4 h');
  await page.selectOption('#year', '2024');
  await page.goto(base + '#/prace');
  assert.equal(await text(page, 'main p.muted'), '1 záznamů · 4 odpracovaných hodin');

  // Dokončení naplánované vícedenní práce: konec dnes, začátek zůstane.
  await page.selectOption('#year', '2025');
  await page.click('[data-action=complete-work]');
  await saved(page);
  const done = readData().works.find(w => w.id === 'plan');
  assert.deepEqual([done.status, done.date, done.dateTo], ['done', '2025-06-01', isoDaysAgo(0)]);
}, {
  initialData: {
    version: 1, products: [],
    workers: [{ id: 'p1', name: 'Jan', rate: 200 }],
    vineyards: [{ id: 'v1', name: 'Vinice', area: 1, varieties: [] }],
    works: [
      { id: 'a', vineyardId: 'v1', date: '2025-01-28', dateTo: '2025-02-03', type: 'Řez', status: 'done', workers: [{ workerId: 'p1', hours: 14 }], products: [] },
      { id: 'b', vineyardId: 'v1', date: '2024-12-30', dateTo: '2025-01-02', type: 'Řez', status: 'done', workers: [{ workerId: 'p1', hours: 8 }], products: [] },
      { id: 'plan', vineyardId: 'v1', date: '2025-06-01', dateTo: '2099-06-05', type: 'Vázání', status: 'planned', workers: [], products: [] },
    ],
  },
}));

test('pozemek v přípravě: založení, práce, oddělené zobrazení a vysazení na vinici', () => withApp(async ({ page, readData }) => {
  const base = page.url().replace(/#.*$/, '');
  await addVineyard(page, { name: 'Stará vinice', area: '1' });

  await page.click('[data-action=new-prep]');
  assert.equal(await page.textContent('#dlg-title'), 'Nový pozemek v přípravě');
  await page.fill('[name=name]', 'Nad sklepem');
  await page.fill('[name=area]', '0,6');
  await page.fill('[name=plannedPlanting]', '2027-04');
  await page.fill('[name=parcels]', '1234/5, 1234/6');
  await page.fill('[name=v-name]', 'Pálava');
  await page.fill('[name=v-area]', '0,6');
  await page.fill('[name=v-rootstock]', 'SO4');
  await page.fill('[name=v-vines]', '2800');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  const plot = readData().vineyards.find(v => v.name === 'Nad sklepem');
  assert.equal(plot.stage, 'preparation');
  assert.deepEqual(plot.varieties, [{ name: 'Pálava', area: 0.6, rootstock: 'SO4', vines: 2800 }]);

  // Seznam: vinice a pozemky v přípravě zvlášť; přehled nepočítá přípravu do výměry vinic.
  assert.match(await text(page, 'main'), /Stará vinice.*V přípravě na výsadbu.*Nad sklepem 0,6 ha · 2 800 sazenic · výsadba duben 2027 · Pálava · parc\. 1234\/5, 1234\/6/);
  await page.goto(base + '#/');
  assert.match(await text(page, '.stats'), /1 vinic 1 ha celková výměra vinic 1 pozemků v přípravě \(0,6 ha\)/);

  // Práce na přípravě: pozemek je ve výběru označený.
  await openWorkForm(page);
  assert.deepEqual(await page.$$eval('input[name=vineyards]', e => e.map(x => x.parentElement.textContent.trim())), ['Stará vinice', 'Nad sklepem (příprava)']);
  await page.check('input[name=vineyards] >> nth=1');
  await page.selectOption('[name=activityId]', { label: 'Kultivace / mulčování' });
  await page.click('#dlg button[type=submit]');
  await saved(page);

  // Vysazení.
  await page.goto(base + '#/vinice/' + plot.id);
  assert.match(await text(page, 'main h1'), /Nad sklepem v přípravě na výsadbu/);
  assert.match(await text(page, '.kv'), /Plánovaná výsadba duben 2027 Plánované odrůdy Pálava 0,6 ha · podnož SO4 · 2 800 sazenic Parcely 1234\/5, 1234\/6/);
  await page.click('[data-action=plant-vineyard]');
  await page.fill('[name=plantedDate]', '2027-04-20');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  const planted = readData().vineyards.find(v => v.id === plot.id);
  assert.equal(planted.stage, undefined);
  assert.equal(planted.plannedPlanting, undefined);
  assert.equal(planted.plantedDate, '2027-04-20');
  assert.deepEqual(planted.varieties, [{ name: 'Pálava', area: 0.6, rootstock: 'SO4', vines: 2800, year: '2027' }]);
  assert.equal(readData().works.filter(w => w.vineyardId === plot.id).length, 1, 'práce z přípravy zůstanou');
  assert.doesNotMatch(await text(page, 'main h1'), /přípravě/);
  assert.match(await text(page, '.kv'), /Výsadba 20\. 4\. 2027/);

  // Úprava vysazené vinice zachová podnož (není ve formuláři vidět).
  await page.click('[data-action=edit-vineyard]');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.equal(readData().vineyards.find(v => v.id === plot.id).varieties[0].rootstock, 'SO4');
}));

test('pozemek v přípravě, který už je v Registru vinic, se importem změní na vinici', () => withApp(async ({ page, readData }) => {
  await page.goto(page.url().replace(/#.*$/, '') + '#/nastaveni');
  await importRegistry(page);
  assert.deepEqual(await page.$$eval('#dlg .item-title .badge', b => b.map(x => x.textContent)), ['nová', 'aktualizace']);
  await page.click('#dlg button[type=submit]');
  await saved(page);
  const v = readData().vineyards.find(x => x.id === 'p1');
  assert.equal(v.regNo, '999999/0002');
  assert.equal(v.stage, undefined);
  assert.equal(v.plannedPlanting, undefined);
}, {
  initialData: {
    version: 1, workers: [], products: [], works: [],
    vineyards: [{ id: 'p1', name: 'Příprava', stage: 'preparation', plannedPlanting: '2026-04', dpb: '600-1100 0202/3', varieties: [] }],
  },
}));

test('jména vinic z dřívějšího importu se doplní na celé reg. číslo, vlastní jména zůstanou', () => withApp(async ({ page, readData }) => {
  await page.goto(page.url().replace(/#.*$/, '') + '#/vinice');
  const list = await text(page, '.list');
  assert.match(list, /Horní trať 999999\/0574 .*reg\. č\. 999999\/0574/);
  assert.match(list, /U sklepa .*reg\. č\. 999999\/0742/);
  assert.doesNotMatch(list, /U sklepa 999999/);

  // Převod proběhne jen jednou: vlastní jméno končící krátkým číslem už se nezmění.
  await page.click('.list .item >> text=Horní trať');
  await page.click('[data-action=edit-vineyard]');
  await page.fill('[name=name]', 'Horní 0574');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  await page.reload();
  await page.waitForSelector('main h1');
  assert.match(await text(page, 'main h1'), /^Horní 0574$/);
}, {
  initialData: {
    version: 1, workers: [], products: [], works: [],
    vineyards: [
      { id: 'a', name: 'Horní trať 0574', regNo: '999999/0574', varieties: [] },
      { id: 'b', name: 'U sklepa', regNo: '999999/0742', varieties: [] },
    ],
  },
}));

test('vlastní název vinice: hlavní jméno všude, výchozí název menším písmem, import ho nepřepíše', () => withApp(async ({ page, readData }) => {
  const base = page.url().replace(/#.*$/, '');
  await page.goto(base + '#/vinice/v1');
  await page.click('[data-action=edit-vineyard]');
  assert.equal(await page.getAttribute('[name=alias]', 'placeholder'), 'Na stráni 999999/0002');
  await page.fill('[name=alias]', 'U sklepa');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.equal(await text(page, 'main h1'), 'U sklepa');
  assert.equal(await text(page, 'main .subtitle'), 'Na stráni 999999/0002');

  await page.goto(base + '#/vinice');
  assert.match(await text(page, '.list'), /U sklepa Na stráni 999999\/0002/);
  await openWorkForm(page);
  assert.deepEqual(await page.$$eval('input[name=vineyards]', e => e.map(x => x.parentElement.textContent.trim())), ['U sklepa']);
  await page.check('input[name=vineyards]');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  await page.goto(base + '#/prace');
  assert.match(await text(page, '.list'), /U sklepa/);

  // Opakovaný import vlastní název zachová, výchozí název taky.
  await page.goto(base + '#/nastaveni');
  await importRegistry(page);
  await page.click('#dlg button[type=submit]');
  await saved(page);
  const v = readData().vineyards.find(x => x.id === 'v1');
  assert.deepEqual([v.alias, v.name], ['U sklepa', 'Na stráni 999999/0002']);
}, {
  initialData: {
    version: 1, workers: [], products: [], works: [],
    vineyards: [{ id: 'v1', name: 'Na stráni 999999/0002', regNo: '999999/0002', varieties: [] }],
  },
}));

test('denní zálohy: po uložení vznikne záloha za dnešek a Data ji ukazují', () => withApp(async ({ page, server }) => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { dirname } = await import('node:path');
  await addVineyard(page, { name: 'Zálohovaná' });
  const folder = join(dirname(server.dataFile), 'zalohy');
  const files = readdirSync(folder);
  assert.deepEqual(files, [`data-${isoDaysAgo(0)}.json`]);
  assert.match(readFileSync(join(folder, files[0]), 'utf8'), /Zálohovaná/);
  await page.goto(page.url().replace(/#.*$/, '') + '#/nastaveni');
  await page.reload();
  await page.waitForSelector('#sync[data-state=disk]', { state: 'attached' });
  assert.match(await text(page, 'main'), /kopie za každý den do .*zalohy \(posledních 30 dní\)/);
}));

test('heslo: bez přihlášení přesměruje na přihlášení, API vrací 401, po přihlášení vše funguje', async () => {
  const { browser } = await import('./helpers.mjs');
  const server = await startServer({ password: 'tajne-heslo' });
  const ctx = await (await browser()).newContext();
  try {
    assert.equal((await fetch(server.url + 'api/data')).status, 401);
    assert.equal((await fetch(server.url + 'js/main.js')).status, 200, 'kód aplikace je veřejný');

    const page = await ctx.newPage();
    await page.goto(server.url);
    assert.match(page.url(), /\/login$/);
    await page.fill('[name=heslo]', 'spatne');
    await page.click('button[type=submit]');
    await page.waitForSelector('.error');
    assert.match(await page.textContent('.error'), /Nesprávné heslo/);

    await page.fill('[name=heslo]', 'tajne-heslo');
    await page.click('button[type=submit]');
    await page.waitForSelector('#sync[data-state=disk]', { state: 'attached' });
    // Lax, ne Strict: Strict cookie iOS nepošle při spuštění aplikace z plochy.
    const cookie = (await ctx.cookies()).find(c => c.name === 'vitinote_session');
    assert.ok(cookie.httpOnly && cookie.sameSite === 'Lax');
    assert.ok(cookie.expires > Date.now() / 1000 + 80 * 86400, 'zapamatované přihlášení vydrží');
    await addVineyard(page, { name: 'Za heslem' });

    await page.goto(server.url + '#/nastaveni');
    await page.click('text=Odhlásit');
    await page.waitForURL(/\/login$/);
    // Po odhlášení aplikace (i z offline cache) narazí na 401 a vrátí se na přihlášení.
    await page.goto(server.url);
    await page.waitForURL(/\/login$/);

    // Bez „Zapamatovat“ jen cookie do zavření prohlížeče.
    await page.fill('[name=heslo]', 'tajne-heslo');
    await page.uncheck('[name=zapamatovat]');
    await page.click('button[type=submit]');
    await page.waitForSelector('#sync[data-state=disk]', { state: 'attached' });
    assert.equal((await ctx.cookies()).find(c => c.name === 'vitinote_session').expires, -1);
  } finally {
    await ctx.close();
    await server.stop();
  }
});

test('ošetřená plocha: jen část vinice, spotřeba a evidence POR podle ní', () => withApp(async ({ page, readData }) => {
  const base = page.url().replace(/#.*$/, '');
  await openWorkForm(page);
  await page.selectOption('[name=activityId]', { label: 'Postřik' });
  await page.check('input[name=vineyards] >> nth=0');
  assert.equal(await page.getAttribute('[name=treatedArea]', 'placeholder'), 'celá: 1 ha');
  await page.selectOption('[name=p-id]', { label: 'Fungi' });
  await page.fill('[name=p-dose]', '2');
  await page.fill('[name=treatedArea]', '1,5');
  await page.click('#dlg button[type=submit]');
  assert.ok(await page.evaluate(() => document.querySelector('#dlg').open), 'větší než výměra se odmítne');
  await page.fill('[name=treatedArea]', '0,4');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.equal(readData().works[0].treatedArea, 0.4);

  // Při více vinicích se plocha nezadává (celé vinice).
  await openWorkForm(page);
  await page.selectOption('[name=activityId]', { label: 'Postřik' });
  await page.check('input[name=vineyards] >> nth=0');
  await page.check('input[name=vineyards] >> nth=1');
  assert.ok(await page.isDisabled('[name=treatedArea]'));
  await page.click('#dlg [data-action=close-dialog] >> nth=0');

  await page.goto(base + '#/pripravky');
  assert.match(await text(page, '.list'), /letos spotřebováno 0,8 l/, '2 l/ha × 0,4 ha');
  await page.goto(base + '#/prace');
  assert.match(await text(page, '.list'), /ošetřeno 0,4 ha/);
  await page.goto(base + '#/nastaveni');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export-por]')]);
  const csv = (await import('node:fs')).readFileSync(await download.path(), 'utf8');
  assert.match(csv, /réva vinná;VITVI;;0,4;Fungi;;Fungicid;2;l;0,8;/);
}, {
  initialData: {
    version: 1, workers: [], works: [],
    vineyards: [{ id: 'v1', name: 'A', area: 1, varieties: [] }, { id: 'v2', name: 'B', area: 2, varieties: [] }],
    products: [{ id: 'p1', name: 'Fungi', kind: 'Fungicid', unit: 'l' }],
  },
}));

test('povolené použití: hlídání počtu aplikací, odstupu a fenofáze BBCH', () => withApp(async ({ page, readData, dialogs, answerDialogs }) => {
  // Pevné datum, aby minulé postřiky byly vždy ve stejném roce (i v lednu).
  await page.clock.setFixedTime(new Date(2026, 6, 15, 10));
  await page.reload();
  await saved(page);
  const spray = async bbch => {
    await openWorkForm(page);
    await page.selectOption('[name=activityId]', { label: 'Postřik' });
    await page.check('input[name=vineyards] >> nth=0');
    await page.selectOption('[name=p-id]', { label: 'Cupro' });
    assert.match(await page.textContent('[name=p-use] option:checked'), /max\. 2× za rok, odstup 10 dní, BBCH 15–77/);
    await page.fill('[name=bbch]', String(bbch));
    await page.click('#dlg button[type=submit]');
  };
  answerDialogs(false);
  await spray(80);
  const msg = dialogs.at(-1);
  assert.match(msg, /3\. aplikace v roce \(povoleno max\. 2×\)/);
  assert.match(msg, /uplyne jen 5 dní, odstup má být aspoň 10 dní/);
  assert.match(msg, /fenofáze BBCH 80 je mimo povolené období \(BBCH 15–77\)/);
  assert.equal(readData().works.length, 2, 'po odmítnutí se nic neuloží');

  answerDialogs(true);
  await page.click('#dlg button[type=submit]');
  await saved(page);
  const w = readData().works.at(-1);
  assert.equal(w.bbch, 80);
  await page.goto(page.url().replace(/#.*$/, '') + '#/prace');
  assert.match(await text(page, '.list'), /BBCH 80/);
}, {
  initialData: (() => {
    const use = { id: 'u1', crops: ['Réva moštová'], pest: 'plíseň révová', phi: '21', phiDays: 21, dose: '2 kg/ha', doseMax: 2, doseUnit: 'kg/ha',
      note: '1) od: 15 BBCH, do: 77 BBCH3) max. 2x za rok, v intervalu 10 dnů' };
    const sprayWork = (id, date) => ({ id, vineyardId: 'v1', date, type: 'Postřik', status: 'done', workers: [], products: [{ productId: 'p1', dose: 2, useId: 'u1' }] });
    return {
      version: 1, workers: [],
      vineyards: [{ id: 'v1', name: 'A', area: 1, varieties: [] }],
      products: [{ id: 'p1', name: 'Cupro', kind: 'Fungicid', unit: 'kg', regNo: '9001-1', uses: [use] }],
      works: [sprayWork('a', '2026-06-15'), sprayWork('b', '2026-07-10')],
    };
  })(),
}));

test('evidence POR podle nařízení (EU) 2023/564: všechny údaje v exportu a upozornění na chybějící', () => withApp(async ({ page }) => {
  await openWorkForm(page);
  await page.selectOption('[name=activityId]', { label: 'Postřik' });
  await page.check('input[name=vineyards] >> nth=0');
  await page.fill('[name=startTime]', '06:30');
  await page.fill('[name=bbch]', '57');
  await page.selectOption('[name=p-id]', { label: 'Cupro' });
  await page.fill('[name=p-dose]', '2');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  await openWorkForm(page);
  await page.selectOption('[name=activityId]', { label: 'Postřik' });
  await page.check('input[name=vineyards] >> nth=1');
  await page.selectOption('[name=p-id]', { label: 'Bez čísla' });
  await page.fill('[name=p-dose]', '1');
  await page.click('#dlg button[type=submit]');
  await saved(page);

  await page.goto(page.url().replace(/#.*$/, '') + '#/nastaveni');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export-por]')]);
  const csv = (await import('node:fs')).readFileSync(await download.path(), 'utf8').replace(/^﻿/, '').split('\r\n');
  assert.equal(csv[0], 'Datum od;Datum do;Čas zahájení;Vinice;Katastrální území;Kód DPB;Plodina;Kód EPPO;BBCH;Ošetřená plocha (ha);'
    + 'Přípravek / hnojivo;Reg. číslo (povolení);Druh;Dávka na ha;Jednotka;Celkové množství;Voda l/ha;Účel;Ochranná lhůta');
  assert.equal(csv[1], `${isoDaysAgo(0)};;06:30;A;Testov;600-1100 0101/1;réva vinná;VITVI;57;1;Cupro;9001-1;Fungicid;2;kg;2;;;21`);
  assert.match(await text(page, '#toast'), /chybí reg\. číslo přípravku u 1 a kód DPB vinice u 1 záznamů/);
}, {
  initialData: {
    version: 1, workers: [], works: [],
    vineyards: [
      { id: 'v1', name: 'A', area: 1, ku: 'Testov', dpb: '600-1100 0101/1', varieties: [] },
      { id: 'v2', name: 'B', area: 1, varieties: [] },
    ],
    products: [
      { id: 'p1', name: 'Cupro', kind: 'Fungicid', unit: 'kg', regNo: '9001-1', phiDays: 21 },
      { id: 'p2', name: 'Bez čísla', kind: 'Fungicid', unit: 'l' },
    ],
  },
}));

test('vyhledávání v pracích: poznámka, přípravek, pracovník, bez diakritiky, více slov', () => withApp(async ({ page }) => {
  // Pevné datum: na začátku ledna by práce „před pár dny“ patřily do loňska.
  await page.clock.setFixedTime(new Date(2026, 6, 15, 10));
  await page.reload();
  await saved(page);
  await page.goto(page.url().replace(/#.*$/, '') + '#/prace');
  const search = async q => {
    await page.fill('[data-filter=q]', q);
    await page.waitForFunction(q => document.querySelector('main p.muted')?.dataset.q === q, q);
    return text(page, 'main p.muted');
  };
  assert.match(await search('kupri'), /^1 záznamů/);
  assert.match(await search('zlutá skvrna'), /^1 záznamů/, 'bez diakritiky, všechna slova');
  assert.match(await search('petr'), /^2 záznamů/);
  assert.match(await search('petr rez'), /^1 záznamů/);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.filter), 'q', 'pole zůstane aktivní');
  assert.match(await search('nic takového'), /^0 záznamů/);
}, {
  initialData: {
    version: 1,
    workers: [{ id: 'p1', name: 'Petr' }],
    vineyards: [{ id: 'v1', name: 'Vinice', area: 1, varieties: [] }],
    products: [{ id: 'x', name: 'Kuprikol', kind: 'Fungicid', unit: 'kg' }],
    works: [
      { id: 'a', vineyardId: 'v1', date: '2026-07-12', type: 'Postřik', status: 'done', workers: [], products: [{ productId: 'x', dose: 2 }] },
      { id: 'b', vineyardId: 'v1', date: '2026-07-13', type: 'Řez', status: 'done', workers: [{ workerId: 'p1', hours: 2 }], products: [], note: 'žlutá skvrna na listech' },
      { id: 'c', vineyardId: 'v1', date: '2026-07-14', type: 'Vázání', status: 'done', workers: [{ workerId: 'p1', hours: 1 }], products: [] },
    ],
  },
}));

test('kalendář prací: týdny a dny, vícedenní práce v každém dni, celý rok jen dny s prací', () => withApp(async ({ page }) => {
  await page.goto(page.url().replace(/#.*$/, '') + '#/prace');
  await page.selectOption('#year', '2025');
  await page.click('[data-action=works-view][data-view=calendar]');
  await page.selectOption('[data-filter=month]', '03');
  const week = await text(page, '.cal-week >> nth=2');  // 1. 3. 2025 je sobota → první je 9. týden
  assert.match(week, /^11\. týden 10\. 3\. 2025 – 16\. 3\. 2025/);
  assert.match(week, /Po 10\. 3\. Řez Vinice · 6 h ↔ Út 11\. 3\. Řez Vinice · 6 h ↔ St 12\. 3\. Řez Vinice · 6 h ↔ Čt 13\. 3\. – Pá 14\. 3\. Vázání Vinice/);
  assert.equal(await page.locator('.cal-week').count(), 6, 'březen 2025 zasahuje do 6 týdnů');

  await page.selectOption('[data-filter=month]', '');
  assert.equal(await page.locator('.cal-day').count(), 4, 'celý rok: jen dny s prací');
  await page.click('.chip >> text=Vázání');
  assert.equal(await page.textContent('#dlg-title'), 'Upravit práci');
}, {
  initialData: {
    version: 1, workers: [], products: [],
    vineyards: [{ id: 'v1', name: 'Vinice', area: 1, varieties: [] }],
    works: [
      { id: 'a', vineyardId: 'v1', date: '2025-03-10', dateTo: '2025-03-12', type: 'Řez', status: 'done', workers: [{ workerId: 'x', hours: 6 }], products: [] },
      { id: 'b', vineyardId: 'v1', date: '2025-03-14', type: 'Vázání', status: 'done', workers: [], products: [] },
    ],
  },
}));

test('stroje: založení, motohodiny u práce, přehled a náklady za období', () => withApp(async ({ page, readData }) => {
  const base = page.url().replace(/#.*$/, '');
  await page.goto(base + '#/pracovnici');
  await page.click('[data-action=new-machine]');
  await page.fill('[name=name]', 'Traktor');
  await page.fill('[name=rate]', '450');
  await page.click('#dlg button[type=submit]');
  await saved(page);

  await openWorkForm(page);
  await page.check('input[name=vineyards] >> nth=0');
  await page.selectOption('[name=m-id]', { label: 'Traktor' });
  await page.fill('[name=m-hours]', '2,5');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.deepEqual(readData().works[0].machines, [{ machineId: readData().machines[0].id, hours: 2.5 }]);

  await page.goto(base + '#/prace');
  assert.match(await text(page, '.list'), /Traktor 2,5 mth/);
  await page.goto(base + '#/pracovnici');
  assert.match(await text(page, 'main'), /Stroje.*Traktor 2,5 450 1 125 Kč.*Celkem 2,5 1 125 Kč/);
}, {
  initialData: { version: 1, workers: [], products: [], works: [], vineyards: [{ id: 'v1', name: 'A', area: 1, varieties: [] }] },
}));

test('sklad přípravků: nákupy, spotřeba v postřicích, zásoba, oprava stavu a průměrná cena', () => withApp(async ({ page, readData }) => {
  await page.goto(page.url().replace(/#.*$/, '') + '#/pripravky');
  const stock = () => text(page, '.list .stock');
  assert.equal(await stock(), '-3 kg', 'spotřeba bez nákupu = záporná zásoba');

  const buy = async (qty, price) => {
    await page.click('[data-action=new-purchase]');
    await page.fill('[name=qty]', qty);
    if (price) await page.fill('[name=price]', price);
    await page.click('#dlg button[type=submit]');
    await saved(page);
  };
  await buy('10', '1000');
  await buy('5', '800');
  assert.equal(await stock(), '12 kg');
  assert.match(await text(page, '.list'), /120 Kč\/kg/, '(1000 + 800) / 15 kg');
  await buy('-2');
  assert.equal(await stock(), '10 kg', 'oprava stavu po inventuře');
  assert.match(await text(page, 'main'), new RegExp(`Nákupy ${new Date().getFullYear()}.*Celkem 1 800 Kč`));
  assert.equal(readData().purchases.length, 3);

  await page.click('tr[data-action=edit-purchase] >> nth=0');
  await page.click('#dlg-delete');
  await saved(page);
  assert.equal(readData().purchases.length, 2);
}, {
  initialData: {
    version: 1, workers: [],
    vineyards: [{ id: 'v1', name: 'A', area: 1.5, varieties: [] }],
    products: [{ id: 'p1', name: 'Cupro', kind: 'Fungicid', unit: 'kg' }],
    works: [{ id: 'w', vineyardId: 'v1', date: isoDaysAgo(1), type: 'Postřik', status: 'done', workers: [], products: [{ productId: 'p1', dose: 2 }] }],
  },
}));

test('náklady: lidé, stroje a přípravky na vinici a hektar, upozornění na chybějící sazby', () => withApp(async ({ page }) => {
  const base = page.url().replace(/#.*$/, '');
  // Lidé 2 h × 200 = 400, stroj 1 mth × 400 = 400, přípravek 2 kg/ha × 0,5 ha × 100 Kč = 100 → 900 Kč, 1 800 Kč/ha.
  await page.goto(base + '#/vinice/v1');
  assert.match(await text(page, '.stats'), /900 Kč náklady letos \(1 800 Kč\/ha\) lidé 400 · stroje 400 · přípravky 100/);
  assert.match(await text(page, 'main'), /bez sazby nebo ceny \(1×\)/);
  await page.goto(base + '#/vinice');
  assert.match(await text(page, 'main'), /Náklady \d{4} Vinice Lidé Stroje Přípravky Celkem Kč Kč\/ha A 400 400 100 900 1 800 Celkem 400 400 100 900 1 800/);
}, {
  initialData: {
    version: 1,
    workers: [{ id: 'p1', name: 'Jan', rate: 200 }, { id: 'p2', name: 'Bez sazby' }],
    machines: [{ id: 'm1', name: 'Traktor', rate: 400 }],
    vineyards: [{ id: 'v1', name: 'A', area: 0.5, varieties: [] }],
    products: [{ id: 'x', name: 'Cupro', kind: 'Fungicid', unit: 'kg' }],
    purchases: [{ id: 'n', productId: 'x', date: isoDaysAgo(10), qty: 10, price: 1000 }],
    works: [
      { id: 'a', vineyardId: 'v1', date: isoDaysAgo(1), type: 'Postřik', status: 'done',
        workers: [{ workerId: 'p1', hours: 2 }], machines: [{ machineId: 'm1', hours: 1 }], products: [{ productId: 'x', dose: 2 }] },
      { id: 'b', vineyardId: 'v1', date: isoDaysAgo(1), type: 'Řez', status: 'done', workers: [{ workerId: 'p2', hours: 3 }], products: [] },
    ],
  },
}));

test('karta vinice k tisku: obsah za rok, tisk skryje ovládání, PDF', () => withApp(async ({ page }) => {
  const base = page.url().replace(/#.*$/, '');
  await page.goto(base + '#/vinice/v1');
  await page.click('text=Tisk / PDF');
  await page.waitForSelector('.print-card');
  const card = await text(page, '.print-card');
  assert.match(card, /U sklepa Karta vinice · rok \d{4}/);
  assert.match(card, /Výchozí název Trať 999999\/0001 Výměra 0,5 ha Reg\. číslo 999999\/0001 Kód DPB 600-1100 0101\/1/);
  assert.match(card, /réva vinná \(EPPO VITVI\)/);
  assert.match(card, /Odrůdy Odrůda ha Rok výsadby Podnož Keřů Pálava 0,5 2015 SO4 2 000/);
  assert.match(card, /Postřik Jan 2 h Traktor 1 mth/);
  assert.match(card, /Ošetření \d{4} .* Cupro 9001-1 2 kg 0,5 1 kg plíseň 57/);
  assert.match(card, /Náklady \d{4} Lidé 400 Kč Stroje 400 Kč Přípravky 100 Kč Celkem 900 Kč \(1 800 Kč\/ha\)/);

  await page.emulateMedia({ media: 'print' });
  assert.ok(!(await page.isVisible('.topbar')) && !(await page.isVisible('.nav')) && !(await page.isVisible('[data-action=print]')));
  const pdf = await page.pdf({ format: 'A4' });
  assert.ok(pdf.length > 5000 && pdf.subarray(0, 4).toString() === '%PDF');
}, {
  initialData: {
    version: 1,
    workers: [{ id: 'p1', name: 'Jan', rate: 200 }],
    machines: [{ id: 'm1', name: 'Traktor', rate: 400 }],
    vineyards: [{ id: 'v1', name: 'Trať 999999/0001', alias: 'U sklepa', regNo: '999999/0001', dpb: '600-1100 0101/1', area: 0.5,
      varieties: [{ name: 'Pálava', area: 0.5, year: '2015', rootstock: 'SO4', vines: 2000 }] }],
    products: [{ id: 'x', name: 'Cupro', kind: 'Fungicid', unit: 'kg', regNo: '9001-1', phiDays: 21, price: 100 }],
    works: [{ id: 'a', vineyardId: 'v1', date: isoDaysAgo(1), type: 'Postřik', status: 'done', target: 'plíseň', bbch: 57,
      workers: [{ workerId: 'p1', hours: 2 }], machines: [{ machineId: 'm1', hours: 1 }], products: [{ productId: 'x', dose: 2 }] }],
  },
}));

test('registr ÚKZÚZ: nahrání hotového výtahu ze souboru (když stažení na serveru neprojde)', () => withApp(async ({ page }) => {
  const { spawnSync } = await import('node:child_process');
  const { writeFileSync, mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const out = spawnSync('python3', [join(APP_DIR, 'por_registry.py'), join(FIXTURES, 'registr-por.xml')], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  const file = join(mkdtempSync(join(tmpdir(), 'vitinote-por-')), 'por-reva.json');
  writeFileSync(file, out.stdout);

  await page.goto(page.url().replace(/#.*$/, '') + '#/pripravky');
  await page.setInputFiles('[data-por-upload]', join(FIXTURES, 'registr-vinic.xml'));
  await page.waitForFunction(() => /Nahrání registru selhalo/.test(document.querySelector('#toast').textContent));
  await page.setInputFiles('[data-por-upload]', file);
  await page.waitForSelector('text=2 povolených přípravků pro révu');
  await page.click('.page-head [data-action=new-product]');
  await page.fill('#por-search', 'starotox');
  assert.match(await text(page, '#por-results'), /Starotox 10 EC 9002-1/);
}));

test('offline cache: každý modul z js/ je v seznamu sw.js a všechny soubory jdou stáhnout', () => withApp(async ({ server }) => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const sw = readFileSync(join(APP_DIR, 'sw.js'), 'utf8');
  const assets = [...sw.match(/const ASSETS = \[([\s\S]*?)\];/)[1].matchAll(/'\.\/([^']*)'/g)].map(m => m[1]);
  const modules = readdirSync(join(APP_DIR, 'js'), { recursive: true }).filter(f => f.endsWith('.js')).map(f => `js/${f}`);
  for (const m of modules) assert.ok(assets.includes(m), `${m} chybí v ASSETS v sw.js`);
  for (const a of assets) {
    const res = await fetch(server.url + a);
    assert.equal(res.status, 200, a);
    if (a.endsWith('.js')) assert.match(res.headers.get('content-type'), /javascript/, a);
  }
}));

test('manifest a ikony pro instalaci', () => withApp(async ({ server }) => {
  const manifest = await (await fetch(server.url + 'manifest.webmanifest')).json();
  const sizes = manifest.icons.filter(i => i.type === 'image/png').map(i => `${i.sizes} ${i.purpose}`);
  assert.deepEqual(sizes, ['192x192 any', '512x512 any', '512x512 maskable']);
  for (const src of [...manifest.icons.map(i => i.src), 'apple-touch-icon.png']) {
    const res = await fetch(server.url + src);
    assert.equal(res.status, 200, src);
  }
}));

test('prohlášení o produkci: po reg. číslech, víno z výlisnosti, kategorie, neznámá odrůda a CSV', () => {
  const harvest = (id, vineyardId, date, rows, extra) => ({ id, vineyardId, date, type: 'Sklizeň', status: 'done', workers: [], products: [], harvest: rows, ...extra });
  return withApp(async ({ page, readData }) => {
    const base = page.url().replace(/#.*$/, '');
    await page.goto(base + '#/vinice');
    await page.selectOption('#year', '2025');
    await page.click('a[href="#/prohlaseni"]');
    await page.waitForSelector('main h1:has-text("Prohlášení")');
    assert.equal(await text(page, 'main h1'), 'Prohlášení o produkci 2025');
    assert.match(await text(page, 'main'), /do 15\. 1\. 2026/);
    const list = () => text(page, 'main .list');
    // Ryzlink a Frankovka podle seznamu, „celá vinice“ jednobarevné vinice, souhrn bílých, vinice bez reg. čísla zvlášť, příprava ne.
    assert.match(await list(), /^999999\/0001 Horní, Malá hrozny 2 000 kg · víno bílé 840 l · červené\/růžové 560 l/);
    assert.match(await list(), /999999\/0002 Dolní hrozny 500 kg · víno bílé 70 l · červené\/růžové 280 l/);
    assert.match(await list(), /bez reg\. čísla Nová hrozny 300 kg · víno bílé 0 l · červené\/růžové 0 l · 300 kg bez barvy$/);
    assert.match(await text(page, 'main'), /Celkem: hrozny 2 800 kg · víno bílé 910 l · červené\/růžové 840 l/);
    assert.match(await text(page, 'main'), /Neznámá barva odrůdy .*300 kg zatím není ve víně.*Novinka X/);

    await page.selectOption('[data-variety-color="Novinka X"]', 'red');
    await saved(page);
    assert.deepEqual(readData().varietyColors, { 'novinka x': 'red' });
    assert.match(await list(), /bez reg\. čísla Nová hrozny 300 kg · víno bílé 0 l · červené\/růžové 210 l$/);
    assert.equal(await page.$('[data-variety-color]'), null);

    // Kategorie platí pro všechny vinice se stejným reg. číslem a pamatuje se.
    await page.selectOption('[data-wine-category="v1,v5"]', 'chzo');
    await saved(page);
    assert.deepEqual(readData().vineyards.map(v => v.wineCategory), ['chzo', undefined, undefined, undefined, 'chzo']);

    // Výlisnost z číselníku v Data.
    await page.goto(base + '#/nastaveni');
    assert.equal(await page.inputValue('#press-white'), '0,7');
    await page.fill('#press-white', '0,65');
    await page.press('#press-white', 'Tab');
    await saved(page);
    assert.deepEqual(readData().pressYield, { white: 0.65, red: 0.7 });
    await page.goto(base + '#/prohlaseni');
    await page.waitForSelector('main h1:has-text("Prohlášení")');
    assert.match(await list(), /^999999\/0001 Horní, Malá hrozny 2 000 kg · víno bílé 780 l/);

    const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export-harvest-declaration]')]);
    assert.equal(download.suggestedFilename(), 'vitinote-prohlaseni-o-produkci-2025.csv');
    const csv = (await import('node:fs')).readFileSync(await download.path(), 'utf8');
    assert.match(csv, /^﻿Registrační číslo vinice;Vinice;Vlastní hrozny \(kg\);Víno bílé \(l\);Víno červené\/růžové \(l\);/);
    assert.match(csv, /\n999999\/0001;Horní, Malá;2000;780;560;0;0;0;Víno s CHZO/);
    assert.match(csv, /\n999999\/0002;Dolní;500;65;280;0;0;0;\r?\n/);
  }, {
    initialData: {
      version: 1,
      vineyards: [
        { id: 'v1', name: 'Horní', area: 1, regNo: '999999/0001', varieties: [{ name: 'Ryzlink rýnský', area: 0.5 }, { name: 'Frankovka', area: 0.5 }] },
        { id: 'v2', name: 'Dolní', area: 0.5, regNo: '999999/0002', varieties: [{ name: 'Rulandské modré', area: 0.5 }] },
        { id: 'v3', name: 'Nová', area: 0.2, varieties: [{ name: 'Novinka X', area: 0.2 }] },
        { id: 'v4', name: 'Pole', area: 1, stage: 'preparation', regNo: '999999/0004', varieties: [] },
        { id: 'v5', name: 'Malá', area: 0.1, regNo: '999999/0001', varieties: [{ name: 'Pálava', area: 0.1 }] },
      ],
      workers: [], products: [],
      works: [
        harvest('a', 'v1', '2025-09-20', [{ variety: 'Ryzlink rýnský', kg: 1000.4, sugar: 20 }, { variety: 'Frankovka', kg: 800 }]),
        harvest('b', 'v1', '2025-10-02', [{ variety: 'Ryzlink rýnský', kg: 200 }], { dateTo: '2025-10-03' }),
        harvest('c', 'v1', '2025-10-10', [{ variety: 'Frankovka', kg: 999 }], { status: 'planned' }),
        harvest('d', 'v2', '2024-09-20', [{ variety: '', kg: 700 }]),
        harvest('f', 'v2', '2025-09-21', [{ variety: '', kg: 400 }, { variety: '', color: 'white', kg: 100 }]),
        harvest('e', 'v3', '2025-09-25', [{ variety: 'Novinka X', kg: 300 }]),
      ],
    },
  });
});

test('přehled: připomínka prohlášení o produkci od 15. 12. do 15. 1.', () => withApp(async ({ page }) => {
  const at = async (y, m, d) => {
    await page.clock.setFixedTime(new Date(y, m - 1, d, 10));
    await page.goto(page.url().replace(/#.*$/, ''));
    await page.reload();
    await saved(page);
  };
  const box = '#declaration-reminder';
  await at(2025, 12, 14);
  assert.equal(await page.$(box), null);
  await at(2025, 12, 15);
  assert.match(await text(page, box), /Prohlášení o produkci 2025 do 15\. 1\. 2026 hrozny 800 kg/);
  await at(2026, 1, 16);
  assert.equal(await page.$(box), null);
  await at(2027, 1, 10);
  assert.match(await text(page, box), /Prohlášení o produkci 2026 .*v deníku není za rok 2026 žádná sklizeň/);
  await at(2026, 1, 15);
  assert.match(await text(page, box), /dnes poslední den/);
  // V lednu odkaz otevře prohlášení za loňský rok.
  await page.click(`${box} .item`);
  await page.waitForSelector('main h1:has-text("Prohlášení o produkci 2025")');
}, {
  initialData: {
    version: 1, workers: [], products: [],
    vineyards: [{ id: 'v1', name: 'Horní', area: 1, regNo: '999999/0001', varieties: [{ name: 'Frankovka', area: 1 }] }],
    works: [{ id: 'a', vineyardId: 'v1', date: '2025-09-20', type: 'Sklizeň', status: 'done', workers: [], products: [], harvest: [{ variety: 'Frankovka', kg: 800 }] }],
  },
}));

test('rychlý zápis: rozpracovaná vinice, pokračování, dokončení a postup', () => withApp(async ({ page, readData }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 30, 10));
  await page.reload();
  await saved(page);
  const base = page.url().replace(/#.*$/, '');
  const pick = name => page.click(`#dlg .pick:has-text("${name}")`);
  const submit = async () => { await page.click('#dlg button[type=submit]'); await saved(page); };

  await page.click('.topbar [data-action=quick-work]');
  await page.click('#dlg button[type=submit]');
  assert.ok(await page.$('#dlg[open]'), 'bez činnosti a vinice se neuloží');
  await pick('Řez');
  await pick('Horní');
  await page.fill('[data-id=p1] input', '6,5');
  await page.fill('[name=new-worker]', 'Eva');
  await page.fill('[name=new-hours]', '5');
  assert.match(await page.getAttribute('[name=vinesDone]', 'placeholder'), /^z 1\s000$/);
  await page.fill('[name=vinesDone]', '400');
  await submit();
  const eva = readData().workers.find(w => w.name === 'Eva').id;
  const first = readData().works[0];
  assert.deepEqual([first.date, first.status, first.progress, first.vinesDone], ['2026-12-30', 'done', 'open', 400]);
  assert.deepEqual(first.workers, [{ workerId: 'p1', hours: 6.5 }, { workerId: eva, hours: 5 }]);
  assert.match(await text(page, '#open-runs'), /Řez Horní 1 den · 11,5 h · naposledy 30\. 12\. 2026 · zapsáno 400 z 1 000 keřů Pokračovat ✓ Hotovo/);

  // Pokračování po Novém roce: činnost a vinice jsou vybrané, počet keřů není povinný.
  await page.clock.setFixedTime(new Date(2027, 0, 4, 10));
  await page.goto(base);
  await page.reload();
  await saved(page);
  await page.click('#open-runs >> text=Pokračovat');
  assert.deepEqual(await page.$$eval('#dlg .pick input:checked', e => e.map(x => x.value)), ['act-rez', 'v1', 'open']);
  await page.fill('[data-id=p1] input', '4');
  await submit();
  assert.match(await text(page, '#open-runs'), /Řez Horní 2 dny · 15,5 h · naposledy 4\. 1\. 2027 · zapsáno 400 z 1 000 keřů/);

  await page.goto(base + '#/postup');
  await page.waitForSelector('#runs-open');
  assert.match(await text(page, '#runs-open'), /^Rozpracováno \(1\) Horní/);
  assert.match(await text(page, '#runs-rest'), /^Nezačato \(1\) Dolní 1 ha Zapsat$/);

  // Hotovo bez dalšího zápisu.
  await page.goto(base + '#/');
  await page.click('#open-runs [data-action=finish-run]');
  await saved(page);
  assert.equal(await page.$('#open-runs'), null);
  assert.deepEqual(readData().works.map(w => w.progress), ['open', 'finished']);
  await page.goto(base + '#/postup');
  await page.waitForSelector('#runs-done');
  assert.match(await text(page, '#runs-done'), /^Hotovo \(1\) Horní 2 dny · 15,5 h · hotovo 4\. 1\. 2027$/);

  // Dvě vinice najednou: hodiny se rozdělí, počet keřů zadat nejde.
  await page.click('.topbar [data-action=quick-work]');
  await pick('Vázání');
  await pick('Horní');
  await pick('Dolní');
  assert.ok(await page.isDisabled('[name=vinesDone]'));
  await page.fill('[data-id=p1] input', '4');
  await pick('Hotovo (celá vinice)');
  await submit();
  assert.deepEqual(readData().works.slice(2).map(w => [w.vineyardId, w.workers[0].hours, w.progress, w.vinesDone]), [['v1', 2, 'finished', null], ['v2', 2, 'finished', null]]);
}, {
  initialData: {
    version: 1, products: [], works: [], workers: [{ id: 'p1', name: 'Jan' }],
    vineyards: [{ id: 'v1', name: 'Horní', area: 1, varieties: [{ name: 'Pálava', area: 1, vines: 1000 }] }, { id: 'v2', name: 'Dolní', area: 1, varieties: [] }],
  },
}));

test('rychlý zápis: přechod do podrobností, postřik a starší zápis bez stavu', () => withApp(async ({ page, readData }) => {
  // Rozepsané hodnoty se přenesou.
  await page.click('.topbar [data-action=quick-work]');
  await page.click('#dlg .pick:has-text("Vázání")');
  await page.click('#dlg .pick:has-text("Horní")');
  await page.fill('[data-id=p1] input', '3');
  await page.click('#dlg .pick:has-text("Hotovo (celá vinice)")');
  await page.click('#dlg [data-action=full-work]');
  assert.equal(await page.inputValue('[name=activityId]'), 'act-vazani');
  assert.ok(await page.isChecked('input[name=vineyards][value=v1]'));
  await page.fill('[name=note]', 'nové dráty');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  const w = readData().works.at(-1);
  assert.deepEqual([w.progress, w.note, w.workers], ['finished', 'nové dráty', [{ workerId: 'p1', hours: 3 }]]);

  // Postřik otevře podrobný formulář sám a postup neukládá.
  await page.click('.topbar [data-action=quick-work]');
  await page.click('#dlg .pick:has-text("Horní")');
  await page.click('#dlg .more summary >> nth=0');
  await page.click('#dlg .pick:has-text("Postřik")');
  await page.waitForSelector('#products-section:not([hidden])');
  assert.ok(await page.isHidden('#vines-done'));
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.equal(readData().works.at(-1).progress, undefined);

  // Starší zápis: úprava bez výběru stav nepřidá a do rozpracovaných nespadne.
  await page.goto(page.url().replace(/#.*$/, '') + '#/prace');
  await page.click('[data-action=edit-work][data-id=old]');
  assert.equal(await page.inputValue('[name=status]'), 'done');
  await page.fill('[name=note]', 'upraveno');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  const old = readData().works.find(x => x.id === 'old');
  assert.deepEqual([old.note, old.progress], ['upraveno', undefined]);
  await page.goto(page.url().replace(/#.*$/, '') + '#/');
  await page.waitForSelector('.stats');
  assert.equal(await page.$('#open-runs'), null);
}, {
  initialData: {
    version: 1, products: [], workers: [{ id: 'p1', name: 'Jan' }],
    vineyards: [{ id: 'v1', name: 'Horní', area: 1, varieties: [] }],
    works: [{ id: 'old', vineyardId: 'v1', date: `${new Date().getFullYear()}-01-01`, type: 'Řez', status: 'done', workers: [], products: [] }],
  },
}));

test('stav práce: plánováno, rozpracováno, hotovo ve formuláři, seznamu i filtru', () => withApp(async ({ page, readData }) => {
  await page.clock.setFixedTime(new Date(2026, 6, 15, 10));
  await page.goto(page.url().replace(/#.*$/, '') + '#/prace');
  await page.reload();
  await saved(page);
  const states = () => page.$$eval('[name=status] option', o => o.map(x => x.textContent));
  const work = () => readData().works.find(w => w.id === 'plan');
  await page.click('[data-action=edit-work][data-id=plan]');
  assert.deepEqual(await states(), ['Plánováno', 'Rozpracováno', 'Hotovo (celá vinice)']);
  assert.equal(await page.inputValue('[name=status]'), 'planned');
  assert.ok(await page.isHidden('#vines-done'));
  // Ošetření má jen plánováno / provedeno, zpět u běžné práce se stav vrátí.
  await page.selectOption('[name=activityId]', { label: 'Postřik' });
  assert.deepEqual(await states(), ['Plánováno', 'Provedeno']);
  await page.selectOption('[name=activityId]', { label: 'Řez' });
  assert.equal(await page.inputValue('[name=status]'), 'planned');
  await page.click('#dlg [data-action=close-dialog] >> nth=0');

  // Naplánovanou práci jde jen začít.
  await page.click('[data-action=complete-work][data-progress=open]');
  await saved(page);
  assert.deepEqual([work().status, work().progress, work().date], ['done', 'open', '2026-07-15']);
  assert.match(await text(page, '.list'), /Řez rozpracováno Horní/);
  await page.selectOption('[data-filter=status]', 'open');
  await page.waitForFunction(() => document.querySelectorAll('.list .item').length === 1);

  await page.click('[data-action=edit-work][data-id=plan]');
  assert.equal(await page.inputValue('[name=status]'), 'open');
  await page.selectOption('[name=status]', 'finished');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.deepEqual([work().status, work().progress], ['done', 'finished']);
  assert.match(await text(page, 'main'), /Žádné záznamy/);
  await page.selectOption('[data-filter=status]', '');
}, {
  initialData: {
    version: 1, products: [], workers: [],
    vineyards: [{ id: 'v1', name: 'Horní', area: 1, varieties: [] }],
    works: [
      { id: 'plan', vineyardId: 'v1', date: '2026-07-20', activityId: 'act-rez', status: 'planned', workers: [], products: [], harvest: [] },
      { id: 'b', vineyardId: 'v1', date: '2026-07-01', activityId: 'act-vazani', status: 'done', progress: 'finished', workers: [], products: [], harvest: [] },
    ],
  },
}));

test('statistika výsadby: odrůdy, barva, stáří a hustota bez pozemků v přípravě', () => withApp(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 6, 15, 10));
  await page.goto(page.url().replace(/#.*$/, '') + '#/vinice');
  await page.click('a[href="#/statistika"]');
  await page.waitForSelector('#stat-varieties');
  assert.match(await text(page, '.stats'), /^2 ha výměra vinic 3 odrůd 7 000 keřů 4 000 keřů na ha v průměru$/);
  // Stejná odrůda ve dvou vinicích (i s jiným zápisem) se sečte, příprava chybí.
  assert.match(await text(page, '#stat-varieties'),
    /^Odrůdy podle výměry Müller Thurgau 1 ha · 50 % 5 000 keřů · Horní, Dolní Frankovka 0,75 ha · 38 % 2 000 keřů · Horní Novinka X 0,25 ha · 13 % Dolní$/);
  assert.equal(await text(page, '#stat-colors'), 'Bílé a modré Bílé odrůdy 1 ha · 50 % Modré odrůdy 0,75 ha · 38 % Neznámá barva 0,25 ha · 13 %');
  assert.equal(await text(page, '#stat-ages'), 'Stáří výsadby do 4 let 0,5 ha · 25 % 20–29 let 1,25 ha · 63 % bez roku výsadby 0,25 ha · 13 %');
  assert.equal(await text(page, '#stat-density'), 'Hustota výsadby (keřů na ha) Dolní 6 000 jen z odrůd s výměrou i počtem keřů Horní 3 200');
  assert.deepEqual(await page.$$eval('#stat-varieties .bar span', e => e.map(x => x.style.width)), ['100%', '75%', '25%']);
  await page.click('#stat-density a >> nth=0');
  await page.waitForSelector('main h1:has-text("Dolní")');
}, {
  initialData: {
    version: 1, workers: [], products: [], works: [],
    vineyards: [
      { id: 'v1', name: 'Horní', area: 1.25, varieties: [{ name: 'Müller Thurgau', area: 0.5, vines: 2000, year: '2000' }, { name: 'Frankovka', area: 0.75, vines: 2000, year: '2000' }] },
      { id: 'v2', name: 'Dolní', area: 0.75, varieties: [{ name: 'Müller-Thurgau', area: 0.5, vines: 3000, year: '2023' }, { name: 'Novinka X', area: 0.25 }] },
      { id: 'v3', name: 'Pole', area: 3, stage: 'preparation', varieties: [{ name: 'Pálava', area: 3, vines: 9000 }] },
    ],
  },
}));

test('počet keřů: součet u vinice i za všechny vinice, příprava zvlášť', () => withApp(async ({ page }) => {
  const base = page.url().replace(/#.*$/, '');
  await page.goto(base + '#/vinice');
  await page.waitForSelector('#vineyards-total');
  assert.match(await text(page, 'main'), /Dvě odrůdy .*1 ha · 1 750 keřů/);
  assert.match(await text(page, 'main'), /Pole .*0,3 ha · 900 sazenic/);
  assert.equal(await text(page, '#vineyards-total'), 'Celkem: 1,5 ha · 2 250 keřů');
  await page.goto(base + '#/vinice/v1');
  await page.waitForSelector('.kv');
  assert.match(await text(page, '.kv'), /Keřů celkem 1 750/);
}, {
  initialData: {
    version: 1, workers: [], products: [], works: [],
    vineyards: [
      { id: 'v1', name: 'Dvě odrůdy', area: 1, varieties: [{ name: 'Pálava', area: 0.5, vines: 1000 }, { name: 'Frankovka', area: 0.5, vines: 750 }] },
      { id: 'v2', name: 'Jedna', area: 0.5, varieties: [{ name: 'Pálava', area: 0.5, vines: 500 }] },
      { id: 'v3', name: 'Pole', area: 0.3, stage: 'preparation', varieties: [{ name: 'Pálava', area: 0.3, vines: 900 }] },
    ],
  },
}));

test('sklizeň jako souhrn bílých a modrých hroznů', () => withApp(async ({ page, readData }) => {
  await openWorkForm(page);
  await page.selectOption('[name=activityId]', { label: 'Sklizeň' });
  await page.check('input[name=vineyards] >> nth=0');
  await page.selectOption('.row-harvest >> nth=0 >> select', '#white');
  await page.fill('.row-harvest >> nth=0 >> [name=h-kg]', '600');
  await page.click('[data-action=add-harvest-row]');
  await page.selectOption('.row-harvest >> nth=1 >> select', '#red');
  await page.fill('.row-harvest >> nth=1 >> [name=h-kg]', '400');
  await page.click('#dlg button[type=submit]');
  await saved(page);
  assert.deepEqual(readData().works[0].harvest, [{ variety: '', color: 'white', kg: 600, sugar: null }, { variety: '', color: 'red', kg: 400, sugar: null }]);
  await page.goto(page.url().replace(/#.*$/, '') + '#/vinice/v1');
  assert.match(await text(page, 'main'), /Odrůda kg t\/ha °NM bílé hrozny 600 – – modré hrozny 400 – –/);
  await page.click('[data-action=edit-work]');
  assert.equal(await page.inputValue('.row-harvest >> nth=1 >> select'), '#red');
}, { initialData: { version: 1, vineyards: [{ id: 'v1', name: 'Vinice', area: 1, varieties: [{ name: 'Pálava' }] }], workers: [], products: [], works: [] } }));
