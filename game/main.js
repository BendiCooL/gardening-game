'use strict';
// Kebun Embun — game berkebun 2D orisinal. Vanilla Canvas 2D, tanpa library, tanpa network.
// Tanam, siram, panen di 24 bedengan selama 40 hari (4 musim x 10 hari). Setiap tanaman punya
// jadwal panen sendiri, air dan kelembapan tanah terbawa antar hari, dan musim menentukan
// seberapa cepat tanaman tumbuh. Target: skor 300 di akhir musim Gugur.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 720;

// RNG ber-seed supaya satu sesi bisa diulang sama persis (hujan, dll).
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261202);

const CROPS = {
  wortel: { name: 'Wortel', color: '#ff7a2f', leaf: '#3fae5a', days: 3, seedCost: 5, sell: 12, season: 0, desc: 'Cepat panen, suka Semi' },
  labu:   { name: 'Labu',   color: '#f2a007', leaf: '#2f8f4e', days: 5, seedCost: 12, sell: 30, season: 2, desc: 'Sedang, suka Gugur' },
  tomat:  { name: 'Tomat',  color: '#e5484d', leaf: '#3fae5a', days: 7, seedCost: 20, sell: 55, season: 1, desc: 'Lama, suka Panas' },
};
const CROP_KEYS = ['wortel', 'labu', 'tomat'];
const SEASONS = [
  { name: 'Semi',   sky: '#bfe8c9', ground: '#7c9a5a', accent: '#5aa469' },
  { name: 'Panas',  sky: '#ffe9a8', ground: '#a8a05a', accent: '#d98e2b' },
  { name: 'Gugur',  sky: '#f2c48d', ground: '#8a6b45', accent: '#b3541e' },
  { name: 'Dingin', sky: '#cfdff2', ground: '#6b7d8c', accent: '#4a6b8a' },
];
const DAYS_PER_SEASON = 10, TOTAL_DAYS = 40, GOAL = 300;
const COLS = 6, ROWS = 4, PLOT_W = 148, PLOT_H = 104, GAP = 12;
const GRID_X = 36, GRID_Y = 118;
const PANEL_X = 1004, PANEL_W = 240;

const state = {
  screen: 'title', // 'title' | 'play' | 'end'
  day: 1,
  coins: 60,
  water: 100,
  seeds: { wortel: 3, labu: 3, tomat: 3 },
  produce: { wortel: 0, labu: 0, tomat: 0 },
  selected: 'wortel',
  plots: [],
  gardener: { x: 560, y: 640, tx: 560, ty: 640 },
  message: 'Selamat datang di Kebun Embun! Pilih benih, klik bedengan untuk menanam.',
  log: [],
  harvested: 0,
  rainedToday: false,
  won: false,
};
for (let i = 0; i < COLS * ROWS; i++) {
  state.plots.push({ crop: null, progress: 0, moisture: 40 });
}

function seasonOf(day) { return Math.min(3, Math.floor((day - 1) / DAYS_PER_SEASON)); }
function dayInSeason(day) { return ((day - 1) % DAYS_PER_SEASON) + 1; }
function score() {
  let v = state.coins;
  for (const k of CROP_KEYS) v += state.produce[k] * CROPS[k].sell;
  return v;
}
function plotAt(i) {
  const c = i % COLS, r = Math.floor(i / COLS);
  return { x: GRID_X + c * (PLOT_W + GAP), y: GRID_Y + r * (PLOT_H + GAP), w: PLOT_W, h: PLOT_H };
}
function plotIndexAt(px, py) {
  for (let i = 0; i < state.plots.length; i++) {
    const p = plotAt(i);
    if (px >= p.x && px <= p.x + p.w && py >= p.y && py <= p.y + p.h) return i;
  }
  return -1;
}
function stageOf(plot) {
  if (!plot.crop) return -1;
  if (plot.progress >= CROPS[plot.crop].days) return 3;
  return Math.floor((plot.progress / CROPS[plot.crop].days) * 3);
}
function say(msg) {
  state.message = msg;
  state.log.push(msg);
  if (state.log.length > 6) state.log.shift();
}

// ---- suara sintetis WebAudio (dibuat saat interaksi pertama) ----
let audioCtx = null;
function audio() {
  if (audioCtx) return audioCtx;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = AC ? new AC() : null;
  } catch (e) { audioCtx = null; }
  return audioCtx;
}
function blip(freq, dur, type, vol, when) {
  const ac = audio();
  if (!ac) return;
  try {
    const t0 = ac.currentTime + (when || 0);
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.12, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  } catch (e) { /* suara opsional */ }
}
const sfx = {
  plant: () => { blip(220, 0.12, 'triangle', 0.12); blip(330, 0.14, 'triangle', 0.10, 0.07); },
  water: () => { blip(520, 0.10, 'sine', 0.10); blip(420, 0.12, 'sine', 0.10, 0.08); blip(330, 0.16, 'sine', 0.10, 0.16); },
  harvest: () => { blip(523, 0.10, 'triangle', 0.12); blip(659, 0.10, 'triangle', 0.12, 0.08); blip(784, 0.18, 'triangle', 0.12, 0.16); },
  coin: () => { blip(988, 0.08, 'square', 0.06); blip(1319, 0.14, 'square', 0.06, 0.07); },
  season: () => { blip(392, 0.16, 'sine', 0.10); blip(523, 0.16, 'sine', 0.10, 0.12); blip(659, 0.24, 'sine', 0.10, 0.24); },
  rain: () => { blip(300, 0.30, 'sine', 0.07); blip(240, 0.35, 'sine', 0.07, 0.15); },
};

// ---- aksi kebun ----
function plant(i) {
  const p = state.plots[i];
  if (p.crop) return false;
  const key = state.selected;
  if (state.seeds[key] <= 0) { say('Benih ' + CROPS[key].name + ' habis — beli dulu di panel kanan.'); return false; }
  state.seeds[key]--;
  p.crop = key; p.progress = 0; p.moisture = Math.max(p.moisture, 50);
  sfx.plant();
  say('Menanam ' + CROPS[key].name + ' di bedengan ' + (i + 1) + '. Siram supaya tumbuh!');
  return true;
}
function waterPlot(i) {
  const p = state.plots[i];
  if (state.water < 10) { say('Ember air habis — klik sumur (atau tekan R) untuk mengisi.'); return false; }
  state.water -= 10;
  p.moisture = 100;
  sfx.water();
  say('Menyiram bedengan ' + (i + 1) + ' — tanah basah (100%).');
  return true;
}
function harvestPlot(i) {
  const p = state.plots[i];
  if (!p.crop || stageOf(p) < 3) return false;
  const key = p.crop;
  state.produce[key]++;
  state.harvested++;
  p.crop = null; p.progress = 0;
  sfx.harvest();
  say('Panen ' + CROPS[key].name + '! Masuk ke inventaris panen — jual untuk koin.');
  return true;
}
function buySeed(key) {
  const c = CROPS[key];
  if (state.coins < c.seedCost) { say('Koin kurang untuk benih ' + c.name + ' (' + c.seedCost + ' koin).'); return false; }
  state.coins -= c.seedCost;
  state.seeds[key]++;
  sfx.coin();
  say('Beli 1 benih ' + c.name + ' (' + c.seedCost + ' koin).');
  return true;
}
function sellAll() {
  let total = 0, n = 0;
  for (const k of CROP_KEYS) { total += state.produce[k] * CROPS[k].sell; n += state.produce[k]; state.produce[k] = 0; }
  if (n === 0) { say('Belum ada panen untuk dijual.'); return false; }
  state.coins += total;
  sfx.coin();
  say('Menjual ' + n + ' panen seharga ' + total + ' koin. Total koin: ' + state.coins + '.');
  return true;
}
function refill() {
  if (state.water >= 100) { say('Ember sudah penuh.'); return false; }
  state.water = 100;
  say('Ember air terisi penuh dari sumur.');
  return true;
}
function nextDay() {
  if (state.screen !== 'play') return false;
  const season = seasonOf(state.day);
  // hujan: 20% peluang, membasahi semua bedengan
  state.rainedToday = rand() < 0.20;
  if (state.rainedToday) sfx.rain();
  for (const p of state.plots) {
    if (state.rainedToday) p.moisture = 100;
    else p.moisture = Math.max(0, p.moisture - 25);
    if (p.crop) {
      if (p.moisture >= 30) {
        let rate = 1;
        if (season === CROPS[p.crop].season) rate = 2; // musim favorit: tumbuh 2x
        if (season === 3) rate = 0.5; // musim Dingin: tumbuh lambat
        p.progress = Math.min(CROPS[p.crop].days, p.progress + rate);
      }
    }
  }
  state.day++;
  if (state.rainedToday) say('Hari ' + state.day + ': hujan deras semalam — semua bedengan basah!');
  else say('Hari ' + state.day + ' — ' + SEASONS[seasonOf(state.day)].name + ', hari ke-' + dayInSeason(state.day) + '.');
  if (seasonOf(state.day) !== season) {
    sfx.season();
    say('Musim berganti: ' + SEASONS[seasonOf(state.day)].name + '! Tanaman favorit musim ini tumbuh 2x cepat.');
  }
  if (state.day > TOTAL_DAYS) {
    state.screen = 'end';
    state.won = score() >= GOAL;
    sfx.season();
  }
  return true;
}
function interactPlot(i) {
  const p = state.plots[i];
  if (!p.crop) return plant(i);
  if (stageOf(p) >= 3) return harvestPlot(i);
  return waterPlot(i);
}

// ---- gambar ----
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function drawPlot(i) {
  const p = plotAt(i), plot = state.plots[i];
  const moist = plot.moisture >= 30;
  ctx.fillStyle = moist ? '#5d4126' : '#8a6b45';
  rr(p.x, p.y, p.w, p.h, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2; ctx.stroke();
  // garis bedengan
  ctx.strokeStyle = 'rgba(0,0,0,0.15)';
  ctx.beginPath(); ctx.moveTo(p.x + 8, p.y + p.h / 2); ctx.lineTo(p.x + p.w - 8, p.y + p.h / 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(p.x + p.w / 2, p.y + 8); ctx.lineTo(p.x + p.w / 2, p.y + p.h - 8); ctx.stroke();
  // tanaman
  if (plot.crop) {
    const c = CROPS[plot.crop];
    const st = stageOf(plot);
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2 + 6;
    if (st === 0) {
      ctx.fillStyle = '#fff8dc';
      for (const dx of [-24, 0, 24]) { ctx.beginPath(); ctx.arc(cx + dx, cy, 4, 0, Math.PI * 2); ctx.fill(); }
    } else if (st === 1) {
      ctx.strokeStyle = c.leaf; ctx.lineWidth = 4;
      for (const dx of [-18, 0, 18]) {
        ctx.beginPath(); ctx.moveTo(cx + dx, cy + 10); ctx.quadraticCurveTo(cx + dx - 6, cy - 8, cx + dx, cy - 18); ctx.stroke();
      }
    } else if (st === 2) {
      ctx.fillStyle = c.leaf;
      for (const dx of [-26, 0, 26]) {
        ctx.beginPath(); ctx.ellipse(cx + dx, cy - 6, 12, 20, dx * 0.02, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(cx, cy + 8, 9, 0, Math.PI * 2); ctx.fill();
    } else {
      // siap panen: tanaman penuh + buah besar + kilau
      ctx.fillStyle = c.leaf;
      for (const dx of [-30, -10, 10, 30]) {
        ctx.beginPath(); ctx.ellipse(cx + dx, cy - 10, 13, 24, dx * 0.015, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(cx - 12, cy + 6, 13, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 14, cy + 10, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath(); ctx.arc(cx - 16, cy + 2, 4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 3;
      rr(p.x + 3, p.y + 3, p.w - 6, p.h - 6, 8); ctx.stroke();
      ctx.fillStyle = '#ffe066'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('SIAP PANEN', cx, p.y + 18);
    }
    // label tanaman
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.font = '11px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(c.name + (st === 3 ? '' : ' ' + Math.floor(plot.progress) + '/' + c.days + ' hari'), cx, p.y + p.h - 8);
  }
  // bar kelembapan
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  rr(p.x + 10, p.y + p.h - 26, p.w - 20, 6, 3); ctx.fill();
  ctx.fillStyle = '#4aa3df';
  rr(p.x + 10, p.y + p.h - 26, (p.w - 20) * (plot.moisture / 100), 6, 3); ctx.fill();
}
function drawGardener() {
  const g = state.gardener;
  // bayangan
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(g.x, g.y + 26, 22, 7, 0, 0, Math.PI * 2); ctx.fill();
  // badan
  ctx.fillStyle = '#3f7d4e';
  rr(g.x - 14, g.y - 6, 28, 30, 8); ctx.fill();
  // kepala + topi jerami
  ctx.fillStyle = '#f2c79b';
  ctx.beginPath(); ctx.arc(g.x, g.y - 16, 13, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e8c85a';
  ctx.beginPath(); ctx.ellipse(g.x, g.y - 24, 20, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e8c85a';
  ctx.beginPath(); ctx.arc(g.x, g.y - 26, 9, Math.PI, 0); ctx.fill();
  // watering can di tangan (selalu terlihat)
  ctx.fillStyle = '#4aa3df';
  rr(g.x + 14, g.y - 2, 22, 16, 4); ctx.fill();
  ctx.strokeStyle = '#2b6ea3'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(g.x + 14, g.y + 2); ctx.lineTo(g.x - 2, g.y - 8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(g.x + 36, g.y + 2); ctx.quadraticCurveTo(g.x + 46, g.y - 6, g.x + 40, g.y - 14); ctx.stroke();
  ctx.fillStyle = '#7cc4f0';
  ctx.beginPath(); ctx.arc(g.x + 40, g.y - 14, 4, 0, Math.PI * 2); ctx.fill();
}
function drawTopBar() {
  const season = SEASONS[seasonOf(Math.min(state.day, TOTAL_DAYS))];
  ctx.fillStyle = 'rgba(20,32,20,0.85)';
  ctx.fillRect(0, 0, W, 96);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.font = 'bold 26px sans-serif';
  ctx.fillText('🌱 KEBUN EMBUN', 24, 38);
  ctx.font = '15px sans-serif'; ctx.fillStyle = '#cfe8c9';
  ctx.fillText('Tanam • Siram • Panen — 40 hari, 4 musim', 24, 64);
  // hari + musim
  ctx.fillStyle = season.accent; rr(430, 16, 210, 64, 10); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('Hari ' + Math.min(state.day, TOTAL_DAYS) + ' / ' + TOTAL_DAYS, 535, 42);
  ctx.font = '15px sans-serif';
  ctx.fillText(season.name + ' • hari ke-' + dayInSeason(Math.min(state.day, TOTAL_DAYS)), 535, 66);
  // koin + skor + air
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffd94a'; ctx.font = 'bold 22px sans-serif';
  ctx.fillText('🪙 ' + state.coins + ' koin', 680, 40);
  ctx.fillStyle = '#fff'; ctx.font = '16px sans-serif';
  ctx.fillText('Skor ' + score() + ' / ' + GOAL + ' target', 680, 66);
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; rr(880, 24, 100, 16, 8); ctx.fill();
  ctx.fillStyle = '#4aa3df'; rr(880, 24, 100 * (state.water / 100), 16, 8); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif';
  ctx.fillText('💧 Air ' + state.water + '%', 880, 58);
  // sumur
  ctx.fillStyle = '#8a6b45'; rr(880, 66, 100, 24, 6); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('⛲ Sumur (R)', 930, 83);
}
function drawPanel() {
  ctx.fillStyle = 'rgba(20,32,20,0.85)';
  rr(PANEL_X, 108, PANEL_W, 560, 12); ctx.fill();
  let y = 132;
  ctx.fillStyle = '#fff'; ctx.font = 'bold 17px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('🌾 Benih (klik pilih)', PANEL_X + 16, y); y += 30;
  for (const k of CROP_KEYS) {
    const c = CROPS[k];
    const sel = state.selected === k;
    ctx.fillStyle = sel ? 'rgba(255,217,74,0.25)' : 'rgba(255,255,255,0.08)';
    rr(PANEL_X + 12, y - 18, PANEL_W - 24, 52, 8); ctx.fill();
    if (sel) { ctx.strokeStyle = '#ffd94a'; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(PANEL_X + 32, y + 8, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 15px sans-serif';
    ctx.fillText(c.name + ' ×' + state.seeds[k], PANEL_X + 52, y + 4);
    ctx.fillStyle = '#cfe8c9'; ctx.font = '12px sans-serif';
    ctx.fillText(c.desc + ' • ' + c.seedCost + ' koin', PANEL_X + 52, y + 22);
    ctx.fillStyle = '#ffd94a'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'right';
    ctx.fillText('[Beli +]', PANEL_X + PANEL_W - 18, y + 8); ctx.textAlign = 'left';
    y += 62;
  }
  y += 6;
  ctx.fillStyle = '#fff'; ctx.font = 'bold 17px sans-serif';
  ctx.fillText('🧺 Panen (klik Jual)', PANEL_X + 16, y); y += 28;
  for (const k of CROP_KEYS) {
    const c = CROPS[k];
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    rr(PANEL_X + 12, y - 16, PANEL_W - 24, 30, 6); ctx.fill();
    ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(PANEL_X + 30, y - 1, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif';
    ctx.fillText(c.name + ' ×' + state.produce[k] + '  (' + c.sell + ' koin)', PANEL_X + 48, y + 4);
    y += 38;
  }
  // tombol jual
  ctx.fillStyle = '#d98e2b'; rr(PANEL_X + 12, y - 8, PANEL_W - 24, 34, 8); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('💰 Jual Semua Panen', PANEL_X + PANEL_W / 2, y + 14); ctx.textAlign = 'left';
  y += 48;
  // kalender musim
  ctx.fillStyle = '#fff'; ctx.font = 'bold 17px sans-serif';
  ctx.fillText('📅 Kalender Musim', PANEL_X + 16, y); y += 26;
  const cur = seasonOf(Math.min(state.day, TOTAL_DAYS));
  for (let s = 0; s < 4; s++) {
    const bx = PANEL_X + 12 + s * 56;
    ctx.fillStyle = s === cur ? SEASONS[s].accent : 'rgba(255,255,255,0.12)';
    rr(bx, y - 16, 48, 52, 8); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(SEASONS[s].name, bx + 24, y - 2);
    for (let d = 0; d < DAYS_PER_SEASON; d++) {
      const dx = bx + 7 + (d % 5) * 8, dy = y + 8 + Math.floor(d / 5) * 8;
      const done = s < cur || (s === cur && d < dayInSeason(Math.min(state.day, TOTAL_DAYS)));
      ctx.fillStyle = done ? '#ffd94a' : 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.arc(dx, dy, 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.textAlign = 'left';
  }
  y += 52;
  ctx.fillStyle = '#cfe8c9'; ctx.font = '12px sans-serif';
  ctx.fillText('Tanaman favorit musim tumbuh 2x.', PANEL_X + 16, y);
  ctx.fillText('Musim Dingin: semua tumbuh lambat.', PANEL_X + 16, y + 16);
}
function drawBottom() {
  ctx.fillStyle = 'rgba(20,32,20,0.85)';
  ctx.fillRect(0, 668, W, 52);
  ctx.fillStyle = '#fff'; ctx.font = '15px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('💬 ' + state.message, 24, 700);
  // tombol hari berikutnya
  ctx.fillStyle = '#3f7d4e'; rr(1004, 676, 240, 36, 8); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('😴 Tidur ▶ Hari Berikutnya (N)', 1124, 699);
  ctx.textAlign = 'left';
}
function drawTitle() {
  const season = SEASONS[0];
  ctx.fillStyle = season.sky; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#2e4a2e'; ctx.font = 'bold 64px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('🌱 KEBUN EMBUN', W / 2, 180);
  ctx.font = '22px sans-serif'; ctx.fillStyle = '#3d5a3d';
  ctx.fillText('Game berkebun 2D — tanam, siram, panen selama 40 hari dan 4 musim', W / 2, 224);
  ctx.font = '18px sans-serif';
  ctx.fillText('Wortel cepat panen • Labu sedang • Tomat lambat tapi mahal', W / 2, 258);
  ctx.fillText('Tanaman tumbuh hanya di tanah yang lembap — hujan membantu, musim Dingin memperlambat.', W / 2, 288);
  ctx.fillText('Capai skor 300 sebelum musim Gugur berakhir!', W / 2, 318);
  ctx.fillStyle = '#3f7d4e'; rr(W / 2 - 130, 380, 260, 64, 12); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 26px sans-serif';
  ctx.fillText('▶ MULAI BERKEBUN', W / 2, 420);
  ctx.font = '15px sans-serif'; ctx.fillStyle = '#3d5a3d';
  ctx.fillText('Klik bedengan: tanam • siram • panen  •  1/2/3 pilih benih  •  N hari berikutnya  •  R isi air', W / 2, 490);
  ctx.fillText('Mouse + keyboard — tanpa network, tanpa library', W / 2, 516);
  ctx.textAlign = 'left';
}
function drawEnd() {
  ctx.fillStyle = 'rgba(20,32,20,0.92)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = state.won ? '#ffd94a' : '#fff';
  ctx.font = 'bold 52px sans-serif';
  ctx.fillText(state.won ? '🎉 PANEN RAYA!' : '🍂 MUSIM BERAKHIR', W / 2, 200);
  ctx.fillStyle = '#fff'; ctx.font = '24px sans-serif';
  ctx.fillText(state.won ? 'Kamu mencapai target skor 300 — kebunmu juara!' : 'Skor belum sampai 300 — coba lagi musim depan!', W / 2, 250);
  ctx.font = '22px sans-serif';
  ctx.fillText('Skor akhir: ' + score() + '  •  Koin: ' + state.coins + '  •  Total panen: ' + state.harvested, W / 2, 310);
  ctx.fillStyle = '#3f7d4e'; rr(W / 2 - 120, 380, 240, 60, 12); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 24px sans-serif';
  ctx.fillText('↻ MAIN LAGI', W / 2, 418);
  ctx.textAlign = 'left';
}
function render() {
  if (state.screen === 'title') { drawTitle(); return; }
  if (state.screen === 'end') { drawEnd(); return; }
  const season = SEASONS[seasonOf(Math.min(state.day, TOTAL_DAYS))];
  ctx.fillStyle = season.ground; ctx.fillRect(0, 0, W, H);
  // langit tipis di atas kebun
  ctx.fillStyle = season.sky; ctx.fillRect(0, 96, W, 22);
  for (let i = 0; i < state.plots.length; i++) drawPlot(i);
  drawGardener();
  drawTopBar();
  drawPanel();
  drawBottom();
}

// ---- input ----
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
}
function inRect(px, py, x, y, w, h) { return px >= x && px <= x + w && py >= y && py <= y + h; }
function resetGame() {
  state.screen = 'play'; state.day = 1; state.coins = 60; state.water = 100;
  state.seeds = { wortel: 3, labu: 3, tomat: 3 };
  state.produce = { wortel: 0, labu: 0, tomat: 0 };
  state.selected = 'wortel'; state.harvested = 0; state.rainedToday = false; state.won = false;
  state.plots = [];
  for (let i = 0; i < COLS * ROWS; i++) state.plots.push({ crop: null, progress: 0, moisture: 40 });
  state.gardener = { x: 560, y: 640, tx: 560, ty: 640 };
  say('Hari 1 — Semi. Tanam benih pertamamu!');
}
canvas.addEventListener('click', (e) => {
  audio();
  const p = canvasPos(e);
  if (state.screen === 'title') {
    if (inRect(p.x, p.y, W / 2 - 130, 380, 260, 64)) { resetGame(); sfx.season(); }
    render(); return;
  }
  if (state.screen === 'end') {
    if (inRect(p.x, p.y, W / 2 - 120, 380, 240, 60)) resetGame();
    render(); return;
  }
  // tombol hari berikutnya
  if (inRect(p.x, p.y, 1004, 676, 240, 36)) { nextDay(); render(); return; }
  // sumur
  if (inRect(p.x, p.y, 880, 66, 100, 24)) { refill(); render(); return; }
  // panel benih: pilih / beli
  let y = 132 + 30;
  for (const k of CROP_KEYS) {
    if (inRect(p.x, p.y, PANEL_X + 12, y - 18, PANEL_W - 24, 52)) {
      if (p.x > PANEL_X + PANEL_W - 80) buySeed(k);
      else { state.selected = k; say('Benih dipilih: ' + CROPS[k].name + ' — klik bedengan kosong untuk menanam.'); }
      render(); return;
    }
    y += 62;
  }
  // tombol jual
  const sellY = 132 + 30 + 62 * 3 + 6 + 28 + 38 * 3;
  if (inRect(p.x, p.y, PANEL_X + 12, sellY - 8, PANEL_W - 24, 34)) { sellAll(); render(); return; }
  // bedengan
  const i = plotIndexAt(p.x, p.y);
  if (i >= 0) {
    const plot = plotAt(i);
    state.gardener.tx = plot.x + plot.w / 2; state.gardener.ty = plot.y + plot.h + 34;
    interactPlot(i);
    render(); return;
  }
  render();
});
canvas.addEventListener('mousemove', (e) => {
  const p = canvasPos(e);
  state.gardener.tx = p.x; state.gardener.ty = Math.min(p.y, 650);
});
window.addEventListener('keydown', (e) => {
  if (state.screen !== 'play') {
    if ((e.key === 'Enter' || e.key === ' ') && state.screen === 'title') resetGame();
    else if ((e.key === 'Enter' || e.key === ' ') && state.screen === 'end') resetGame();
    render(); return;
  }
  const g = state.gardener, step = 36;
  if (e.key === '1') state.selected = 'wortel';
  else if (e.key === '2') state.selected = 'labu';
  else if (e.key === '3') state.selected = 'tomat';
  else if (e.key === 'n' || e.key === 'N') nextDay();
  else if (e.key === 'r' || e.key === 'R') refill();
  else if (e.key === 'b' || e.key === 'B') buySeed(state.selected);
  else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { g.tx = Math.max(60, g.tx - step); }
  else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { g.tx = Math.min(980, g.tx + step); }
  else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') { g.ty = Math.max(140, g.ty - step); }
  else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') { g.ty = Math.min(650, g.ty + step); }
  render();
});

// ---- loop (gerakan halus tukang kebun) ----
function tick() {
  const g = state.gardener;
  g.x += (g.tx - g.x) * 0.18;
  g.y += (g.ty - g.y) * 0.18;
  if (state.screen === 'play') render();
  requestAnimationFrame(tick);
}
render();
tick();

// Hook debug untuk verifikasi otomatis (bukan bagian gameplay): atur state langsung.
window.__garden = {
  state,
  plant, waterPlot, harvestPlot, buySeed, sellAll, refill, nextDay, resetGame, score,
  setDay(d) { state.day = d; render(); },
  plantAll(stages) {
    // stages: array 24 entri {crop, progress, moisture} untuk menyiapkan screenshot
    stages.forEach((s, i) => {
      if (!s) return;
      state.plots[i] = { crop: s.crop, progress: s.progress, moisture: s.moisture == null ? 80 : s.moisture };
    });
    render();
  },
};
