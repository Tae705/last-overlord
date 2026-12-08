// 앱 진입점: 화면 크기 맞춤, 저장, 전투 루프(고정 시간 간격), 배속, 단축키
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
    p: M.load(), battle: null, renderer: null, speed: 1, paused: false, menuOpen: false, acc: 0,
    stats() { return M.computeStats(this.p); },
    scale: () => scale,
    save() { M.save(this.p); },
    go(name, arg) { this.endBattleView(); UI.go(name, arg); },
    applySettings() { if (this.renderer) this.renderer.setOptions({ reduceMotion: this.p.settings.reduceMotion, dmgNumbers: this.p.settings.dmgNumbers }); if (this.battle) this.battle.fast = !!this.p.settings.fast; },
    loadProfile(p) { this.endBattleView(); this.p = p; this.applySettings(); UI.go('lobby'); },
    resetSave() { M.reset(); this.p = M.newProfile(); if (DEV) devBoost(this.p); this.save(); UI.go('lobby'); UI.toast('저장 데이터를 초기화했습니다.'); },

    startBattle() {
      UI.clear(); UI.closeModal();
      const st = this.stats();
      M.setFormation(this.p, this.p.formation);
      const opts = { fast: this.p.settings.fast };
      if (DEV && params.has('seed')) opts.seed = +params.get('seed');
      this.battle = new T.Battle(st, this.p.formation, opts);
      if (DEV && params.has('wave')) jumpTo(this.battle, +params.get('wave'), +params.get('fill') || 0);
      if (DEV && params.has('pre')) { const b = this.battle; for (let i = 0; i < +params.get('pre') * 60 && !b.over; i++) { b.step(B.fixedDt); if (i % 120 === 0) b.takeEvents(); } }
      this.speed = Math.min(this.p.speed || 1, st.speedMax); this.paused = false; this.resetClock(); this.realSpeed = 0; this.ended = false;
      canvas.style.display = 'block';
      this.renderer.fx.list.length = 0; this.renderer.fx.nums.length = 0;
      this.applySettings();
      UI.hud.build(st);
      this.handleEvents(this.battle.takeEvents());
    },
    endBattleView() { this.battle = null; this.menuOpen = false; UI.hud.hide(); canvas.style.display = 'none'; },
    setSpeed(s) {
      const st = this.battle.st; if (s > st.speedMax) { UI.toast(s === 3 ? '×3 배속: 최고 웨이브 100 또는 연구 「고속 연산」' : '×5 배속: 최고 웨이브 1000 또는 연구 「병렬 사고」', true); return; }
      this.speed = s; this.paused = false; this.p.speed = s; this.save(); UI.hud.setSpeed(s, false, st.speedMax);
    },
    togglePause() { this.paused = !this.paused; UI.hud.setSpeed(this.speed, this.paused, this.battle.st.speedMax); },
    openMenu() {
      if (!this.battle || this.battle.over || this.menuOpen) return;
      this.menuOpen = true; const wasPaused = this.paused; this.paused = true; UI.hud.setSpeed(this.speed, true, this.battle.st.speedMax);
      UI.pauseMenu(() => { this.menuOpen = false; this.paused = wasPaused; if (this.battle) UI.hud.setSpeed(this.speed, this.paused, this.battle.st.speedMax); }, () => { this.menuOpen = false; this.battle.retreat(); this.handleEvents(this.battle.takeEvents()); });
    },
    hudAction(a, arg) {
      if (!this.battle || this.battle.over) return;
      if (a === 'pause') this.togglePause();
      else if (a === 'speed') this.setSpeed(+arg);
      else if (a === 'menu') this.openMenu();
      else if (a === 'next') { this.battle.callNextWave(); this.handleEvents(this.battle.takeEvents()); }
    },
    handleEvents(evs) {
      if (!evs.length) return;
      this.renderer.handle(evs);
      for (const e of evs) {
        if (e.type === 'nox') UI.hud.nox(e.key, e.name);
        else if (e.type === 'over') this.onOver();
      }
    },
    onOver() {
      if (this.ended) return; this.ended = true;
      const b = this.battle, run = b.result, st = b.st;
      const reward = M.calcReward(run, st);
      const newBest = M.applyReward(this.p, run, reward);           // 정산은 한 번만 (run.settled)
      this.save();
      UI.hud.nox('over');
      setTimeout(() => { if (this.battle === b) { this.endBattleView(); UI.result(run, reward, newBest, st); } }, run.reason === 'retreat' ? 200 : 1600);
    },
  };

  function devBoost(p) { p.gold += 1e9; p.gems += 1e6; p.bestWave = Math.max(p.bestWave, 2500); }
  // ?dev=1&devall=1 : 모든 연구·장비·사역마·탈것을 갖춘 상태로 미리 보기
  function devAll(p) {
    p.gold = 1e13; p.gems = 1e8; p.bestWave = 9999;
    for (let k = 0; k < 40; k++) for (const n of D.RESEARCH) M.unlock(p, n.id);
    for (let k = 0; k < 60; k++) { M.pull(p, 'equip', 10); M.pull(p, 'fam', 10); }
    M.autoEquip(p); p.famEquip = [];
    for (const id of ['hellfox', 'stormcrow']) { const k = Object.keys(p.familiars).filter((q) => p.familiars[q].id === id).sort((a, b) => p.familiars[b].g - p.familiars[a].g)[0]; if (k) M.toggleFamiliar(p, k); }
    p.mounts = { warhorse: 20, airship: 30 }; p.mountEquip = 'airship';
    M.setFormation(p, ['minion_bone_knight', 'minion_cursed_archer', 'minion_abyss_witch', 'minion_fallen_knight', 'minion_magitech_golem']);
  }
  // 시험용: ?wave=N 부터 시작, ?fill=K 마리를 미리 배치
  function jumpTo(b, w, fill) {
    b.queue = []; b.startWave(w);
    for (let i = 0; i < fill; i++) { const races = Object.keys(D.RACES).filter((r) => D.RACES[r].first <= w); const r = races[i % races.length]; b.spawn({ def: b.defFor(r, i % 9 ? 'normal' : 'elite'), tier: i % 9 ? 'normal' : 'elite' }); const e = b.enemies[b.enemies.length - 1]; e.y = 120 + Math.random() * (e.stopY - 120); }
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
    const b = app.battle;
    if (b && !b.over && !app.paused && (bgRun() || !document.hidden)) app.acc = Math.min(app.acc + dt * app.speed, CATCHUP_CAP);
    return dt;
  }
  app.resetClock = () => { clock = performance.now(); app.acc = 0; catchUp = null; };
  // 정해진 시간(ms) 안에서 밀린 전투를 계산한다. 화면 효과는 만들지 않는다.
  function runBudget(b, ms) {
    const t0 = performance.now(); let steps = 0;
    while (app.acc >= B.fixedDt && !b.over) {
      b.step(B.fixedDt); app.acc -= B.fixedDt; steps++;
      if ((steps & 127) === 0) { quiet(b); if (performance.now() - t0 > ms) break; }
    }
    quiet(b);
  }
  const probe = (b) => { if (DEV) document.body.dataset.simt = b.t.toFixed(1) + '/W' + b.wave; };   // 시험용 기록
  function quiet(b) { b.takeEvents(); if (b.over && !app.ended) app.onOver(); }
  function bgTitle(b) { document.title = b.over ? `☠ 함락 · W${b.wave} — 마왕성` : `W${b.wave} · 생존 ${b.alive}${b.alive >= 900 ? ' ⚠' : ''} — 마왕성`; }

  function frame(now) {
    const rawDt = advanceClock(now), realDt = Math.min(0.1, rawDt);
    const b = app.battle;
    if (b && !document.hidden) {
      if (rawDt > 1 && app.acc > 0.5) catchUp = catchUp || { total: app.acc };   // 탭이 얼었다 돌아옴
      let simDt = 0, info = 0;
      if (catchUp && !b.over && !app.paused) {
        runBudget(b, 25);
        if (app.acc < B.fixedDt * B.maxStepsPerFrame) catchUp = null;
        else info = `밀린 전투 계산 중 ${Math.floor((1 - app.acc / catchUp.total) * 100)}%`;
      } else if (!app.paused && !b.over) {
        catchUp = null; let steps = 0;
        while (app.acc >= B.fixedDt && steps < B.maxStepsPerFrame) { b.step(B.fixedDt); app.acc -= B.fixedDt; steps++; simDt += B.fixedDt; if (b.over) break; }
        if (steps >= B.maxStepsPerFrame) app.acc = Math.min(app.acc, B.fixedDt);   // 기기가 느리면 밀린 시간은 버린다 (실제 배속 표시)
        realAvg = realAvg * 0.9 + (simDt / Math.max(realDt, 1e-4)) * 0.1;
        if (!app.paused && app.speed > 1 && realAvg < app.speed * 0.85) info = realAvg;
      }
      if (catchUp) b.takeEvents(); else app.handleEvents(b.takeEvents());
      if (b.over && !app.ended) app.onOver();
      probe(b);
      if (app.battle === b) {
        app.renderer.draw(b, realDt, simDt);
        UI.hud.update(b, realDt, info, app.p, M.calcReward({ wave: b.wave, kills: b.kills }, b.st));
      }
    }
    requestAnimationFrame(frame);
  }
  // 화면이 가려졌을 때의 신호. 워커 타이머는 백그라운드에서도 거의 느려지지 않는다.
  function bgTick() {
    if (!document.hidden) return;
    advanceClock(performance.now());
    const b = app.battle; if (!b) return;
    if (bgRun() && !app.paused) runBudget(b, 40);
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
      if (b && !b.over && !app.paused && !bgRun()) app.togglePause();     // 설정을 끄면 예전처럼 일시정지
      if (b) bgTitle(b);
    } else {
      document.title = TITLE; advanceClock(performance.now());
      if (b && !b.over && app.acc > 0.5) catchUp = { total: app.acc };
    }
  });
  if (DEV && params.has('fakehidden')) Object.defineProperty(document, 'hidden', { get: () => true });   // 시험용

  // ───────── 단축키 (4.4) ─────────
  addEventListener('keydown', (e) => {
    const b = app.battle; if (!b || b.over) return;
    if (UI.modalOpen()) { if (e.key === 'Escape') { UI.closeModal(); app.menuOpen = false; app.paused = false; UI.hud.setSpeed(app.speed, false, b.st.speedMax); } return; }
    if (e.code === 'Space') { e.preventDefault(); app.togglePause(); }
    else if (e.key >= '1' && e.key <= '4') app.setSpeed(UI.SPEEDS[+e.key - 1]);
    else if (e.key === 'Escape') app.openMenu();
    else if (e.key === 'n' || e.key === 'N') app.hudAction('next');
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
    app.applySettings();
    canvas.style.display = 'none';
    setTimeout(() => document.getElementById('loading').remove(), 150);
    if (params.get('auto') === 'battle') app.startBattle();
    else UI.go(params.get('screen') || 'lobby');
    requestAnimationFrame((t) => { clock = t; frame(t); });
  });
  T.app = app;
  // 홈 화면에 추가해 앱처럼 쓰기 + 오프라인 (https 주소에서만)
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('../sw.js').catch(() => {});
})(window.TLO = window.TLO || {});
