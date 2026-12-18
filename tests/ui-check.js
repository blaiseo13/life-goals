// Headless browser check of DEMO MODE at 1280 px and 390 px.
// node tests/ui-check.js <screenshot-dir>
// Needs puppeteer (see below); serves this folder on port 4317.
const path = require('path'), http = require('http'), fs = require('fs');
// Puppeteer: set PUPPETEER_MODULE to an installed copy's folder, or npm i -D puppeteer here.
const puppeteer = require(process.env.PUPPETEER_MODULE || 'puppeteer');
const ROOT = path.join(__dirname, '..'), OUT = process.argv[2] || path.join(ROOT, 'tests', 'shots');
fs.mkdirSync(OUT, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].split('#')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(4317);

const checks = []; const ok = (name, v) => checks.push([name, !!v]);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ headless: 'new' });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.g|covers\.openlibrary|favicon/.test(m.text())) errors.push(m.text()); });
  page.on('dialog', d => d.accept());
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto('http://127.0.0.1:4317/?demo=1', { waitUntil: 'networkidle2' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(600);
  ok('app visible', await page.$eval('#app', e => !e.hidden));
  ok('demo chip', await page.$eval('#modeChip', e => !e.hidden && /Demo/.test(e.textContent)));
  ok('2 now-reading cards', (await page.$$('#view-today .book')).length === 2);
  const lit0 = (await page.$$('#sky .star.lit')).length;
  const finYr = await page.evaluate(() => { const y = String(new Date().getFullYear()); const db = JSON.parse(localStorage.getItem('lgc-demo-v1')); return Object.keys(db).filter(k => k.includes('/books/') && db[k].status === 'finished' && (db[k].finishedAt || '').startsWith(y)).length; });
  ok('lit stars = books finished this year (' + finYr + ')', lit0 === Math.min(finYr, 24));
  await page.screenshot({ path: path.join(OUT, 'd1-today.png') });
  // Pace: never on the banner or goal card face; only inside the collapsed "Progress details".
  const paceRx = /behind|ahead of pace|pace says/i;
  ok('no pace/behind text in banner', !paceRx.test(await page.$eval('#heroText', e => e.textContent)));
  ok('progress details collapsed by default', await page.$eval('.pace-details', e => !e.open));
  ok('visible text has no "behind"', !/behind/i.test(await page.evaluate(() => document.body.innerText)));
  await page.click('.pace-details summary'); await sleep(200);
  ok('details open shows neutral pace', await page.$eval('.pace-details', e => e.open && /(On pace for|Too early|Goal reached)/.test(e.textContent) && !/behind/i.test(e.textContent)));
  await page.screenshot({ path: path.join(OUT, 'd1b-progress-details.png') });
  await page.click('.pace-details summary'); await sleep(100);

  // Log reading
  await page.click('[data-act="log"]'); await sleep(200);
  await page.type('#lp', '30'); await page.type('#lm', '40');
  const logsBefore = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('lgc-demo-v1'))).filter(k => k.includes('/logs/')).length);
  await page.click('[data-act="save-log"]'); await sleep(300);
  const logsAfter = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('lgc-demo-v1'))).filter(k => k.includes('/logs/')).length);
  ok('log saved', logsAfter === logsBefore + 1);

  // Add a book by search (live Open Library), else typed
  await page.click('[data-act="add-book"]'); await sleep(200);
  await page.type('#q', 'the hobbit tolkien');
  let searched = false;
  try { await page.waitForSelector('.result', { timeout: 9000 }); searched = true; await page.screenshot({ path: path.join(OUT, 'd2-search.png') }); await page.click('.result'); }
  catch (e) { await page.type('#bt', 'Typed Book'); await page.type('#bp', '200'); }
  ok('Open Library search returned results', searched);
  await page.click('[data-act="save-book"]'); await sleep(400);
  ok('3 now-reading cards after add', (await page.$$('#view-today .book')).length === 3);

  // Finish a book -> star lights
  await page.click('[data-act="finish"]'); await sleep(900);
  const lit1 = (await page.$$('#sky .star.lit')).length;
  ok('finishing lights one more star', lit1 === lit0 + 1);

  // Calendar
  await page.click('.tabs [data-tab="calendar"]'); await sleep(300);
  ok('calendar has day cells', (await page.$$('.day')).length >= 28);
  ok('today has pages', await page.$eval('.day.today', e => +e.querySelector('.pg').textContent > 0));
  await page.screenshot({ path: path.join(OUT, 'd3-calendar.png'), fullPage: true });
  await page.click('[data-act="mon"][data-d="-1"]'); await sleep(200);
  ok('prev month works', (await page.$$('.day')).length >= 28);

  // Shelf
  await page.click('.tabs [data-tab="shelf"]'); await sleep(300);
  ok('shelf shows 20 finished', (await page.$$('.shelf .item')).length === 20);
  await page.screenshot({ path: path.join(OUT, 'd4-shelf.png') });

  // Friends + invite flow (as Friend B)
  await page.click('.tabs [data-tab="friends"]'); await sleep(300);
  ok('Friend A listed', (await page.$$eval('#view-friends .card .who', els => els.map(e => e.textContent))).some(t => /Friend A/.test(t)));
  await page.click('[data-act="make-invite"]'); await sleep(300);
  const link = await page.$eval('#invLink', e => e.value);
  ok('invite link has 24-char code', /#invite-[a-z0-9]{24}$/.test(link));
  await page.click('[data-act="demo-accept"]'); await sleep(500);
  ok('Friend B now listed', (await page.$$eval('#view-friends .card .who', els => els.map(e => e.textContent))).some(t => /Friend B/.test(t)));
  await page.screenshot({ path: path.join(OUT, 'd5-friends.png'), fullPage: true });
  // Privacy: a friend cannot read my private log through the store
  const denied = await page.evaluate(() => LGCStore.actAs('friend-a', () => LGCStore.list('users/demo-reader/logs')).then(() => 'allowed', e => e.code));
  ok('friend blocked from my log', denied === 'permission-denied');
  const sharedOk = await page.evaluate(() => LGCStore.actAs('friend-a', () => LGCStore.get('shared/demo-reader')).then(d => !!d && Object.keys(d).sort().join(',')));
  ok('friend reads only shared doc keys', sharedOk === 'goal,name,photo,reading,updatedAt');

  // Phone
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.click('.tabs [data-tab="today"]'); await sleep(400);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  ok('no sideways scroll at 390', !overflow);
  ok('bottom tab bar fixed', await page.$eval('.tabs', e => getComputedStyle(e).position === 'fixed'));
  await page.screenshot({ path: path.join(OUT, 'm1-today.png') });
  await page.click('.tabs [data-tab="calendar"]'); await sleep(300);
  await page.screenshot({ path: path.join(OUT, 'm2-calendar.png') });
  await page.click('.tabs [data-tab="friends"]'); await sleep(300);
  await page.screenshot({ path: path.join(OUT, 'm3-friends.png') });
  await page.click('.tabs [data-tab="today"]'); await sleep(200);
  await page.click('[data-act="log"]'); await sleep(300);
  await page.screenshot({ path: path.join(OUT, 'm4-log-modal.png') });

  ok('no page errors', errors.length === 0);
  if (errors.length) console.log('errors:', errors.slice(0, 5));
  checks.forEach(([n, v]) => console.log((v ? 'PASS ' : 'FAIL ') + n));
  console.log(checks.filter(c => c[1]).length + '/' + checks.length + ' passed');
  await browser.close(); server.close();
  process.exit(checks.every(c => c[1]) ? 0 : 1);
})().catch(e => { console.error(e); server.close(); process.exit(1); });
