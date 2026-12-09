// 앱 진입점: 화면 크기 맞춤, 저장, 전투 루프(고정 시간 간격), 배속, 단축키
// 2.4: 전투는 끝나지 않는다. 로비·연구·장비 화면을 보는 동안에도 뒤에서 계속 싸우고,
//      쓰러뜨린 적의 골드·보석과 광산 수입은 실시간으로 지갑에 들어온다.
(function (T) {
  'use strict';
  const D = T.DATA, M = T.META, UI = T.UI, B = D.BAL;
  const params = new URLSearchParams(location.search);
  const DEV = params.has('dev');
  if (DEV) M.setKey('tlo_save_dev');

  const stage = document.getElementById('stage'), canvas = document.getElementById('field');
  let scale = 1;
  // 화면(휴대폰 주소창이 접히고 펴지는 것까지)에 맞춰 1080×1920 무대를 늘리고 줄인다
  function fit() {
    const vv = window.visualViewport, w = vv ? vv.width : innerWidth, h = vv ? vv.height : innerHeight;
    scale = Math.min(w / 1080, h / 1920);
    stage.style.transform = `translate(-50%,-50%) scale(${scale})`;
    stage.style.transformOrigin = '50% 50%';
  }
  addEventListener('resize', fit); addEventListener('orientationchange', () => setTimeout(fit, 200));
  if (window.visualViewport) visualViewport.addEventListener('resize', fit);
  fit();
  // 터치: 두 번 눌러 확대, 길게 눌러 메뉴, iOS 핀치 확대를 막는다 (입력칸은 제외)
  const typing = (e) => e.target.closest && e.target.closest('textarea,input');
  document.addEventListener('contextmenu', (e) => { if (!typing(e)) e.preventDefault(); });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => { if (!typing(e)) e.preventDefault(); });

  const app = {
    p: M.load(), battle: null, towerB: null, renderer: null, speed: 1, paused: false, menuOpen: false, acc: 0, view: 'menu',
    stats() { return M.computeStats(this.p); },
    scale: () => scale,
    save() { M.save(this.p); this.dirty = false; },
    // 능력치가 바뀌는 일(연구·장비·편성…)을 하면 싸우는 중인 전투에도 바로 반영
    refreshBattle() { if (this.battle) { M.setFormation(this.p, this.p.formation); this.battle.setStats(this.stats(), this.p.formation); } },
    go(name, arg) { this.towerB = null; this.hideBattle(); UI.go(name, arg); },
    applySettings() { if (this.renderer) this.renderer.setOptions({ reduceMotion: this.p.settings.reduceMotion, dmgNumbers: this.p.settings.dmgNumbers }); if (this.battle) this.battle.fast = !!this.p.settings.fast; },
    newBattle() {
      const st = this.stats(); M.setFormation(this.p, this.p.formation);
      const opts = { fast: this.p.settings.fast, wave: this.p.wave, auto: !!this.p.autoBoss };
      if (DEV && params.has('seed')) opts.seed = +params.get('seed');
      if (DEV && params.has('wave')) opts.wave = +params.get('wave');
      this.battle = new T.Battle(st, this.p.formation, opts);
      this.speed = Math.min(this.p.speed || 1, st.speedMax); this.resetClock(); syncKills = { ...this.battle.kills };
      if (DEV && params.has('fill')) fill(this.battle, +params.get('fill'));
      if (this.renderer) { this.renderer.fx.list.length = 0; this.renderer.fx.nums.length = 0; }
      this.battle.takeEvents();
    },
    loadProfile(p) { this.p = p; this.newBattle(); this.applySettings(); this.go('lobby'); },
    resetSave() { M.reset(); this.p = M.newProfile(); if (DEV) devBoost(this.p); this.save(); this.newBattle(); this.go('lobby'); UI.toast('저장 데이터를 초기화했습니다.'); },

    // 전장 화면 보이기 / 숨기기 (전투는 어느 쪽이든 계속된다)
    showBattle() {
      UI.clear(); UI.closeModal(); this.view = 'battle';
      canvas.style.display = 'block';
      if (this.renderer) { this.renderer.fx.list.length = 0; this.renderer.fx.nums.length = 0; }
      const b = cur(); b.takeEvents();
      UI.hud.build(b.st, b.tower);
    },
    // 지도: 이미 연 웨이브로 이동해 거기서 사냥
    goWave(w) {
      const b = this.battle; w = Math.max(1, Math.min(M.maxWaveOpen(this.p), w | 0));
      b.goWave(w); this.p.wave = w; this.save(); this.showBattle();
      UI.toast(`W${w}(으)로 이동했습니다.`);
    },
    // 용사의 탑: 본 전투는 잠시 멈추고 탑 전투를 연다
    startTower(f) {
      if (f !== this.p.tower + 1) return;
      M.setFormation(this.p, this.p.formation);
      this.towerB = new T.Battle(this.stats(), this.p.formation, { tower: f });
      this.paused = false; this.acc = 0; this.showBattle();
    },
    endTower(win) {
      const tb = this.towerB; if (!tb) return; this.towerB = null; this.acc = 0;
      const f = tb.tower, r = win ? M.towerClear(this.p, f) : null;
      if (r) this.save();
      this.hideBattle(); UI.go('tower'); UI.towerResult(f, win, r);
    },
    hideBattle() { this.view = 'menu'; this.menuOpen = false; UI.hud.hide(); canvas.style.display = 'none'; },
    setSpeed(s) {
      const max = this.stats().speedMax; if (s > max) { UI.toast(s === 3 ? '×3 배속: 최고 웨이브 100 또는 연구 「고속 연산」' : s === 5 ? '×5 배속: 최고 웨이브 1000 또는 연구 「병렬 사고」' : '×10 배속: 최고 웨이브 3000 또는 연구 「초고속 연산」', true); return; }
      this.speed = s; this.paused = false; this.p.speed = s; this.save(); UI.hud.setSpeed(s, false, max);
    },
    togglePause() { this.paused = !this.paused; UI.hud.setSpeed(this.speed, this.paused, this.stats().speedMax); },
    openMenu() {
      if (this.view !== 'battle' || this.menuOpen) return;
      this.menuOpen = true;
      UI.pauseMenu(() => { this.menuOpen = false; });
    },
    challenge() {
      const b = this.battle; if (this.towerB) return;
      if (b.mode === 'boss') { UI.toast('이미 보스와 싸우는 중입니다.'); return; }
      if (b.wk < b.need()) { UI.toast(`이 웨이브에서 적을 ${b.need()}명 쓰러뜨리면 도전할 수 있습니다. (${b.wk}/${b.need()})`, true); return; }
      if (b.challenge()) { this.paused = false; UI.hud.setSpeed(this.speed, false, this.stats().speedMax); this.handleEvents(b.takeEvents()); UI.hud.setBoss(b); }
    },
    setAuto(on) { if (this.towerB) return; const b = this.battle; b.auto = on; b.autoT = Math.min(b.autoT, 1); this.p.autoBoss = on; this.save(); UI.hud.setBoss(b); },
    hudAction(a, arg) {
      if (a === 'pause') this.togglePause();
      else if (a === 'speed') this.setSpeed(+arg);
      else if (a === 'menu') { if (this.towerB) this.endTower(false); else this.go('lobby'); }
      else if (a === 'map') this.go('map');
      else if (a === 'giveup') this.endTower(false);
      else if (a === 'boss') this.challenge();
      else if (a === 'auto') this.setAuto(!this.battle.auto);
    },
    // 전투에서 나온 일 처리
    handleEvents(evs, fromTower) {
      if (!evs.length) return;
      if (this.view === 'battle' && !!fromTower === !!this.towerB) this.renderer.handle(evs);
      for (const e of evs) {
        if (e.type === 'nox') { if (this.view === 'battle' && !!fromTower === !!this.towerB) UI.hud.nox(e.key, e.name); }
        else if (e.type === 'towerwin' || e.type === 'towerlose') setTimeout(() => this.endTower(e.type === 'towerwin'), e.type === 'towerwin' ? 900 : 300);
        else if (e.type === 'clear' || e.type === 'bossfail' || e.type === 'defeat' || e.type === 'ready') {
          if (this.view === 'battle' && !this.towerB) UI.hud.setBoss(this.battle);
          else if (e.type !== 'ready') UI.toast(e.type === 'clear' ? `W${e.wave} 보스 격파! 다음 웨이브로 전진합니다.` : e.type === 'bossfail' ? `W${e.wave} 보스 도전 실패 — 이 웨이브에서 계속 사냥합니다.` : `마왕이 쓰러졌습니다 — W${e.to}(으)로 물러나 사냥합니다.`, e.type !== 'clear');
        }
      }
    },
  };

  // ───────── 전투 → 저장 데이터 (실시간 수급) ─────────
  let syncKills = { normal: 0, elite: 0, boss: 0 }, lastSave = 0, lastMine = 0, lastUi = 0;
  const income = [];                                    // 최근 1분 수입 (화면 표시용)
  function sync(now) {
    const b = app.battle, p = app.p; if (!b) return;
    const g = b.earned.gold, gm = Math.floor(b.earned.gems);
    if (g || gm) { b.earned.gold = 0; b.earned.gems -= gm; M.earn(p, g, gm); income.push([now, g, gm]); app.dirty = true; }
    for (const k of ['normal', 'elite', 'boss']) { const d = b.kills[k] - syncKills[k]; if (d > 0) { p.record[k] += d; app.dirty = true; } }
    syncKills = { ...b.kills };
    if (b.cleared.length) { for (const w of b.cleared) M.reachWave(p, w + 1); b.cleared.length = 0; app.save(); }
    if (b.wave !== p.wave) { p.wave = b.wave; app.dirty = true; }
    if (b.auto !== !!p.autoBoss) { p.autoBoss = b.auto; app.dirty = true; }
    if (now - lastMine > 1000) { lastMine = now; const r = M.mineTick(p); if (r.gold || r.gems) { income.push([now, r.gold, r.gems]); app.dirty = true; } }
    while (income.length && now - income[0][0] > 60000) income.shift();
    if (now - lastUi > 500) { lastUi = now; UI.tick(p); }
    if (app.dirty && now - lastSave > 5000) { lastSave = now; app.save(); }
  }
  function incomeRate() { let g = 0, gm = 0; for (const [, a, c] of income) { g += a; gm += c; } return { gold: g, gems: gm }; }   // 최근 1분
  app.incomeRate = incomeRate;

  // 지금 진행하는 전투: 탑 전투 중이면 탑 (본 전투는 그동안 멈춤)
  const cur = () => app.towerB || app.battle;

  function devBoost(p) { p.gold += 1e9; p.gems += 1e6; p.bestWave = Math.max(p.bestWave, 2500); }
  // ?dev=1&devall=1 : 모든 연구·장비·사역마·탈것을 갖춘 상태로 미리 보기
  function devAll(p) {
    p.gold = 1e13; p.gems = 1e8; p.bestWave = 9999; p.wave = 3000;
    for (let k = 0; k < 40; k++) for (const n of D.RESEARCH) M.unlock(p, n.id);
    for (let k = 0; k < 60; k++) { M.pull(p, 'equip', 10); M.pull(p, 'fam', 10); }
    M.autoEquip(p); p.famEquip = [];
    for (const id of ['hellfox', 'stormcrow']) { const k = Object.keys(p.familiars).filter((q) => p.familiars[q].id === id).sort((a, b) => p.familiars[b].g - p.familiars[a].g)[0]; if (k) M.toggleFamiliar(p, k); }
    p.mounts = { warhorse: 20, airship: 30 }; p.mountEquip = 'airship'; p.mine = { gold: 40, gem: 25, at: Date.now(), gemFrac: 0 };
    M.setFormation(p, ['minion_bone_knight', 'minion_cursed_archer', 'minion_abyss_witch', 'minion_fallen_knight', 'minion_magitech_golem']);
  }
  // 시험용: ?fill=K 마리를 미리 배치
  function fill(b, n) {
    const w = b.wave;
    for (let i = 0; i < n; i++) { const races = Object.keys(D.RACES).filter((r) => D.RACES[r].first <= w); const r = races[i % races.length]; b.spawn({ def: b.defFor(r, i % 9 ? 'normal' : 'elite'), tier: i % 9 ? 'normal' : 'elite' }); const e = b.enemies[b.enemies.length - 1]; e.y = 120 + Math.random() * (e.stopY - 120); }
  }

  // ───────── 루프 ─────────
  // 시간은 시계 하나로만 잰다. 화면이 보이면 requestAnimationFrame이,
  // 창을 내리거나 다른 탭을 보면 워커 신호(초당 4번)가 전투를 계속 진행한다.
  const TITLE = document.title;
  const CATCHUP_CAP = 3600;                    // 한 번에 따라잡는 게임 시간 상한 (초)
  const bgRun = () => app.p.settings.bgRun !== false;
  let clock = performance.now(), realAvg = 0, catchUp = null;
  function advanceClock(now) {
    const dt = Math.max(0, (now - clock) / 1000); clock = now;
    if (app.battle && !app.paused && (bgRun() || !document.hidden)) app.acc = Math.min(app.acc + dt * app.speed, CATCHUP_CAP);
    return dt;
  }
  app.resetClock = () => { clock = performance.now(); app.acc = 0; catchUp = null; };
  // 정해진 시간(ms) 안에서 밀린 전투를 계산한다. 화면 효과는 만들지 않는다.
  function runBudget(b, ms) {
    const t0 = performance.now(); let steps = 0;
    while (app.acc >= B.fixedDt) {
      b.step(B.fixedDt); app.acc -= B.fixedDt; steps++;
      if ((steps & 127) === 0) { quiet(b); if (performance.now() - t0 > ms) break; }
    }
    quiet(b);
  }
  const probe = (b) => { if (DEV) document.body.dataset.simt = b.t.toFixed(1) + '/W' + b.wave; };   // 시험용 기록
  const KEEP = { clear: 1, bossfail: 1, defeat: 1, towerwin: 1, towerlose: 1 };
  function quiet(b) { app.handleEvents(b.takeEvents().filter((e) => KEEP[e.type]), !!b.tower); sync(performance.now()); }
  function bgTitle(b) { document.title = b.tower ? `용사의 탑 ${b.tower}층 — 마왕성` : `W${b.wave}${b.mode === 'boss' ? ' 보스 도전' : ` · ${b.wk}/${b.need()}`} · 생존 ${b.alive} — 마왕성`; }

  function frame(now) {
    const rawDt = advanceClock(now), realDt = Math.min(0.1, rawDt);
    const b = cur();
    if (b && !document.hidden) {
      if (rawDt > 1 && app.acc > 0.5) catchUp = catchUp || { total: app.acc };   // 탭이 얼었다 돌아옴
      let simDt = 0, info = 0;
      if (catchUp && !app.paused) {
        runBudget(b, 25);
        if (app.acc < B.fixedDt * B.maxStepsPerFrame) catchUp = null;
        else info = `밀린 전투 계산 중 ${Math.floor((1 - app.acc / catchUp.total) * 100)}%`;
      } else if (!app.paused) {
        catchUp = null; let steps = 0;
        while (app.acc >= B.fixedDt && steps < B.maxStepsPerFrame) { b.step(B.fixedDt); app.acc -= B.fixedDt; steps++; simDt += B.fixedDt; }
        if (steps >= B.maxStepsPerFrame) app.acc = Math.min(app.acc, B.fixedDt);   // 기기가 느리면 밀린 시간은 버린다 (실제 배속 표시)
        realAvg = realAvg * 0.9 + (simDt / Math.max(realDt, 1e-4)) * 0.1;
        if (app.speed > 1 && realAvg < app.speed * 0.85 && app.view === 'battle') info = realAvg;
      }
      if (catchUp) quiet(b); else app.handleEvents(b.takeEvents(), !!b.tower);
      sync(now); probe(b);
      if (document.title !== TITLE) document.title = TITLE;
      if (app.view === 'battle') {
        app.renderer.draw(b, realDt, simDt);
        UI.hud.update(b, realDt, info, app.p, incomeRate());
      }
    }
    requestAnimationFrame(frame);
  }
  // 화면이 가려졌을 때의 신호. 워커 타이머는 백그라운드에서도 거의 느려지지 않는다.
  function bgTick() {
    if (!document.hidden) return;
    advanceClock(performance.now());
    const b = cur(); if (!b) return;
    if (bgRun() && !app.paused) runBudget(b, 40); else sync(performance.now());
    bgTitle(b); probe(b);
  }
  (function startTicker() {
    let fallback = null;
    const useInterval = () => { if (!fallback) fallback = setInterval(bgTick, 250); };
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},250);'], { type: 'text/javascript' }));
      const w = new Worker(url); w.onmessage = bgTick; w.onerror = useInterval;
    } catch (e) { useInterval(); }
  })();
  document.addEventListener('visibilitychange', () => {
    const b = app.battle;
    if (document.hidden) {
      if (b && !app.paused && !bgRun()) app.togglePause();     // 설정을 끄면 예전처럼 일시정지
      if (b) bgTitle(b);
      app.save();
    } else {
      document.title = TITLE; advanceClock(performance.now());
      if (b && app.acc > 0.5) catchUp = { total: app.acc };
    }
  });
  addEventListener('pagehide', () => app.save());
  if (DEV && params.has('fakehidden')) Object.defineProperty(document, 'hidden', { get: () => true });   // 시험용

  // ───────── 단축키 (4.4) ─────────
  addEventListener('keydown', (e) => {
    if (app.view !== 'battle' || typing(e)) return;
    if (UI.modalOpen()) { if (e.key === 'Escape') { UI.closeModal(); app.menuOpen = false; } return; }
    if (e.code === 'Space') { e.preventDefault(); app.togglePause(); }
    else if (e.key >= '1' && e.key <= '5') app.setSpeed(UI.SPEEDS[+e.key - 1]);
    else if (e.key === 'Escape') app.openMenu();
    else if (e.key === 'b' || e.key === 'B') app.challenge();
    else if (e.key === 'm' || e.key === 'M') { if (!app.towerB) app.go('map'); }
    else if (e.key === 'a' || e.key === 'A') app.setAuto(!app.battle.auto);
  });

  // ───────── 시작 ─────────
  UI.init(app);
  if (DEV && !app.p.devInit) { devBoost(app.p); app.p.devInit = true; app.save(); }
  if (DEV && params.has('devall') && !app.p.devAll) { devAll(app.p); app.p.devAll = true; app.save(); }
  const bar = document.getElementById('ldBar');
  let loaded = 0; const total = D.ENEMIES.length + D.MINIONS.length * 2 + D.FAMILIARS.length + D.MOUNTS.length + D.SLOTS.length + 7;
  const tick = setInterval(() => { loaded = Math.min(total, loaded + 4); bar.style.width = (loaded / total) * 100 + '%'; }, 30);
  const assets = T.Render.loadAssets(() => {
    clearInterval(tick); bar.style.width = '100%';
    app.renderer = new T.Render.Renderer(canvas, assets, {});
    const away = M.mineTick(app.p); app.save();           // 꺼 둔 동안 광산이 캔 것
    app.newBattle(); app.applySettings();
    canvas.style.display = 'none';
    setTimeout(() => document.getElementById('loading').remove(), 150);
    if (params.get('auto') === 'battle') app.showBattle();
    else UI.go(params.get('screen') || 'lobby');
    if (away.sec > 120 && (away.gold >= 1 || away.gems >= 1)) UI.awayReport(away);
    requestAnimationFrame((t) => { clock = t; frame(t); });
  });
  T.app = app;
  // 홈 화면에 추가해 앱처럼 쓰기 + 오프라인 (https 주소에서만)
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('../sw.js').catch(() => {});
})(window.TLO = window.TLO || {});
