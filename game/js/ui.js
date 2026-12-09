// 화면 (DOM). 모든 화면은 app(main.js)을 통해 상태를 읽고 바꾼다.
// 세로 1080×1920 기준, 손가락 터치 우선 (버튼 최소 112px ≈ 휴대폰에서 40pt).
(function (T) {
  'use strict';
  const D = T.DATA, M = T.META, fmt = T.Render.fmt, kfmt = T.Render.kfmt;
  const ART = '../art/';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const n0 = (v) => Math.round(v).toLocaleString('ko-KR');
  const big = (v) => kfmt(v);                 // 한국식 단위 (9999경 9999조)
  const pct = (v, d = 1) => (v * 100).toFixed(d).replace(/\.0+$/, '') + '%';
  let app = null, screenEl = null, cleanup = null, onTick = null;

  // ───────── 공통 ─────────
  const coin = '<i class="coin"></i>', gem = '<i class="gem"></i>', shard = '<i class="shard"></i>';
  const wallet = (p) => `<div class="wallet"><div class="chip">${coin}<b class="num w-g">${big(p.gold)}</b></div><div class="chip">${gem}<b class="num w-ge">${big(p.gems)}</b></div></div>`;
  const cpChip = (p) => `<div class="chip cp"><span>전투력</span><b class="num">${big(M.combatPower(p))}</b></div>`;
  const head = (title, en, p, extra) => `<div class="scr-head"><button class="back" data-act="back" aria-label="뒤로">‹</button><div class="scr-title">${title}<small>${en}</small></div>${wallet(p)}</div><div class="subbar">${cpChip(p)}${extra || ''}</div>`;
  const noxEye = (txt, id = '') => `<div class="nox-line" ${id ? `id="${id}"` : ''}><div class="nox-eye"></div><span>${txt}</span></div>`;
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  function toast(msg, bad) { const t = document.createElement('div'); t.textContent = msg; if (bad) t.className = 'bad'; $('#toast').appendChild(t); setTimeout(() => t.remove(), 2800); }
  const gradeOf = (g) => D.GRADES[g];
  const spr2 = (src, cls = '') => `<div class="sprite2 ${cls}" style="background-image:url(${src})"></div>`;
  const famSrc = (id) => `${ART}sprites/familiars/fam_${id}.png`;
  const iconSrc = (slot) => `${ART}sprites/icons/slot_${slot}.png`;
  const mountSrc = (id) => `${ART}sprites/mounts/mount_${id}.png`;

  // 전투력이 바뀌면 화면 위에 잠깐 띄운다
  let lastCP = null;
  function cpPop() {
    const v = M.combatPower(app.p), prev = lastCP; lastCP = v;
    $$('.chip.cp b').forEach((b) => (b.textContent = big(v)));
    if (prev == null || v === prev) return;
    const up = v > prev, el = document.createElement('div');
    el.className = 'cp-pop ' + (up ? 'up' : 'dn');
    el.innerHTML = `<span>전투력</span><b class="num">${big(v)}</b><em class="num">${up ? '▲' : '▼'} ${big(Math.abs(v - prev))}</em>`;
    $('#stage').appendChild(el); setTimeout(() => el.remove(), 1900);
  }
  const commit = () => { app.save(); app.refreshBattle(); cpPop(); };
  // ───────── 꾹 누르기 반복 (연구 · 장비 강화) ─────────
  // data-hold="이름" data-arg="1|10|100|max" 버튼. 누르는 즉시 한 번, 0.4초 뒤부터 점점 빠르게(최대 초당 20번) 반복.
  // HOLD.fns[이름] = { begin(arg) → 기록할 값, step(arg) → 올린 횟수(0이면 멈춤), end(h) }
  const HOLD = { fns: {}, cur: null, on: false };
  function holdStop() { const h = HOLD.cur; if (!h) return; clearTimeout(h.t); HOLD.cur = null; const f = HOLD.fns[h.name]; if (f && f.end) f.end(h); }
  function holdRun(h) { const f = HOLD.fns[h.name]; const got = f ? f.step(h.arg, h) : 0; h.got += got; return got; }
  function holdLoop() { const h = HOLD.cur; if (!h) return; if (!holdRun(h)) { holdStop(); return; } h.gap = Math.max(50, h.gap * 0.85); h.t = setTimeout(holdLoop, h.gap); }
  function holdStart(b) {
    holdStop(); const f = HOLD.fns[b.dataset.hold]; if (!f) return;
    const h = HOLD.cur = { name: b.dataset.hold, arg: b.dataset.arg, got: 0, gap: 160, t: 0, ...(f.begin ? f.begin(b.dataset.arg) : {}) };
    if (!holdRun(h) || b.dataset.repeat === '0') { holdStop(); return; }
    h.t = setTimeout(holdLoop, 400);
  }
  function holdInstall() {
    if (HOLD.on) return; HOLD.on = true;
    document.addEventListener('pointerdown', (e) => { const b = e.target.closest && e.target.closest('[data-hold]'); if (!b || b.disabled || e.button > 0) return; e.preventDefault(); holdStart(b); });
    document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-hold]'); if (b && !b.disabled && e.detail === 0) { holdStart(b); holdStop(); } });   // 키보드
    for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, holdStop);
  }
  // +1 · +N · MAX 버튼 묶음
  const holdBtns = (name, steps, ok, maxN) => `<div class="hbuy">${steps.map((k, i) => `<button class="btn ${i ? 'btn-ghost' : 'btn-primary'}" data-hold="${name}" data-arg="${k}" ${k === 'max' ? 'data-repeat="0"' : ''} ${ok ? '' : 'disabled'}>${k === 'max' ? 'MAX' : '+' + k}<small>${k === 'max' && ok ? '+' + n0(maxN) : ''}</small></button>`).join('')}</div>`;

  // 장비를 새로 얻은 뒤: 전투력이 오르는 장비로 자동 장착하고 알려 준다
  function gained() {
    const ch = M.afterGain(app.p);
    if (ch.length) toast(`자동 장착: ${ch.map((s) => D.SLOT[s].name).join(', ')}`);
    commit();
  }

  // 화면을 다시 그려도 목록 스크롤 위치는 그대로 둔다
  function mount(html, handlers, after) {
    if (cleanup) { cleanup(); cleanup = null; }
    const keep = {}; $$('[data-keep]', screenEl).forEach((el) => (keep[el.dataset.keep] = [el.scrollLeft, el.scrollTop]));
    screenEl.innerHTML = html;
    $$('[data-keep]', screenEl).forEach((el) => { const k = keep[el.dataset.keep]; if (k) { el.scrollLeft = k[0]; el.scrollTop = k[1]; } });
    const root = screenEl.firstElementChild;
    root.addEventListener('click', (ev) => {
      const el = ev.target.closest('[data-act]'); if (!el || el.disabled) return;
      const act = el.dataset.act;
      if (act === 'back') { app.go('lobby'); return; }
      if (handlers[act]) handlers[act](el.dataset.arg, el, ev);
    });
    if (after) cleanup = after(root) || null;
    return root;
  }
  function clear() { if (cleanup) { cleanup(); cleanup = null; } onTick = null; screenEl.innerHTML = ''; }

  // 카드 결과 (소환 · 합성)
  function showCards(res, line, onClose) {
    const all = res;
    if (res.length > 30) res = res.slice().sort((a, b) => b.g - a.g || a.dup - b.dup);
    const cards = res.slice(0, 30).map((r, i) => {
      const img = r.kind === 'equip' ? `<img src="${iconSrc(r.slot)}" alt="">` : spr2(famSrc(r.id));
      const nm = r.kind === 'equip' ? M.itemName({ slot: r.slot, era: r.era }) : D.FAMILIAR[r.id].name;
      const d = r.dup ? (r.kind === 'equip' ? '중복 → 여분 +1' : `중복 → 경험치 +${r.gain}${r.lvUp ? ` (Lv +${r.lvUp})` : ''}`) : gradeOf(r.g).name;
      return `<div class="card grade-${r.g} ${r.g >= 3 ? 'hi' : ''}" style="animation-delay:${Math.min(i, 14) * 0.05}s">${r.dup ? '' : '<span class="new">NEW</span>'}${img}<div class="n gname grade-${r.g}">${nm}</div><div class="d">${d}</div></div>`;
    }).join('');
    const cnt = D.GRADES.map((g, i) => [g, all.filter((r) => r.g === i).length]).filter(([, n]) => n);
    const more = res.length > 30 ? `<p class="g-sum">${cnt.map(([g, n]) => `<span style="color:${g.color}">${g.name} <b class="num">${n}</b></span>`).join('')}<span class="muted">· 신규 <b class="num">${all.filter((r) => !r.dup).length}</b> · 높은 등급 30개만 표시</span></p>` : '';
    const ov = document.createElement('div'); ov.className = 'g-res';
    ov.innerHTML = `${noxEye(line)}<div class="cards scroll-y" style="grid-template-columns:repeat(${Math.min(5, res.length)}, minmax(0, 190px))">${cards}</div>${more}<button class="btn btn-primary" data-x="close">확인</button>`;
    ov.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.closest('[data-x="close"]')) { ov.remove(); if (onClose) onClose(); } });
    screenEl.firstElementChild.appendChild(ov);
  }

  // ───────── 로비 ─────────
  function lobby() {
    const p = app.p;
    const readyR = D.RESEARCH.some((n) => M.nodeState(p, n).state === 'ready');
    const canSyn = D.SYNTH.need.some((k, g) => M.spareOf(p, g) >= k);
    const st = app.stats(), achN = M.achReady(p), mineOn = M.mineOpen(p), dexN = M.dexReady(p).length;
    const items = [
      ['research', '연구', 'NOX 연구', readyR], ['formation', '부하 편성', `${p.formation.length} / ${st.minionSlots}`],
      ['equip', '장비', canSyn ? '합성 가능' : `조각 ${big(p.shards)}`, canSyn], ['gacha', '소환', '1 · 10 · 100회 · 자동', p.gems >= D.GACHA.cost10],
      ['familiar', '사역마', `${Object.keys(p.familiars).length}마리`], ['mount', '탈것', M.lvOf(p, 't3') ? `${Object.keys(p.mounts || {}).length}종 보유` : '시대 3 해금'],
      ['mine', '광산', mineOn ? `Lv ${p.mine.gold} · ${p.mine.gem}` : `W${D.MINE.unlockWave} 해금`, mineOn && p.gold >= Math.min(D.MINE.gold.cost(p.mine.gold), D.MINE.gem.cost(p.mine.gem)), !mineOn],
      ['ach', '업적', achN ? `보상 ${achN}개` : '보석 보상', achN > 0],
      ['map', '지도', `최고 W${n0(M.maxWaveOpen(p))}`], ['tower', '용사의 탑', p.tower >= D.TOWER.floors ? '완전 정복' : `${p.tower + 1}층 도전`, p.tower < D.TOWER.floors && M.combatPower(p) >= D.towerRec(p.tower + 1)],
      ['shop', '상점', '골드 ↔ 보석'], ['dex', '도감', dexN ? `보상 ${dexN}개` : `${M.dexOwned(p).length}종 등록`, dexN > 0],
    ];
    const b = app.battle;
    const line = p.bestWave <= 1 && p.record.normal < 20 ? `마왕님, 적을 쓰러뜨릴 때마다 재화가 바로 들어옵니다. 한 웨이브에서 ${D.STAGE.killsToBoss}명을 쓰러뜨리면 보스에 도전할 수 있습니다.` : achN ? '받지 않은 업적 보상이 있습니다. 보석을 챙기십시오.' : readyR ? '연구할 수 있는 항목이 있습니다. 전투는 뒤에서 계속되고 있습니다.' : pick(D.NOX.start);
    lastCP = M.combatPower(p);
    mount(`<div class="scr lobby">
      <div class="glow"></div><img class="key" src="${ART}illustration/overlord_keyart.png" alt=""><div class="fade"></div>
      <div class="top-right">${wallet(p)}<button class="icon-btn" data-act="settings" aria-label="설정"><i class="gear"></i></button></div>
      <div class="logo"><div class="en">THE LAST OVERLORD</div><h1>마왕성<br>최후의 방어전</h1><p>용사는 끝없이 온다. 마왕은 끝없이 강해진다.</p></div>
      ${noxEye(line)}
      <div class="lobby-menu">
        <button class="btn btn-primary" data-act="field">전장으로 <span class="num" id="lbW">W${n0(b ? b.wave : p.wave)}${b && b.mode === 'boss' ? ' 보스전' : ''}</span></button>
        <div class="menu-grid">${items.map(([k, t, s2, dot, lock]) => `<button class="mbtn ${lock ? 'lock' : ''}" data-act="go" data-arg="${k}"><span class="ico"><i></i></span><b>${t}</b><small>${s2}</small>${dot ? '<i class="dot"></i>' : ''}</button>`).join('')}</div>
      </div>
      <div class="lobby-stats">
        <div class="cp-big"><span>전투력</span><b class="num">${big(lastCP)}</b></div>
        <div><span>현재 웨이브</span><b class="num" id="lbW2">${n0(b ? b.wave : p.wave)}</b></div>
        <div><span>최고 웨이브</span><b class="num">${n0(p.bestWave)}</b></div>
        <div><span>시대</span><b class="num">${p.era}</b></div>
      </div></div>`,
    { field: () => app.showBattle(), go: (k) => app.go(k), settings: () => settingsModal() });
    onTick = () => { const bb = app.battle; const w = n0(bb.wave); const a = $('#lbW'), c = $('#lbW2'); if (a) a.textContent = 'W' + w + (bb.mode === 'boss' ? ' 보스전' : ''); if (c) c.textContent = w; };
  }

  // ───────── 광산 ─────────
  function mine() {
    const p = app.p;
    function html() {
      if (!M.mineOpen(p)) return `<div class="scr">${head('광산', 'MINE', p)}
        <section class="panel mine-lock nox-top"><div class="mine-art"><i></i></div><h2>봉인된 광산</h2>
          <p>최고 웨이브 <b class="num">${D.MINE.unlockWave}</b>을 돌파하면 마왕성 지하 광산이 열립니다.</p>
          <div class="bar"><i style="width:${Math.min(100, (p.bestWave / D.MINE.unlockWave) * 100)}%"></i></div>
          <p class="hint">지금 최고 웨이브 <b class="num">${n0(p.bestWave)}</b> / ${D.MINE.unlockWave}</p></section></div>`;
      const r = M.mineRate(p);
      const card = (k) => {
        const def = D.MINE[k], lv = p.mine[k], max = lv >= D.MINE.max, c = max ? 0 : def.cost(lv);
        const now = k === 'gold' ? r.gold : r.gems, nx = (k === 'gold' ? def.rate(lv + 1, p.bestWave) : def.rate(lv + 1)) * (1 + app.stats().mineBonus);   // 연구 「광맥 탐지」 보너스 포함
        const ico = k === 'gold' ? coin : gem;
        return `<section class="panel mine-card mc-${k}"><div class="mine-art ma-${k}"><i></i></div>
          <div class="mc-body"><div class="mc-top"><h3>${def.name}</h3><b class="num">Lv.${lv}${max ? ' MAX' : ''}</b></div>
          <div class="kv"><span>시간당 채굴</span><b class="num">${ico} ${big(now * 3600)}</b></div>
          ${max ? '' : `<div class="kv"><span>다음 레벨</span><b class="num up">${ico} ${big(nx * 3600)} <small>(+${big((nx - now) * 3600)})</small></b></div>`}
          <button class="btn ${p.gold >= c ? 'btn-primary' : 'btn-ghost'}" data-hold="mineUp" data-arg="${k}" data-cost="${c}" ${max || p.gold < c ? 'disabled' : ''}>${max ? '최고 레벨' : `${lv ? '강화' : '개척'} ${coin} <span class="num">${big(c)}</span>`}</button></div></section>`;
      };
      return `<div class="scr">${head('광산', 'MINE', p)}
        <div class="mine-wrap scroll-y" data-keep="mine">
          ${noxEye(`광산은 마왕님이 자리를 비운 동안에도 캡니다. 최대 ${Math.round(M.mineCap(p) / 3600)}시간까지 쌓입니다. 강화 버튼을 꾹 누르면 연속으로 올립니다.`)}
          ${card('gold')}${card('gem')}
          <section class="panel mine-sum"><div class="kv"><span>분당 합계</span><b class="num">${coin} ${big(r.gold * 60)} · ${gem} ${(r.gems * 60).toFixed(1)}</b></div>
          <p class="hint">금광 채굴량은 최고 웨이브가 오를수록 늘어납니다. 연구 「마왕의 재정」이 광산에도 적용됩니다.</p></section>
        </div></div>`;
    }
    const re = () => mount(html(), {});
    // 꾹 누르면 연속 강화 (한 번 누르면 1레벨)
    HOLD.fns.mineUp = {
      begin: (k) => ({ lv0: p.mine[k] }),
      step: (k) => { if (!M.upgradeMine(p, k)) return 0; app.save(); if (screenEl.querySelector('[data-hold="mineUp"]')) re(); return 1; },
      end: (h) => { if (h.got) toast(`${D.MINE[h.arg].name} Lv.${h.lv0} → ${p.mine[h.arg]}`); else if (p.mine[h.arg] < D.MINE.max) toast('골드가 부족합니다.', true); },
    };
    re();
    onTick = () => { for (const bt of $$('[data-hold="mineUp"]', screenEl)) { const c = +bt.dataset.cost; if (c && p.mine[bt.dataset.arg] < D.MINE.max) { const ok = p.gold >= c; if (bt.disabled === ok) { bt.disabled = !ok; bt.className = 'btn ' + (ok ? 'btn-primary' : 'btn-ghost'); } } } };
  }

  // ───────── 지도 ─────────
  // 100웨이브씩 한 지역. 연 웨이브까지 아무 곳이나 골라 그 웨이브에서 사냥한다.
  function mapScr() {
    const p = app.p, top = M.maxWaveOpen(p);
    const LANDS = ['인간 왕국 변경', '엘프의 숲', '드워프 산맥', '수인 대초원', '마도 도시', '천상의 계단', '기계 요새', '성역의 문', '세계의 끝', '신의 옥좌'];
    const DEPTH = ['', '심층 ', '최심층 '];   // 1만 웨이브마다 한 겹 더 깊이
    const regionName = (start) => { const k = Math.floor((start - 1) / 1000); return `${DEPTH[Math.min(2, Math.floor(k / 10))]}${LANDS[k % 10]} ${Math.floor(((start - 1) % 1000) / 100) + 1}구역`; };
    let sel = Math.floor((app.battle.wave - 1) / 100);
    function html() {
      const cw = app.battle.wave, nReg = Math.floor((top - 1) / 100) + 1;
      const regs = [];
      for (let i = nReg - 1; i >= 0; i--) {
        const a = i * 100 + 1, z = Math.min(i * 100 + 100, top), done = z === i * 100 + 100 && top > z;
        regs.push(`<button class="reg ${i === sel ? 'on' : ''} ${cw >= a && cw <= i * 100 + 100 ? 'here' : ''}" data-act="reg" data-arg="${i}"><b class="num">W${n0(a)}–${n0(i * 100 + 100)}</b><small>${regionName(a)} · ${done ? '돌파' : `${n0(z - a + 1)} / 100`}</small></button>`);
      }
      const a = sel * 100 + 1, cells = [];
      for (let w = a; w < a + 100; w++) {
        const open = w <= top, bt = D.bossTier(w);
        cells.push(`<button class="wv ${w === cw ? 'cur' : ''} ${bt ? 'bt-' + bt : ''}" data-act="wave" data-arg="${w}" ${open ? '' : 'disabled'}>${n0(w)}</button>`);
      }
      return `<div class="scr">${head('지도', 'WORLD MAP', p)}
        <div class="map-wrap">
          <section class="panel map-top nox-top"><div><span class="hint">지금 사냥 중</span><b class="num">W${n0(cw)}</b></div><div><span class="hint">갈 수 있는 최고</span><b class="num">W${n0(top)}</b></div>
            <button class="btn btn-primary btn-sm" data-act="wave" data-arg="${top}" ${cw === top ? 'disabled' : ''}>최고 웨이브로</button></section>
          <p class="hint map-hint">웨이브를 누르면 그곳으로 이동해 사냥합니다. 보스 도전은 이동한 웨이브에서 ${D.STAGE.killsToBoss}명을 쓰러뜨린 뒤 할 수 있습니다. <span class="lg"><i class="bt-mid"></i>중보스 <i class="bt-big"></i>대보스 <i class="bt-legend"></i>전설</span></p>
          <div class="map-body"><div class="regs scroll-y" data-keep="regs">${regs.join('')}</div><div class="wgrid">${cells.join('')}</div></div>
        </div></div>`;
    }
    const re = () => mount(html(), { reg: (i) => { sel = +i; re(); }, wave: (w) => app.goWave(+w) });
    re();
  }

  // ───────── 용사의 탑 ─────────
  function tower() {
    const p = app.p;
    function html() {
      const cp = M.combatPower(p), nx = Math.min(D.TOWER.floors, p.tower + 1), all = p.tower >= D.TOWER.floors;
      const rows = [];
      for (let f = D.TOWER.floors; f >= 1; f--) {
        const rec = D.towerRec(f), st = f <= p.tower ? 'done' : f === nx ? 'next' : 'lock';
        rows.push(`<div class="tf ${st} ${f % 10 === 0 ? 'ten' : ''}" ${st === 'next' ? 'id="tfNext"' : ''}><b class="num fl">${f}<small>층</small></b>
          <div class="tf-rec"><span class="hint">추천 전투력</span><b class="num ${cp >= rec ? 'ok' : 'no'}">${big(rec)}</b></div>
          <div class="tf-rw">${coin}<span class="num">${big(D.TOWER.gold(f, p.bestWave))}</span> ${gem}<span class="num">${big(D.TOWER.gems(f))}</span></div>
          <div class="tf-st">${st === 'done' ? '돌파' : st === 'next' ? `<button class="btn btn-primary btn-sm" data-act="go">도전</button>` : '잠김'}</div></div>`);
      }
      const rec = D.towerRec(nx);
      return `<div class="scr">${head('용사의 탑', 'TOWER OF HEROES', p)}
        <div class="tw-wrap">
          <section class="panel tw-top nox-top"><div class="tw-art"><i></i><b class="num">${all ? 'MAX' : nx + 'F'}</b></div>
            <div class="tw-info"><h3>${all ? '용사의 탑 완전 정복' : `${nx}층 — 수문장`}</h3>
              <div class="kv"><span>추천 전투력</span><b class="num ${cp >= rec ? 'ok' : 'no'}">${big(rec)}</b></div>
              <div class="kv"><span>내 전투력</span><b class="num">${big(cp)}</b></div>
              <div class="kv"><span>첫 돌파 보상</span><b class="num">${coin} ${big(D.TOWER.gold(nx, p.bestWave))} · ${gem} ${big(D.TOWER.gems(nx))}</b></div>
              ${all ? '' : `<button class="btn btn-primary" data-act="go">${nx}층 도전 · 60초</button>`}</div></section>
          <p class="hint">${D.TOWER.floors}층까지. 층마다 수문장을 60초 안에 쓰러뜨리면 돌파합니다. 10층마다 보상 3배. 도전하는 동안 전장 사냥은 잠시 멈춥니다. (돌파 ${p.tower} / ${D.TOWER.floors})</p>
          <div class="tf-list scroll-y" data-keep="tower">${rows.join('')}</div>
        </div></div>`;
    }
    mount(html(), { go: () => app.startTower(p.tower + 1) }, (root) => {
      const list = $('.tf-list', root), nx = $('#tfNext', root);
      if (list && nx && !list.dataset.scrolled) { list.scrollTop = nx.offsetTop - list.clientHeight / 2; list.dataset.scrolled = 1; }
    });
  }
  function towerResult(f, win, r) {
    const p = app.p, more = win && f < D.TOWER.floors;
    modal(`<div class="dlg panel nox-top"><h2>${win ? `${f}층 돌파!` : `${f}층 도전 실패`}</h2>
      ${win ? `<div class="rewards"><div class="reward">${coin}<span class="num">${big(r.gold)}</span></div><div class="reward">${gem}<span class="num">${big(r.gems)}</span></div></div>`
        : `<p class="hint">시간 안에 수문장을 쓰러뜨리지 못했습니다. 추천 전투력 <b class="num">${big(D.towerRec(f))}</b> · 내 전투력 <b class="num">${big(M.combatPower(p))}</b></p>`}
      <div class="acts">${more ? `<button class="btn btn-primary" data-act="next">${f + 1}층 도전</button>` : !win ? '<button class="btn btn-primary" data-act="again">다시 도전</button>' : ''}<button class="btn btn-ghost" data-act="close">확인</button></div></div>`,
    { close: () => { closeModal(); tower(); }, next: () => { closeModal(); app.startTower(f + 1); }, again: () => { closeModal(); app.startTower(f); } });
  }

  // ───────── 상점: 골드 ↔ 보석 ─────────
  function shop() {
    const p = app.p;
    function html() {
      const sh = M.shopState(p), price = M.buyPrice(p), left = D.SHOP.buyMax - sh.buy, sell = D.SHOP.sell(p.bestWave), canSell = Math.floor(p.gems / D.SHOP.pack);
      return `<div class="scr">${head('상점', 'SHOP', p)}
        <div class="shop-wrap scroll-y" data-keep="shop">
          ${noxEye('골드와 보석을 서로 바꿉니다. 값은 최고 웨이브에 따라 오릅니다.')}
          <section class="panel shop-card"><div class="sc-ico gemi"><i></i></div><div class="sc-body">
            <h3>보석 ${D.SHOP.pack}개 구매</h3>
            <div class="kv"><span>가격</span><b class="num">${coin} ${big(price)}</b></div>
            <div class="kv"><span>오늘 남은 구매</span><b class="num">${left} / ${D.SHOP.buyMax}</b></div>
            <p class="hint">살 때마다 값이 ${Math.round((D.SHOP.buyGrow - 1) * 100)}%씩 오르고, 매일 자정에 처음 값으로 돌아갑니다.</p>
            <button class="btn btn-primary" data-act="buy" ${left > 0 && p.gold >= price ? '' : 'disabled'}>${left > 0 ? `구매 · ${coin} <span class="num">${big(price)}</span>` : '오늘은 모두 샀습니다'}</button></div></section>
          <section class="panel shop-card"><div class="sc-ico gold"><i></i></div><div class="sc-body">
            <h3>보석 ${D.SHOP.pack}개 판매</h3>
            <div class="kv"><span>받는 골드</span><b class="num">${coin} ${big(sell)}</b></div>
            <div class="row2"><button class="btn btn-ghost" data-act="sell" data-arg="1" ${canSell >= 1 ? '' : 'disabled'}>${D.SHOP.pack}개 판매</button><button class="btn btn-ghost" data-act="sell" data-arg="10" ${canSell >= 10 ? '' : 'disabled'}>${n0(D.SHOP.pack * 10)}개 판매</button></div></div></section>
        </div></div>`;
    }
    const re = () => mount(html(), {
      buy: () => { if (M.buyGems(p)) { app.save(); toast(`보석 +${D.SHOP.pack}`); re(); } else toast('골드가 부족합니다.', true); },
      sell: (n) => { const g = M.sellGems(p, +n); if (g) { app.save(); toast(`골드 +${n0(g)}`); re(); } },
    });
    re();
    let last = ''; onTick = () => { const k = (p.gold >= M.buyPrice(p)) + '|' + Math.floor(p.gems / D.SHOP.pack); if (last && k !== last) re(); last = k; };
  }

  // ───────── 업적 ─────────
  function ach() {
    const p = app.p;
    const val = (a, v) => (a.def.fmt === 'grade' ? (v > 0 ? D.GRADES[Math.min(v, D.GRADES.length - 1)].name : '없음') : big(v));
    function html() {
      const list = M.achList(p), ready = list.reduce((s2, a) => s2 + a.gems, 0);
      list.sort((a, b) => (b.ready > 0) - (a.ready > 0) || (a.next ? 0 : 1) - (b.next ? 0 : 1));
      const rows = list.map((a) => {
        const st = a.def.steps, all = a.done >= st.length, tgt = a.next ? a.next[0] : st[st.length - 1][0];
        const prog = all ? 100 : Math.min(100, (a.value / tgt) * 100);
        return `<div class="ach-row ${a.ready ? 'ready' : ''} ${all ? 'all' : ''}">
          <div class="ach-ico"><i></i><b class="num">${a.done}</b></div>
          <div class="ach-body"><div class="ach-top"><b>${a.def.name}</b><span class="hint num">${a.done} / ${st.length} 단계</span></div>
            <div class="ach-goal">${all ? '모든 단계 달성' : `${a.def.fmt === 'grade' ? `${D.GRADES[tgt].name} 등급 장비 얻기` : `${big(tgt)} ${a.def.unit}`}`}</div>
            <div class="bar"><i style="width:${prog}%"></i><span class="num">${val(a, a.value)}${all ? '' : ' / ' + val(a, tgt)}</span></div></div>
          <button class="btn ${a.ready ? 'btn-primary' : 'btn-ghost'} btn-sm" data-act="claim" data-arg="${a.def.id}" ${a.ready ? '' : 'disabled'}>${all ? '완료' : `${gem}<span class="num">${big(a.ready ? a.gems : a.next[1])}</span>${a.ready > 1 ? `<small>×${a.ready}</small>` : ''}`}</button></div>`;
      }).join('');
      return `<div class="scr">${head('업적', 'ACHIEVEMENTS', p, `<button class="btn btn-primary btn-sm all-btn" data-act="all" ${ready ? '' : 'disabled'}>모두 받기 ${ready ? `${gem}<span class="num">${big(ready)}</span>` : ''}</button>`)}
        <div class="ach-list scroll-y" data-keep="ach">${rows}</div></div>`;
    }
    const re = () => mount(html(), {
      claim: (id) => { const g = M.claimAch(p, id); if (g) { app.save(); toast(`업적 보상 · 보석 +${n0(g)}`); re(); } },
      all: () => { const g = M.claimAllAch(p); if (g) { app.save(); toast(`업적 보상 · 보석 +${n0(g)}`); re(); } },
    });
    re();
    let lastN = M.achReady(p);
    onTick = () => { const n = M.achReady(p); if (n !== lastN) { lastN = n; re(); } };
  }

  // ───────── 연구 트리 ─────────
  const RN0 = 300, RNS = 175;     // 첫 고리 반지름, 고리 간격
  function nodePos(n) {
    if (!n.br) return [0, 0];
    // 3.0: 가지 10개가 36° 간격이라 옆 노드는 픽셀이 아니라 각도(lat 1 = 7.5°)로 벌린다 → 안쪽에서도 이웃 가지와 안 겹친다
    const r = RN0 + (n.i - 1) * RNS, a = ((D.BR[n.br].angle + n.lat * 7.5) * Math.PI) / 180;
    return [Math.cos(a) * r, Math.sin(a) * r];
  }
  const TYPE_NAME = { normal: '일반 노드', enhance: '강화 노드', choice: '선택 노드', core: '핵심 노드', final: '최종 노드', era: '시대 노드' };
  const VIEW_BOX = { x0: 0, y0: 160, x1: 1080, y1: 1140 };     // 트리가 보이는 영역 (제목 아래 ~ 설명 패널 위)
  let researchView = null;                                       // 화면을 나갔다 와도 보던 위치 유지
  function research(selId) {
    const p = app.p; let sel = selId || 'a1';
    const pos = Object.fromEntries(D.RESEARCH.map((n) => [n.id, nodePos(n)]));
    const labelPos = Object.fromEntries(Object.entries(D.BR).map(([k, b]) => {
      const maxI = Math.max(...D.RESEARCH.filter((n) => n.br === k).map((n) => n.i)); const a = (b.angle * Math.PI) / 180, r = RN0 + (maxI - 1) * RNS + 140;
      return [k, [Math.cos(a) * r, Math.sin(a) * r]];
    }));
    const pts = Object.values(pos).concat(Object.values(labelPos));
    const bx0 = Math.min(...pts.map((q) => q[0])) - 110, bx1 = Math.max(...pts.map((q) => q[0])) + 110;
    const by0 = Math.min(...pts.map((q) => q[1])) - 70, by1 = Math.max(...pts.map((q) => q[1])) + 110;
    const fitS = Math.min((VIEW_BOX.x1 - VIEW_BOX.x0) / (bx1 - bx0), (VIEW_BOX.y1 - VIEW_BOX.y0) / (by1 - by0));
    const fitView = () => ({ s: fitS, x: (VIEW_BOX.x0 + VIEW_BOX.x1) / 2 - ((bx0 + bx1) / 2) * fitS, y: (VIEW_BOX.y0 + VIEW_BOX.y1) / 2 - ((by0 + by1) / 2) * fitS });
    const view = researchView || (researchView = fitView());
    const minS = fitS * 0.8, maxS = 1.6;
    function treeHtml() {
      let lines = '';
      for (const n of D.RESEARCH) for (const pid of n.parents) {
        const [x1, y1] = pos[pid], [x2, y2] = pos[n.id], on = M.lvOf(p, n.id) > 0 && M.lvOf(p, pid) > 0;
        lines += `<line x1="${x1 + 2000}" y1="${y1 + 2000}" x2="${x2 + 2000}" y2="${y2 + 2000}" stroke="${on ? D.BR[n.br].color : '#3A2D52'}" stroke-width="${on ? 6 : 4}" ${on ? '' : 'stroke-dasharray="10 10"'} />`;
      }
      const nodes = D.RESEARCH.map((n) => {
        const s = M.nodeState(p, n), [x, y] = pos[n.id], col = n.br ? D.BR[n.br].color : '#36E2D2';
        const cls = [n.type, n.id === 'core' ? 'root done' : s.state === 'done' ? 'done' : s.lv > 0 ? 'part ' + s.state : s.state, n.id === sel ? 'sel' : ''].join(' ');
        const lv = n.id === 'core' ? '' : s.lv >= n.max ? '✓' : n.max > 1 ? `${s.lv}` : '';   // 최대 레벨이면 체크
        return `<div class="rn ${cls}" style="left:${x}px;top:${y}px;--bc:${col}"><i class="sh"></i><span class="lv">${lv}</span>${n.id === 'core' ? '' : `<span class="tl">${n.name}</span>`}</div>`;
      }).join('');
      const labels = Object.entries(D.BR).map(([k, b]) => `<div class="br-label" style="left:${labelPos[k][0]}px;top:${labelPos[k][1]}px;color:${b.color}">${b.name}</div>`).join('');
      return `<svg>${lines}</svg>${labels}${nodes}`;
    }
    function sideHtml() {
      const n = D.RNODE[sel], s = M.nodeState(p, n), col = n.br ? D.BR[n.br].color : '#36E2D2';
      const parents = n.parents.map((id) => D.RNODE[id]);
      const conds = [];
      if (parents.length) conds.push([s.parentOk, `선행: ${parents.map((q) => q.name).join(' 또는 ')}`]);
      if (n.req) conds.push([s.reqOk, `최고 웨이브 ${n0(n.req)} 도달 (현재 ${n0(p.bestWave)})`]);
      if (n.excl) conds.push([!s.exclBlocked, `「${D.RNODE[n.excl].name}」와 함께 고를 수 없음`]);
      if (n.capW && !s.maxed) conds.push([s.capOk, `최고 웨이브 ${n.capW}마다 최대 레벨 +1 (지금 Lv ${n0(s.cap)}까지)`]);
      let btn;
      if (n.id === 'core') btn = '<button class="btn btn-primary" disabled>연구 완료</button>';
      else if (s.maxed) btn = '<button class="btn btn-primary" disabled>최대 레벨</button>';
      else if (n.max > 1) {
        const ok = s.state === 'ready';
        btn = holdBtns('rbuy', [1, 100, 'max'], ok, ok ? M.affordN(p, n.id) : 0);
      } else btn = `<button class="btn btn-primary" data-hold="rbuy" data-arg="1" data-repeat="0" ${s.state === 'ready' ? '' : 'disabled'}>연구하기</button>`;
      const cost = s.maxed || n.id === 'core' ? '' : `<div class="cost ${p.gold >= s.cost ? '' : 'no'}">${coin}<span class="num">${big(s.cost)}</span></div>`;
      return `<div class="tp" style="--bc:${col}"><i></i>${n.br ? D.BR[n.br].name : 'NOX'} · ${TYPE_NAME[n.type]}${n.max > 1 ? ` · Lv <b class="num" style="color:var(--text)">${s.lv}</b> / ${n.max}` : ''}</div>
        <h2>${n.name}</h2>
        <div class="desc">${n.desc}${n.max > 1 ? '<div class="hint">레벨마다 효과가 쌓입니다.</div>' : ''}</div>
        <div class="cond">${conds.map(([ok, t]) => `<div><span class="${ok ? 'o' : 'x'}">${ok ? '●' : '○'}</span>${t}</div>`).join('')}</div>
        <div class="buy">${cost}${btn}</div>
        ${n.max > 1 && !s.maxed ? '<p class="hint hold-hint">버튼을 꾹 누르고 있으면 빠르게 계속 올립니다.</p>' : ''}`;
    }
    const root = mount(`<div class="scr">
      <div class="tree-view" id="tv"><div class="tree" id="tree"></div></div>
      ${head('NOX 연구', 'RESEARCH TREE', p)}
      <div class="legend"><span><i style="border:3px solid var(--primary)"></i>연구 가능</span><span><i style="background:#B49CFF"></i>완료</span><span><i style="border:3px solid var(--frame)"></i>잠김</span><span style="color:var(--secondary)">⬢ 시대 노드</span></div>
      <div class="zoom"><button data-act="zin" aria-label="확대">+</button><button data-act="zout" aria-label="축소">−</button><button class="fit" data-act="zfit">전체</button></div>
      <aside class="rside panel nox-top" id="side"></aside>
    </div>`, {
      zin: () => zoomAt(1.25), zout: () => zoomAt(1 / 1.25), zfit: () => { Object.assign(view, fitView()); apply(); },
    }, (root) => {
      const tv = $('#tv', root);
      // 손가락 하나: 끌어서 이동 · 두 손가락: 벌리고 좁혀 확대·축소 · 짧게 누르기: 노드 선택
      const ptrs = new Map(); let g = null, moved = false;
      const local = (cx, cy) => { const r = tv.getBoundingClientRect(), k = app.scale(); return [(cx - r.left) / k, (cy - r.top) / k]; };
      const centre = () => { const a = [...ptrs.values()]; const cx = a.reduce((s, q) => s + q[0], 0) / a.length, cy = a.reduce((s, q) => s + q[1], 0) / a.length; return [cx, cy, a.length > 1 ? Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) : 0]; };
      const begin = () => { const [cx, cy, d] = centre(); g = { cx, cy, d, x: view.x, y: view.y, s: view.s }; };
      const down = (e) => { if (e.button > 0) return; tv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, local(e.clientX, e.clientY)); if (ptrs.size === 1) moved = false; begin(); };
      const move = (e) => {
        if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, local(e.clientX, e.clientY));
        const [cx, cy, d] = centre();
        if (Math.hypot(cx - g.cx, cy - g.cy) > 12 || (g.d && Math.abs(d - g.d) > 12)) moved = true;
        if (!moved) return;
        const ns = g.d && d ? Math.min(maxS, Math.max(minS, (g.s * d) / g.d)) : g.s;
        view.x = cx - ((g.cx - g.x) / g.s) * ns; view.y = cy - ((g.cy - g.y) / g.s) * ns; view.s = ns; apply();
      };
      const up = (e) => {
        if (!ptrs.has(e.pointerId)) return;
        const pt = ptrs.get(e.pointerId); ptrs.delete(e.pointerId);
        if (!moved && !ptrs.size && e.type === 'pointerup') tap(pt[0], pt[1]);
        if (ptrs.size) begin();
      };
      tv.addEventListener('pointerdown', down); tv.addEventListener('pointermove', move);
      tv.addEventListener('pointerup', up); tv.addEventListener('pointercancel', up);
      tv.addEventListener('wheel', (e) => { e.preventDefault(); const [mx, my] = local(e.clientX, e.clientY); zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, mx, my); }, { passive: false });
      const key = (e) => { if (e.key === 'r' || e.key === 'R') { Object.assign(view, fitView()); apply(); } };
      window.addEventListener('keydown', key);
      return () => window.removeEventListener('keydown', key);
    });
    function apply() { $('#tree', screenEl).style.transform = `translate(${view.x}px,${view.y}px) scale(${view.s})`; }
    function zoomAt(f, mx = 540, my = (VIEW_BOX.y0 + VIEW_BOX.y1) / 2) {
      const ns = Math.min(maxS, Math.max(minS, view.s * f));
      view.x = mx - ((mx - view.x) * ns) / view.s; view.y = my - ((my - view.y) * ns) / view.s; view.s = ns; apply();
    }
    // 누른 곳에서 가장 가까운 노드를 고른다 (손가락이 노드보다 커도 잘 잡히게)
    function tap(x, y) {
      const tx = (x - view.x) / view.s, ty = (y - view.y) / view.s;
      let best = null, bd = Infinity;
      for (const n of D.RESEARCH) { const [nx, ny] = pos[n.id]; const d = Math.hypot(nx - tx, ny - ty); if (d < bd) { bd = d; best = n; } }
      if (best && bd * view.s < Math.max(70, 60 * view.s)) { sel = best.id; refresh(); }
    }
    HOLD.fns.rbuy = {
      begin: () => ({ id: sel, lv0: M.lvOf(p, sel) }),
      step: (k, h) => { const n = D.RNODE[h.id], got = M.unlockN(p, h.id, k === 'max' ? Infinity : +k); if (got) { if (n.eff.era) toast(pick(D.NOX.era)); app.save(); if (screenEl.contains(root)) refresh(); } return got; },
      end: (h) => { if (!h.got) return; const n = D.RNODE[h.id]; app.refreshBattle(); cpPop(); toast(`연구 완료: ${n.name}${n.max > 1 ? ` Lv.${h.lv0} → ${M.lvOf(p, h.id)}` : ''}`); },
    };
    function refresh() { apply(); $('#tree', root).innerHTML = treeHtml(); $('#side', root).innerHTML = sideHtml(); $('.wallet', root).outerHTML = wallet(p); }
    refresh();
  }

  // ───────── 부하 편성 ─────────
  function formation() {
    const p = app.p; let sel = 0;
    const st = () => app.stats();
    const MAX_SLOTS = 5;
    const sprite = (id, back, size = 64) => `<div class="${size === 96 ? 'spr96' : 'spr'} pix" style="background-image:url(${ART}sprites/minions/${id}_idle${back ? '_back' : ''}.png)"></div>`;
    const circle = `<svg class="circle" viewBox="0 0 560 150" aria-hidden="true"><defs><radialGradient id="fl"><stop offset="0" stop-color="#7B4DFF" stop-opacity=".45"/><stop offset="1" stop-color="#7B4DFF" stop-opacity="0"/></radialGradient></defs><ellipse cx="280" cy="75" rx="270" ry="70" fill="url(#fl)"/><g fill="none" stroke="#7B4DFF" stroke-opacity=".7"><ellipse cx="280" cy="75" rx="230" ry="56" stroke-width="2"/><ellipse cx="280" cy="75" rx="200" ry="47" stroke-width="1" stroke-dasharray="6 8"/><ellipse cx="280" cy="75" rx="120" ry="28" stroke-width="2"/><path d="M280 19 L478 92 L82 92 Z M280 131 L478 58 L82 58 Z" stroke-width="1.2" stroke-opacity=".5"/></g></svg>`;
    function html() {
      const s = st(), m = D.MINIONS[sel], un = s.minions.includes(m.id), inF = p.formation.indexOf(m.id);
      const node = D.RNODE[m.node];
      const rows = D.MINIONS.map((x, i) => {
        const u = s.minions.includes(x.id), f = p.formation.indexOf(x.id);
        return `<button class="frow ${i === sel ? 'sel' : ''} ${u ? '' : 'locked'}" data-act="pick" data-arg="${i}"><div class="slot">${sprite(x.id, false)}</div><div class="nm">${u ? x.name : '???'}</div>
          <div class="state">${f >= 0 ? `<span class="sq"><i>${f + 1}</i></span>편성` : u ? '대기' : '잠김'}</div></button>`;
      }).join('');
      const ratio = (r) => r + s.minionRatio;
      const stat = (lb, r, v) => `<div class="stat"><span class="lb">${lb}</span><div class="sbar"><i style="width:${Math.min(100, ratio(r) * 100)}%"></i></div><span class="pct num">${Math.round(ratio(r) * 100)}%</span><b class="val num">${big(v)}</b></div>`;
      const slots = Array.from({ length: MAX_SLOTS }, (_, i) => {
        if (i >= s.minionSlots) return `<div class="fslot lockd"><small>${i === 3 ? '군단 확장 I<br>W200' : '군단 확장 II<br>W800'}</small></div>`;
        const id = p.formation[i];
        return id ? `<button class="fslot" data-act="unslot" data-arg="${i}" aria-label="편성 해제"><span class="ix num">${i + 1}</span>${sprite(id, true, 96)}</button>` : `<div class="fslot empty"><span class="ix num">${i + 1}</span></div>`;
      }).join('');
      let btn;
      if (!un) btn = `<button class="btn btn-primary" disabled>잠김</button>`;
      else if (inF >= 0) btn = `<button class="btn btn-ghost" data-act="toggle">편성 해제</button>`;
      else btn = `<button class="btn btn-primary" data-act="toggle" ${p.formation.length >= s.minionSlots ? 'disabled' : ''}>${p.formation.length >= s.minionSlots ? '슬롯 가득' : '편성하기'}</button>`;
      return `<div class="scr">
        ${head('부하 편성', 'MINION FORMATION', p, `<div class="chip"><span>해금</span><b class="num">${s.minions.length} / 7</b></div>`)}
        <div class="f-nox">${noxEye(un ? m.nox : '해금 조건을 충족하면 계약할 수 있습니다.')}</div>
        <div class="hero-art ${un ? '' : 'locked'}">${circle}<img src="${ART}illustration/minions/${m.id}.png" alt=""></div>
        <div class="nameplate"><div class="ep"><span class="lat">${m.ep.split(' · ')[0]}</span>${m.ep.split(' · ')[1] || ''}</div><h1>${un ? m.name : '봉인된 부하'}</h1></div>
        <nav class="f-list">${rows}</nav>
        <aside class="f-info panel nox-top scroll-y" data-keep="finfo">
          <div class="tags"><span class="tag">${m.role}</span>${m.tags.map((t) => `<span class="tag">${t}</span>`).join('')}<span class="tag">${m.range}</span></div>
          <p class="lore">${un ? m.lore : '아직 계약하지 않은 부하입니다. NOX 연구 트리에서 해금하십시오.'}</p>
          <div class="sec"><h4>해금 연구</h4><div style="font-size:30px;color:${un ? 'var(--text)' : 'var(--muted)'}">◆ ${D.BR[node.br].name} › ${node.name}${node.req ? ` · W${node.req}` : ''}${node.br === 'tech' ? ' · 시대 3' : ''} ${un ? '— 해금됨' : ''}</div></div>
          <div class="sec"><h4>마왕 능력 연동 — 부하는 따로 강화하지 않습니다</h4>${stat('공격력', m.atk, s.atk * ratio(m.atk))}${stat('체력', m.hp, s.hp * ratio(m.hp))}
            <div class="stat"><span class="lb">공격 속도</span><div></div><span></span><b class="val num">${(m.aspd * (1 + s.minionAspd)).toFixed(2)}/초</b></div></div>
          <div class="sec"><h4>기술</h4>${m.skills.map(([nm, cd, d, pas]) => `<div class="skill"><div class="sk-ico ${pas ? 'passive' : ''}"><div></div></div><div><b>${nm}</b><span class="cd">${cd}</span><p>${d}</p></div></div>`).join('')}</div>
        </aside>
        <footer class="f-foot"><div class="lbl">편성 슬롯<b class="num">${p.formation.length} / ${s.minionSlots}</b> <span class="hint">· 슬롯을 누르면 해제</span></div><div class="slots">${slots}</div>${btn}</footer></div>`;
    }
    const handlers = {
      pick: (i) => { sel = +i; re(); },
      toggle: () => { const id = D.MINIONS[sel].id; const f = p.formation.slice(); const i = f.indexOf(id); if (i >= 0) f.splice(i, 1); else f.push(id); M.setFormation(p, f); commit(); re(); },
      unslot: (i) => { const f = p.formation.slice(); f.splice(+i, 1); M.setFormation(p, f); commit(); re(); },
    };
    const re = () => mount(html(), handlers, () => { const k = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { sel = (sel + 1) % 7; re(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { sel = (sel + 6) % 7; re(); } else if (e.key === 'Enter' && app.stats().minions.includes(D.MINIONS[sel].id)) handlers.toggle(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); });
    re();
  }

  // ───────── 장비 ─────────
  const STAT_NAME = { atk: '공격력', hp: '체력', aspdPct: '공격 속도', dr: '받는 피해 감소', crit: '치명타 확률', hpPct: '최대 체력', dodge: '회피', dotPct: '지속 피해', minionRatio: '부하 비율', critDmg: '치명타 피해', goldPct: '골드 획득', noxDmg: 'NOX 피해', gemPct: '보석 획득' };
  const statTxt = (k, v) => (k === 'atk' || k === 'hp' ? '+' + big(v) : '+' + pct(v));
  // 이 장비를 끼면 전투력이 얼마나 바뀌나
  function cpDelta(p, key) {
    const it = p.items[key], cur = p.equip[it.slot];
    if (cur === key) return 0;
    const before = M.combatPower(p); p.equip[it.slot] = key; const after = M.combatPower(p);
    if (cur) p.equip[it.slot] = cur; else delete p.equip[it.slot];
    return after - before;
  }
  function equip() {
    const p = app.p; let slot = 'weapon', selKey = p.equip.weapon || null;
    const DOLL = { weapon: [0, 0], helm: [0, 144], armor: [0, 288], gloves: [0, 432], boots: [888, 0], necklace: [888, 144], ring: [888, 288], module: [888, 432] };
    function html() {
      const s = app.stats();
      const doll = D.SLOTS.map((sl) => {
        const [x, y] = DOLL[sl.id], key = p.equip[sl.id], it = key && p.items[key], lockd = sl.era && p.era < sl.era;
        return `<button class="eslot ${it ? 'grade-' + it.g : ''} ${slot === sl.id ? 'sel' : ''} ${lockd ? 'lockd' : ''}" style="left:${x}px;top:${y}px" data-act="slot" data-arg="${sl.id}"><img src="${iconSrc(sl.id)}" alt="" style="${it ? '' : 'opacity:.35'}"><span>${lockd ? '시대 2' : sl.name}</span>${it && it.lv ? `<span class="elv">+${it.lv}</span>` : ''}</button>`;
      }).join('');
      const list = Object.entries(p.items).filter(([, it]) => it.slot === slot).sort((a, b) => b[1].g - a[1].g || b[1].era - a[1].era || b[1].lv - a[1].lv);
      const inv = list.map(([k, it]) => {
        const better = p.equip[slot] !== k && cpDelta(p, k) > 0;
        return `<button class="icell grade-${it.g} ${p.equip[slot] === k ? 'on' : ''} ${k === selKey ? 'sel' : ''}" data-act="item" data-arg="${k}"><img src="${iconSrc(it.slot)}" alt=""><span class="era">시대${it.era}</span>${it.lv ? `<span class="elv">+${it.lv}</span>` : ''}${it.n ? `<span class="cnt num">×${it.n + 1}</span>` : ''}${better ? '<span class="better">▲</span>' : ''}<span class="pips">${'<i></i>'.repeat(Math.min(6, it.g))}</span></button>`;
      }).join('');
      const tabs = D.SLOTS.map((sl) => `<button class="tab ${slot === sl.id ? 'on' : ''}" data-act="slot" data-arg="${sl.id}">${sl.name} <span class="num muted">${Object.values(p.items).filter((it) => it.slot === sl.id).length}</span></button>`).join('');
      let detail = `<div class="empty-note">아이템을 고르십시오.<br>장비는 <b>소환</b>과 <b>합성</b>으로 얻습니다.</div>`;
      const it = selKey && p.items[selKey];
      if (it) {
        const g = gradeOf(it.g), stt = M.itemStats(it, s.equipPctRaw || 0), curKey = p.equip[it.slot], cur = curKey && curKey !== selKey ? M.itemStats(p.items[curKey], s.equipPctRaw || 0) : null;
        const lines = Object.entries(stt).map(([k, v]) => { let cmp = ''; if (cur) { const dv = v - (cur[k] || 0); cmp = ` <span class="${dv >= 0 ? 'cmp-up' : 'cmp-dn'} num">${dv >= 0 ? '▲' : '▼'}${k === 'atk' || k === 'hp' ? big(Math.abs(dv)) : pct(Math.abs(dv))}</span>`; } return `<div class="kv"><span>${STAT_NAME[k]}</span><b class="num">${statTxt(k, v)}${cmp}</b></div>`; }).join('');
        const ec = D.enhanceCost(it), on = curKey === selKey, lockd = it.slot === 'module' && p.era < 2, dcp = on ? 0 : cpDelta(p, selKey);
        const cpLine = on ? '<span class="cmp-up">장착 중</span>' : `장착하면 전투력 <b class="num ${dcp >= 0 ? 'cmp-up' : 'cmp-dn'}">${dcp >= 0 ? '▲' : '▼'} ${n0(Math.abs(dcp))}</b>`;
        detail = `<div class="head"><div class="big grade-${it.g}"><img src="${iconSrc(it.slot)}" alt=""></div>
          <div><div class="gname grade-${it.g}">${g.name} · ${D.SLOT[it.slot].name} · 시대 ${it.era}</div><h2 class="grade-${it.g}">${M.itemName(it)}${it.lv ? ` +${it.lv}` : ''}</h2>
          <div class="hint">강화 <b class="num" style="color:var(--text)">${it.lv}/${D.ENHANCE_MAX}</b>${it.n ? ` · 여분 <b class="num" style="color:var(--text)">${it.n}</b>개 (합성 재료)` : ''} · ${cpLine}</div></div></div>
          <div class="lines">${lines}</div>
          <div class="enh"><span class="ec ${p.shards >= ec ? '' : 'no'}">강화 ${shard}<span class="num">${it.lv >= D.ENHANCE_MAX ? '최대' : n0(ec)}</span></span>${it.lv >= D.ENHANCE_MAX ? '<span class="hint">최대 강화</span>' : holdBtns('enh', [1, 10, 'max'], p.shards >= ec, M.enhanceAfford(p, selKey))}</div>
          <div class="acts">
            ${on ? '<button class="btn btn-ghost" data-act="unequip">장착 해제</button>' : `<button class="btn btn-primary" data-act="equipIt" ${lockd ? 'disabled' : ''}>${lockd ? '시대 2에 해금' : '장착하기'}</button>`}
          </div>`;
      }
      const sum = [['공격력', big(s.atk)], ['체력', big(s.hp)], ['공격 속도', s.aspd.toFixed(2) + '/초'], ['치명타', pct(s.crit)], ['치명 피해', pct(s.critDmg, 0)], ['피해 감소', pct(s.dr)]];
      const canSyn = D.SYNTH.need.some((k, g2) => M.spareOf(p, g2) >= k);
      return `<div class="scr">
        ${head('장비', 'EQUIPMENT', p, `<div class="chip">${shard}<b class="num">${n0(p.shards)}</b></div><button class="btn btn-ghost btn-sm" data-act="auto">자동 장착</button><button class="btn btn-ghost btn-sm ${canSyn ? 'glow' : ''}" data-act="synth">합성${canSyn ? ' ●' : ''}</button>`)}
        <div class="eq-doll"><div class="circle2"></div><div class="ov" style="background-image:url(${ART}sprites/overlord_chibi_idle.png)"></div>${doll}</div>
        <div class="eq-stats panel">${sum.map(([a, b]) => `<div><span>${a}</span><b class="num">${b}</b></div>`).join('')}</div>
        <section class="inv panel"><div class="tabs scroll-x" data-keep="etabs">${tabs}</div><div class="inv-grid scroll-y" data-keep="egrid-${slot}">${inv || '<div class="empty-note" style="grid-column:1/-1">이 부위의 장비가 없습니다.</div>'}</div></section>
        <aside class="idetail panel nox-top grade-${it ? it.g : 0}">${detail}</aside></div>`;
    }
    const handlers = {
      slot: (id) => { slot = id; selKey = p.equip[id] || Object.keys(p.items).find((k) => p.items[k].slot === id) || null; re(); },
      item: (k) => { selKey = k; re(); },
      equipIt: () => { M.equipItem(p, selKey); commit(); re(); },
      unequip: () => { M.unequipSlot(p, p.items[selKey].slot); commit(); re(); },
      enhance: () => { if (M.enhance(p, selKey)) { commit(); re(); } },
      auto: () => { const ch = M.autoEquip(p); commit(); toast(ch.length ? `전투력이 오르는 장비로 바꿨습니다: ${ch.map((s2) => D.SLOT[s2].name).join(', ')}` : '이미 가장 강한 장비를 끼고 있습니다.'); selKey = p.equip[slot] || selKey; re(); },
      synth: () => synthModal(re),
    };
    HOLD.fns.enh = {
      begin: () => ({ key: selKey, lv0: p.items[selKey] ? p.items[selKey].lv : 0 }),
      step: (k, h) => { const got = M.enhanceN(p, h.key, k === 'max' ? Infinity : +k); if (got) { app.save(); if (screenEl.querySelector('.idetail')) re(); } return got; },
      end: (h) => { if (!h.got) return; commit(); toast(`강화 +${h.lv0} → +${p.items[h.key].lv}`); if (screenEl.querySelector('.idetail')) re(); },
    };
    const re = () => mount(html(), handlers);
    re();
  }

  // 장비 합성 창
  function synthModal(after) {
    const p = app.p, NEED = D.SYNTH.need;
    const rows = NEED.map((k, g) => {
      const have = M.spareOf(p, g), ok = have >= k;
      return `<div class="syn-row">
        <div class="info"><b><span class="gname grade-${g}">${gradeOf(g).name}</span> <span class="muted">${k}개 →</span> <span class="gname grade-${g + 1}">${gradeOf(g + 1).name}</span></b>
          <div class="sbar"><i style="width:${Math.min(100, (have / k) * 100)}%;background:var(--g${g + 1})"></i></div><small class="num">여분 ${n0(have)}개${ok ? ` · ${Math.floor(have / k)}번 합성 가능` : ''}</small></div>
        <button class="btn btn-ghost btn-sm" data-act="one" data-arg="${g}" ${ok ? '' : 'disabled'}>1번</button>
        <button class="btn btn-ghost btn-sm" data-act="all" data-arg="${g}" ${ok ? '' : 'disabled'}>모두</button>
        <button class="btn btn-ghost btn-sm" data-act="dis" data-arg="${g}" ${have ? '' : 'disabled'}>분해</button></div>`;
    }).join('');
    const anyOk = NEED.some((k, g) => M.spareOf(p, g) >= k);
    const done = (res) => {
      closeModal(); if (!res.length) return;
      gained(); after();
      const best = Math.max(...res.map((r) => r.g));
      showCards(res, best >= 5 ? '신화 등급 합성 성공. 압도적입니다, 마왕님.' : best >= 4 ? '전설 등급을 만들어 냈습니다.' : `${res.length}번 합성했습니다.`, after);
    };
    modal(`<div class="dlg panel nox-top"><h2>장비 합성</h2>
      <p class="hint">같은 장비를 또 얻으면 <b>여분</b>으로 쌓입니다. 같은 등급 여분을 모아 한 등급 위 장비를 만듭니다 (부위는 무작위, 시대는 재료 중 가장 높은 시대). 쓰지 않을 여분은 <b>분해</b>해서 강화 조각으로 바꿀 수 있습니다.</p>
      <div class="syn-list">${rows}</div>
      <div class="acts"><button class="btn btn-primary" data-act="chain" ${anyOk ? '' : 'disabled'}>신화까지 한 번에 합성</button><button class="btn btn-ghost" data-act="close">닫기</button></div></div>`, {
      close: () => closeModal(),
      one: (g) => done([M.synth(p, +g)].filter(Boolean)),
      all: (g) => done(M.synthAll(p, +g)),
      chain: () => done(M.synthAll(p, 0, NEED.length - 1)),
      dis: (g) => {
        const n = M.spareOf(p, +g), gain = n * D.DUP_SHARDS[+g];
        modal(`<div class="dlg panel"><h2>분해할까요?</h2><p class="muted" style="font-size:30px;line-height:1.5"><span class="gname grade-${g}">${gradeOf(+g).name}</span> 여분 <b class="num">${n0(n)}</b>개를 강화 조각 <b class="num">${n0(gain)}</b>개로 바꿉니다. 가지고 있는 장비(1개째)와 장착한 장비는 그대로 남습니다.</p>
          <div class="acts"><button class="btn btn-danger" data-act="yes">분해하기</button><button class="btn btn-ghost" data-act="no">취소</button></div></div>`,
        { no: () => synthModal(after), close: () => synthModal(after), yes: () => { const r = M.dismantle(p, +g); app.save(); toast(`강화 조각 +${n0(r.gain)}`); after(); synthModal(after); } });
      },
    });
  }

  // ───────── 소환 (가챠) ─────────
  // 자동 소환: 화면에 있는 동안 0.4초마다 (보석이 넉넉하면 100회, 아니면 10회). 보석이 모자라거나 멈춤 조건 등급이 나오면 멈춘다.
  const STOP_AT = [null, 3, 4, 5, 6];   // 없음 · 유니크↑ · 전설↑ · 신화↑ · 초월
  function gacha(tab = 'equip') {
    const p = app.p; let auto = null;   // { tab, n, best, fresh, timer }
    const stopName = () => { const g = STOP_AT[p.settings.gachaStop || 0]; return g == null ? '멈춤 조건 없음' : `${D.GRADES[g].name} 이상 나오면 멈춤`; };
    function stopAuto(msg) {
      if (!auto) return; clearInterval(auto.timer); const a = auto; auto = null;
      if (a.n) { if (a.tab === 'equip') gained(); else { M.afterFam(p); commit(); } }
      if (screenEl.querySelector('.g-banner')) { re(); if (msg) toast(msg); }
    }
    function autoStep() {
      if (!auto) return;
      if (!screenEl.querySelector('.g-banner')) { stopAuto(); return; }
      const n = p.gems >= D.GACHA.cost100 ? 100 : p.gems >= D.GACHA.cost10 ? 10 : 0;
      if (!n) { stopAuto(`보석이 모자라 자동 소환을 멈췄습니다. (${n0(auto.n)}회)`); return; }
      const res = M.pull(p, auto.tab, n); auto.n += n;
      for (const r of res) { if (r.g > auto.best) auto.best = r.g; if (!r.dup) auto.fresh++; }
      if (auto.tab === 'equip') M.afterGain(p); else M.afterFam(p);
      app.save();
      const g = STOP_AT[p.settings.gachaStop || 0], hit = g != null && res.some((r) => r.g >= g);
      if (hit) { const top = res.filter((r) => r.g >= g); stopAuto(); showCards(top, `${D.GRADES[Math.max(...top.map((r) => r.g))].name} 등급이 나와 자동 소환을 멈췄습니다.`, re); return; }
      re();
    }
    function html() {
      const b = p.gacha[tab], lv = Math.min(D.GACHA.maxLevel, b.lv);
      const show = tab === 'equip' ? D.SLOTS.slice(0, 8).map((s, i) => `<div class="grade-${[1, 2, 4, 3, 5, 2, 1, 6][i]}"><img src="${iconSrc(s.id)}" alt=""></div>`).join('') + `<div class="grade-4"><img src="${iconSrc('weapon')}" alt=""></div>`
        : D.FAMILIARS.slice(0, 9).map((f, i) => `<div class="grade-${[1, 2, 4, 3, 5, 2, 1, 6, 3][i]}">${spr2(famSrc(f.id))}</div>`).join('');
      const rates = D.RATES.map((row, i) => `<tr class="${i + 1 === lv ? 'cur' : ''}"><td>Lv.${i + 1}</td>${row.map((v) => `<td class="num ${v ? '' : 'z'}">${v ? v + '%' : '–'}</td>`).join('')}</tr>`).join('');
      return `<div class="scr">
        ${head('소환', 'SUMMON', p, `<button class="tab ${tab === 'equip' ? 'on' : ''}" data-act="tab" data-arg="equip">장비 소환</button><button class="tab ${tab === 'fam' ? 'on' : ''}" data-act="tab" data-arg="fam">사역마 소환</button>`)}
        <section class="g-banner panel ${auto ? 'running' : ''}"><div class="bg"></div>
          <div class="k">${tab === 'equip' ? 'ARMORY OF THE ABYSS' : 'CONTRACT OF FAMILIARS'}</div>
          <h2>${tab === 'equip' ? '심연의 무기고' : '사역마 계약'}</h2>
          <p>${tab === 'equip' ? `현재 시대(${p.era}) 이하의 장비가 나옵니다. 같은 장비는 여분이 되어 합성 재료로 쓰입니다.${p.settings.autoEquip !== false ? ' 더 강한 장비는 자동으로 장착합니다.' : ''}` : '현재 시대의 사역마가 나옵니다. 같은 사역마는 경험치가 되어 레벨이 오릅니다.'}</p>
          <div class="g-show">${show}</div>
          <div class="g-lv"><div class="top"><span class="muted">소환 레벨</span><b class="num">Lv.${lv}${lv >= D.GACHA.maxLevel ? ' MAX' : ''}</b></div>
            <div class="bar"><i style="width:${lv >= D.GACHA.maxLevel ? 100 : Math.min(100, (b.count / D.GACHA.need(lv)) * 100)}%"></i></div>
            <div class="hint">${lv >= D.GACHA.maxLevel ? '최고 레벨' : `다음 레벨까지 <b class="num">${n0(D.GACHA.need(lv) - b.count)}</b>회 · 레벨이 오르면 높은 등급 확률이 늘어납니다.`} · 누적 <span class="num">${n0(b.total)}</span>회</div></div>
          <div class="g-acts">
            <button class="btn btn-ghost" data-act="pull" data-arg="1" ${p.gems < D.GACHA.cost1 || auto ? 'disabled' : ''}>1회 소환<small>${gem}<span class="num">${D.GACHA.cost1}</span></small></button>
            <button class="btn btn-primary" data-act="pull" data-arg="10" ${p.gems < D.GACHA.cost10 || auto ? 'disabled' : ''}>10회 소환<small>${gem}<span class="num">${n0(D.GACHA.cost10)}</span></small></button>
            <button class="btn btn-primary" data-act="pull" data-arg="100" ${p.gems < D.GACHA.cost100 || auto ? 'disabled' : ''}>100회 소환<small>${gem}<span class="num">${n0(D.GACHA.cost100)}</span></small></button>
            <button class="btn ${auto ? 'btn-danger' : 'btn-ghost'} g-auto" data-act="auto" ${!auto && p.gems < D.GACHA.cost10 ? 'disabled' : ''}>${auto ? `자동 중지<small><span class="num">${n0(auto.n)}</span>회</small>` : '자동 소환<small>10·100회씩</small>'}</button>
          </div>
          <button class="g-stop chip" data-act="stopc">${stopName()}</button>
          ${auto ? `<div class="g-run"><b>자동 소환 중</b> · <span class="num">${n0(auto.n)}</span>회 · 신규 <span class="num">${auto.fresh}</span> · 최고 <span class="gname grade-${auto.best}">${D.GRADES[auto.best].name}</span></div>` : ''}
        </section>
        <aside class="g-rates panel scroll-y"><h3 class="hint">등급별 확률 (소환 레벨별) · 공개된 그대로 적용</h3>
          <table><thead><tr><th>레벨</th>${D.GRADES.map((g) => `<th style="color:${g.color}">${g.name}</th>`).join('')}</tr></thead><tbody>${rates}</tbody></table></aside>
      </div>`;
    }
    const handlers = {
      tab: (t) => { if (auto) stopAuto(); tab = t; re(); },
      auto: () => { if (auto) { stopAuto(`자동 소환을 멈췄습니다. (${n0(auto.n)}회)`); return; } auto = { tab, n: 0, best: 0, fresh: 0, timer: setInterval(autoStep, D.GACHA.autoEvery * 1000) }; autoStep(); },
      stopc: () => { p.settings.gachaStop = ((p.settings.gachaStop || 0) + 1) % STOP_AT.length; app.save(); re(); },
      pull: (n) => {
        const res = M.pull(p, tab, +n); if (!res) { toast('보석이 부족합니다.', true); return; }
        if (tab === 'equip') gained();
        else { if (!M.afterFam(p) && !p.famEquip.length) { const k = Object.keys(p.familiars)[0]; if (k) M.toggleFamiliar(p, k); } commit(); }
        re();
        const best = Math.max(...res.map((r) => r.g));
        showCards(res, best >= 4 ? '고등급 반응 감지. 훌륭합니다, 마왕님.' : best >= 2 ? '쓸 만한 결과입니다.' : '연산 결과를 정리했습니다.', re);
      },
    };
    const re = () => mount(html(), handlers);
    re();
  }

  // ───────── 사역마 ─────────
  function familiar() {
    const p = app.p; let selKey = p.famEquip[0] || Object.keys(p.familiars)[0] || null;
    function html() {
      const s = app.stats();
      const keys = Object.keys(p.familiars).sort((a, b) => p.familiars[b].g - p.familiars[a].g || p.familiars[b].lv - p.familiars[a].lv);
      const eq = Array.from({ length: Math.max(2, s.famSlots) }, (_, i) => {
        if (i >= s.famSlots) return `<div class="fcell" style="opacity:.5"><small class="hint" style="text-align:center;font-size:20px">이중 계약<br>연구 필요</small></div>`;
        const k = p.famEquip[i], f = k && p.familiars[k];
        return f ? `<button class="fcell grade-${f.g}" data-act="sel" data-arg="${k}">${spr2(famSrc(f.id))}<span class="flv num">Lv${f.lv}</span></button>` : '<div class="fcell"><span class="muted" style="font-size:56px">+</span></div>';
      }).join('');
      const grid = keys.map((k) => { const f = p.familiars[k]; return `<button class="fcell grade-${f.g} ${p.famEquip.includes(k) ? 'on' : ''} ${k === selKey ? 'sel' : ''}" data-act="sel" data-arg="${k}">${spr2(famSrc(f.id))}<span class="flv num">Lv${f.lv}</span></button>`; }).join('');
      const owned = new Set(keys.map((k) => p.familiars[k].id));
      let det = '<div class="empty-note">사역마가 없습니다.<br><b>소환</b>에서 사역마와 계약하십시오.</div>';
      const f = selKey && p.familiars[selKey];
      if (f) {
        const def = D.FAMILIAR[f.id], g = gradeOf(f.g), pow = D.famPower(f) * (1 + (s.famPctRaw || 0)), maxLv = D.famMaxLv(f.g), on = p.famEquip.includes(selKey);
        det = `<div class="head"><div class="big grade-${f.g}">${spr2(famSrc(f.id), 'big')}</div><div><div class="gname grade-${f.g}">${g.name} · ${def.role} · 시대 ${def.era}</div><h2 class="grade-${f.g}">${def.name}</h2></div></div>
          <div class="desc">${def.desc}</div>
          <div class="kv"><span>등급·레벨 배율</span><b class="num">×${pow.toFixed(2)}</b></div>
          <div class="kv"><span>레벨</span><b class="num">${f.lv} / ${maxLv}</b></div>
          <div class="kv"><span>보유 효과 (장착하지 않아도)</span><b class="num">${posTxt(M.dexPos('f:' + f.id + ':' + f.g))}</b></div>
          <div><div class="sbar"><i style="width:${f.lv >= maxLv ? 100 : (f.exp / D.famExpNeed(f.lv)) * 100}%;background:var(--secondary)"></i></div><div class="hint" style="margin-top:8px">${f.lv >= maxLv ? '최대 레벨' : `경험치 ${f.exp} / ${D.famExpNeed(f.lv)} · 같은 사역마를 또 뽑으면 경험치가 됩니다.`}</div></div>
          <div class="acts">${on ? '<button class="btn btn-ghost" data-act="toggle">장착 해제</button>' : '<button class="btn btn-primary" data-act="toggle">장착하기</button>'}</div>`;
      }
      return `<div class="scr">${head('사역마', 'FAMILIARS', p, `<div class="chip"><span>종류</span><b class="num">${owned.size} / ${D.FAMILIARS.length}</b></div><button class="btn btn-primary btn-sm" data-act="auto" style="margin-left:auto">자동 장착</button>`)}
        <section class="panel fam-panel">
          <h4 class="hint">장착 슬롯 ${p.famEquip.length} / ${s.famSlots}</h4><div class="fam-equip">${eq}</div>
          <div class="scroll-y" data-keep="famgrid"><div class="fam-grid">${grid}</div>
            <h4 class="hint" style="margin:22px 0 12px">아직 계약하지 않은 사역마</h4><div class="fam-grid">${D.FAMILIARS.filter((d) => !owned.has(d.id)).map((d) => `<div class="fcell"><div class="sprite2 silh" style="background-image:url(${famSrc(d.id)})"></div><span class="flv hint">${d.era > p.era ? '시대' + d.era : ''}</span></div>`).join('')}</div></div>
        </section>
        <aside class="idetail fdet panel nox-top scroll-y grade-${f ? f.g : 0}">${det}</aside></div>`;
    }
    const handlers = { sel: (k) => { selKey = k; re(); }, toggle: () => { M.toggleFamiliar(p, selKey); commit(); re(); },
      auto: () => { const ch = M.autoFam(p); commit(); toast(ch ? '전투력이 가장 오르는 사역마로 바꿨습니다.' : '이미 가장 강한 사역마를 데리고 있습니다.'); selKey = p.famEquip[0] || selKey; re(); } };
    const re = () => mount(html(), handlers);
    re();
  }

  // ───────── 도감 ─────────
  // 장비(부위 × 시대 × 등급)와 사역마(종류 × 등급). 처음 얻으면 보석, 가지고만 있어도 보유 효과.
  const POS_NAME = { atkPct: '공격력', hpPct: '체력', aspdPct: '공격 속도', dotPct: '지속 피해', goldPct: '골드 획득', gemPct: '보석 획득', critDmg: '치명타 피해', minionAspd: '부하 공격 속도' };
  const posTxt = (o) => Object.entries(o).map(([k, v]) => `${POS_NAME[k] || k} +${pct(v, 1)}`).join(' · ');
  function dex(tab = 'equip') {
    const p = app.p; let sel = null;
    function html() {
      const own = new Set(M.dexOwned(p)), ready = M.dexReady(p), readyG = ready.reduce((a, k) => a + M.dexGems(k), 0), tot = M.dexBonus(p);
      const nE = D.SLOTS.reduce((a, sl) => a + (6 - (sl.era || 1)), 0) * D.GRADES.length, nF = D.FAMILIARS.length * D.GRADES.length;
      const cnt = (pre) => [...own].filter((k) => k[0] === pre).length;
      const cell = (key, img, g) => { const has = own.has(key), rd = has && !p.dex[key];
        return `<button class="dx grade-${g} ${has ? 'has' : ''} ${rd ? 'rd' : ''} ${sel === key ? 'sel' : ''}" data-act="sel" data-arg="${key}">${img}${rd ? '<i class="dot"></i>' : ''}</button>`; };
      let body = '';
      if (tab === 'equip') {
        body = D.SLOTS.map((sl) => `<div class="dx-blk"><h4>${sl.name}</h4><div class="dx-row"><span class="hint"></span>${D.GRADES.map((g) => `<span class="gh" style="color:${g.color}">${g.name}</span>`).join('')}</div>${[1, 2, 3, 4, 5].filter((era) => era >= (sl.era || 1)).map((era) =>
          `<div class="dx-row"><span class="hint">시대 ${era}</span>${D.GRADES.map((_, g) => cell(`e:${sl.id}:${era}:${g}`, `<img src="${iconSrc(sl.id)}" alt="">`, g)).join('')}</div>`).join('')}</div>`).join('');
      } else {
        body = `<div class="dx-blk"><div class="dx-row"><span class="hint"></span>${D.GRADES.map((g) => `<span class="gh" style="color:${g.color}">${g.name}</span>`).join('')}</div>${D.FAMILIARS.map((f) =>
          `<div class="dx-row"><span class="hint fn">${f.name}</span>${D.GRADES.map((_, g) => cell(`f:${f.id}:${g}`, spr2(famSrc(f.id)), g)).join('')}</div>`).join('')}</div>`;
      }
      let det = '<p class="hint">칸을 누르면 보유 효과와 보상을 볼 수 있습니다. 빨간 점은 받을 보석이 있는 칸입니다.</p>';
      if (sel) {
        const q = sel.split(':'), has = own.has(sel), g = +q[q.length - 1];
        const nm = q[0] === 'e' ? M.itemName({ slot: q[1], era: +q[2] }) : D.FAMILIAR[q[1]].name;
        det = `<div class="dx-det"><b class="grade-${g} gname">${D.GRADES[g].name} · ${nm}${q[0] === 'e' ? ` (시대 ${q[2]})` : ''}</b>
          <div class="kv"><span>보유 효과</span><b class="num">${posTxt(M.dexPos(sel))}</b></div>
          <div class="kv"><span>첫 획득 보상</span><b class="num">${gem} ${n0(M.dexGems(sel))}</b></div>
          ${!has ? '<p class="hint">아직 얻지 못했습니다. 소환이나 합성으로 얻으면 등록됩니다.</p>' : p.dex[sel] ? '<p class="hint" style="color:var(--primary)">보상을 받았습니다. 보유 효과 적용 중.</p>' : '<button class="btn btn-primary btn-sm" data-act="claim">보석 받기</button>'}</div>`;
      }
      return `<div class="scr">${head('도감', 'COLLECTION', p, `<button class="tab ${tab === 'equip' ? 'on' : ''}" data-act="tab" data-arg="equip">장비 ${cnt('e')}/${nE}</button><button class="tab ${tab === 'fam' ? 'on' : ''}" data-act="tab" data-arg="fam">사역마 ${cnt('f')}/${nF}</button>`)}
        <section class="panel dx-sum nox-top"><div><span class="hint">보유 효과 합계</span><b class="num">${posTxt(tot) || '없음'}</b></div><button class="btn btn-primary btn-sm" data-act="all" ${readyG ? '' : 'disabled'}>모두 받기${readyG ? `<small>${gem}<span class="num">${big(readyG)}</span></small>` : ''}</button></section>
        <div class="dx-list scroll-y" data-keep="dex-${tab}">${body}</div>
        <aside class="panel dx-foot">${det}</aside></div>`;
    }
    const re = () => mount(html(), {
      tab: (t) => { tab = t; sel = null; re(); },
      sel: (k) => { sel = k; re(); },
      claim: () => { const g = M.claimDex(p, sel); if (g) { app.save(); toast(`도감 등록 · 보석 +${n0(g)}`); re(); } },
      all: () => { const g = M.claimAllDex(p); if (g) { app.save(); toast(`도감 등록 ${'보상'} · 보석 +${n0(g)}`); re(); } },
    });
    re();
  }

  // ───────── 탈것 ─────────
  function mountScr() {
    const p = app.p; let sel = p.mountEquip || D.MOUNTS[0].id;
    function html() {
      const slotOk = M.lvOf(p, 't3') > 0;
      const cards = D.MOUNTS.map((m) => {
        const lv = p.mounts[m.id], avail = slotOk && p.era >= m.era;
        return `<button class="mcard ${sel === m.id ? 'sel' : ''} ${lv ? '' : 'locked'}" data-act="sel" data-arg="${m.id}"><div class="mount-spr sm" style="background-image:url(${mountSrc(m.id)})"></div><span><b>${lv || avail ? m.name : '???'}</b><small>시대 ${m.era}${lv ? ` · Lv.${lv}` : ''}</small></span>${p.mountEquip === m.id ? '<span class="on">탑승 중</span>' : ''}</button>`;
      }).join('');
      const m = D.MOUNT[sel], lv = p.mounts[sel], avail = slotOk && p.era >= m.era;
      let act;
      if (!slotOk) act = `<button class="btn btn-primary" disabled>연구 「마력 엔진」 필요</button>`;
      else if (!avail) act = `<button class="btn btn-primary" disabled>시대 ${m.era}에 해금</button>`;
      else if (!lv) { const c = D.mountUnlockCost(m); act = `<button class="btn btn-primary" data-act="buy" ${p.gold < c ? 'disabled' : ''}>제작 ${coin}<span class="num">${big(c)}</span></button>`; }
      else if (lv >= D.MOUNT_MAX) act = '<button class="btn btn-primary" disabled>최대 레벨</button>';
      else { const c = D.mountLvCost(m, lv); act = `<button class="btn btn-primary" data-hold="mountUp" data-arg="${sel}" ${p.gold < c ? 'disabled' : ''}>레벨업 ${coin}<span class="num">${big(c)}</span></button>`; }
      return `<div class="scr">${head('탈것', 'MOUNTS', p)}
        <div class="mlist">${cards}</div>
        <aside class="idetail mdet panel nox-top">
          <div class="m-stage"><div class="mount-spr" style="background-image:url(${mountSrc(m.id)});${lv ? '' : 'filter:brightness(0) drop-shadow(0 0 2px #5A33B5)'}"></div></div>
          <div class="hint">${m.role} · 시대 ${m.era}</div><h2 style="color:var(--text)">${m.name}${lv ? ` <span class="num" style="font-size:36px">Lv.${lv}</span>` : ''}</h2>
          <div class="kv"><span>현재 효과</span><b>${lv ? m.desc(lv) : '–'}</b></div>
          <div class="kv"><span>다음 레벨</span><b>${lv && lv < D.MOUNT_MAX ? m.desc(lv + 1) : m.desc(1)}</b></div>
          <div class="acts">${lv ? `<button class="btn btn-ghost" data-act="ride">${p.mountEquip === m.id ? '내리기' : '탑승하기'}</button>` : ''}${act}</div>
        </aside>
        <p class="hint m-hint">탈것 슬롯은 1칸입니다. 마왕이 탈것에 올라 전장에 나서며, 레벨은 골드로 올립니다 (최대 ${D.MOUNT_MAX}).</p></div>`;
    }
    const handlers = {
      sel: (id) => { sel = id; re(); },
      buy: () => { if (M.buyMount(p, sel)) { commit(); toast(`${D.MOUNT[sel].name} 제작 완료`); re(); } },
      ride: () => { p.mountEquip = p.mountEquip === sel ? null : sel; commit(); re(); },
    };
    HOLD.fns.mountUp = {
      begin: (id) => ({ lv0: p.mounts[id] }),
      step: (id) => { if (!M.upgradeMount(p, id)) return 0; app.save(); if (screenEl.querySelector('[data-hold="mountUp"]')) re(); return 1; },
      end: (h) => { if (!h.got) return; app.refreshBattle(); cpPop(); toast(`${D.MOUNT[h.arg].name} Lv.${h.lv0} → ${p.mounts[h.arg]}`); },
    };
    const re = () => mount(html(), handlers);
    re();
  }

  // ───────── 전투 HUD ─────────
  const SPEEDS = [1, 2, 3, 5, 10];
  const hud = {
    el: null, last: {}, noxT: 0,
    build(st, tower) {
      const el = $('#hud'); this.el = el; this.last = {}; this.noxT = 0; this.tower = tower || 0;
      el.innerHTML = `
        <div class="h-wave"><div class="w"><small>${tower ? 'FLOOR' : 'WAVE'}</small><span class="num" id="hW">1</span></div><div class="wbar"><i id="hWb"></i></div><div class="sub"><div id="hT" class="num"></div><div>시대 ${st.era} · 최고 <b class="num" id="hBest"></b></div></div></div>
        <div class="h-wallet"><div class="row">${coin}<b class="num" id="hG"></b></div><div class="row">${gem}<b class="num" id="hGe"></b></div><div class="exp">분당 <span class="num" id="hExp"></span></div></div>
        <div class="h-stage pe">${tower ? `<button class="st-go fight" id="hGo" disabled><b>용사의 탑 ${tower}층</b><small class="num" id="hGoT"></small></button><button class="st-auto" data-hud="giveup"><b>포기</b><small>탑으로</small></button>`
          : '<button class="st-go" id="hGo" data-hud="boss"></button><button class="st-auto" id="hAuto" data-hud="auto"></button><button class="st-map" data-hud="map"><i></i><b>지도</b></button>'}</div>
        <div class="h-boss hidden" id="hBoss"><div class="nm"><i class="crown"></i><span id="hBn"></span></div><div class="bar"><i id="hBb"></i><b class="num" id="hBh"></b></div><div class="timer"><i id="hBt"></i></div></div>
        <div class="h-nox off" id="hNox">${noxEye('', 'hNoxL')}</div>
        <div class="h-alive" id="hA"><div class="lb">생존 적 · 1,000명이면 출현 멈춤</div><div class="n"><span id="hAn">0</span><small> / 1,000</small></div><div class="meter"><i id="hAm"></i></div>
          <div class="h-ov"><span>마왕 체력</span><div class="ovb"><i id="hOv"></i></div><b class="num" id="hOvT"></b></div></div>
        <div class="h-kills"><div>일반<b class="num" id="hK0">0</b></div><div style="color:var(--caution)">▲ 엘리트<b class="num" id="hK1">0</b></div><div style="color:#FFD7DB">♛ 보스<b class="num" id="hK2">0</b></div></div>
        <div class="real-speed" id="hReal"></div>
        <div class="h-ctrl pe"><button class="sp" data-hud="pause" aria-label="일시정지">❚❚</button>${SPEEDS.map((s) => `<button class="sp" data-hud="speed" data-arg="${s}">×${s}</button>`).join('')}<button class="sp wide" data-hud="menu">≡ 로비</button></div>
        <div class="pause-veil hidden pe" id="hPause" data-hud="pause">일시정지</div>`;
      el.onclick = (e) => { const b = e.target.closest('[data-hud]'); if (!b || b.disabled) return; app.hudAction(b.dataset.hud, b.dataset.arg); };
      el.classList.remove('hidden');
      this.setSpeed(app.speed, app.paused, st.speedMax);
      if (!tower) this.setBoss(app.battle);
    },
    hide() { $('#hud').classList.add('hidden'); this.el = null; },
    setSpeed(speed, paused, max) {
      if (!this.el) return;
      for (const b of $$('.sp', this.el)) {
        if (b.dataset.hud === 'pause') { b.classList.toggle('on', paused); continue; }
        if (b.dataset.hud !== 'speed') continue;
        const s = +b.dataset.arg, lock = s > max;
        b.disabled = lock; b.classList.toggle('on', !paused && s === speed);
        b.innerHTML = lock ? `×${s}<span class="lk">${s === 3 ? 'W100' : 'W1000'}</span>` : `×${s}`;
      }
      $('#hPause', this.el).classList.toggle('hidden', !paused);
    },
    // 보스 도전 버튼 · 자동 도전 버튼
    setBoss(b) {
      if (!this.el || !b || this.tower) return;
      const go = $('#hGo', this.el), au = $('#hAuto', this.el), boss = b.mode === 'boss', need = b.need(), ready = b.wk >= need;
      go.disabled = boss || !b.canChallenge();
      go.classList.toggle('fight', boss); go.classList.toggle('wait', !boss && !ready);
      go.innerHTML = boss ? `<b>보스전</b><small class="num" id="hGoT"></small>` : b.wave >= D.BAL.maxWave ? '<b>최종 웨이브</b>'
        : ready ? `<b>♛ 보스 도전</b><small>1분 안에 쓰러뜨리면 W<span class="num">${n0(b.wave + 1)}</span></small>`
        : `<i class="fill" id="hGoF"></i><b>보스 도전까지</b><small class="num" id="hGoK"></small>`;
      this.last.hGoK = null; this.last.rdy = ready;
      au.classList.toggle('on', !!b.auto);
      au.innerHTML = `<b>자동 도전</b><small>${b.auto ? 'ON' : 'OFF'}</small>`;
      this.last.mode = b.mode; this.last.auto = b.auto; this.last.wv = b.wave;
    },
    nox(key, name) {
      if (!this.el) return;
      const lines = D.NOX[key]; if (!lines) return;
      $('#hNoxL span', this.el).textContent = pick(lines).replace('{name}', name || '');
      $('#hNox', this.el).classList.remove('off'); this.noxT = 3;
    },
    set(id, v) { if (this.last[id] !== v) { this.last[id] = v; const e = $('#' + id, this.el); if (e) e.textContent = v; } },
    update(b, realDt, realSpeed, p, rate) {
      if (!this.el) return;
      const need = b.tower ? 0 : b.need();
      if (!b.tower && (this.last.mode !== b.mode || this.last.auto !== b.auto || this.last.wv !== b.wave || this.last.rdy !== b.wk >= need)) this.setBoss(b);
      this.set('hW', n0(b.tower || b.wave)); this.set('hBest', b.tower ? `${n0(app.p.tower)}층` : n0(p.bestWave));
      const boss = b.mode === 'boss' && b.boss && !b.boss.dead ? b.boss : null, T0 = b.tower ? D.TOWER.time : D.STAGE.bossTime + (b.st.bossTime || 0);
      if (b.mode === 'boss') {
        this.set('hT', `${b.tower ? '탑 수문장' : '보스전'} · 남은 시간 ${Math.max(0, Math.ceil(b.bossT))}초`); this.set('hGoT', `${Math.max(0, Math.ceil(b.bossT))}초`);
        $('#hWb', this.el).style.width = (100 * Math.max(0, b.bossT) / T0).toFixed(1) + '%';
      } else {
        const k = Math.min(b.wk, need);
        this.set('hT', k >= need ? (b.auto ? '보스 도전 준비 · 곧 자동 도전' : '보스 도전 가능!') : `사냥 중 · 처치 ${k} / ${need}${b.auto ? ' · 자동 도전' : ''}`);
        this.set('hGoK', `처치 ${k} / ${need}`); const fl = $('#hGoF', this.el); if (fl) fl.style.width = (100 * k / need).toFixed(1) + '%';
        $('#hWb', this.el).style.width = (100 * k / need).toFixed(1) + '%';
      }
      const ov = b.ov, r = ov.maxHp ? Math.max(0, ov.hp / ov.maxHp) : 1;
      $('#hOv', this.el).style.width = (r * 100).toFixed(1) + '%'; this.set('hOvT', Math.ceil(r * 100) + '%');
      const oc = r < 0.3 ? 'low' : ''; if (this.last.oc !== oc) { this.last.oc = oc; $('#hOv', this.el).className = oc; }
      this.set('hG', big(p.gold)); this.set('hGe', big(p.gems)); this.set('hExp', `+${big(rate.gold)}G · +${big(rate.gems)}💎`);
      this.set('hAn', n0(b.alive)); $('#hAm', this.el).style.width = Math.min(100, b.alive / 10) + '%';
      const cls = b.alive >= 900 ? 'danger' : b.alive >= 700 ? 'caution' : '';
      if (this.last.cls !== cls) { this.last.cls = cls; $('#hA', this.el).className = 'h-alive ' + cls; }
      this.set('hK0', n0(b.kills.normal)); this.set('hK1', n0(b.kills.elite)); this.set('hK2', n0(b.kills.boss));
      $('#hBoss', this.el).classList.toggle('hidden', !boss);
      if (boss) {
        this.set('hBn', boss.name); $('#hBb', this.el).style.width = (100 * Math.max(0, boss.hp) / boss.maxHp).toFixed(1) + '%'; this.set('hBh', big(Math.max(0, boss.hp)));
        const t = $('#hBt', this.el); t.style.width = (100 * Math.max(0, b.bossT) / T0).toFixed(1) + '%'; t.classList.toggle('low', b.bossT < 10);
      }
      this.set('hReal', typeof realSpeed === 'string' ? realSpeed : realSpeed ? `실제 ×${realSpeed.toFixed(1)} (기기 성능 제한)` : '');
      if (this.noxT > 0) { this.noxT -= realDt; if (this.noxT <= 0) $('#hNox', this.el).classList.add('off'); }
    },
  };

  // ───────── 모달 ─────────
  function modal(html, handlers) {
    const m = $('#modal'); m.innerHTML = html; m.classList.remove('hidden');
    m.onclick = (e) => { const el = e.target.closest('[data-act]'); if (!el) { if (e.target === m && handlers.close) handlers.close(); return; } if (el.disabled) return; if (handlers[el.dataset.act]) handlers[el.dataset.act](el.dataset.arg, el); };
  }
  function closeModal() { const m = $('#modal'); m.classList.add('hidden'); m.innerHTML = ''; }
  const modalOpen = () => !$('#modal').classList.contains('hidden');
  function pauseMenu(onResume) {
    const b = app.battle;
    modal(`<div class="dlg panel nox-top"><h2>일시정지</h2>
      <div class="hint">웨이브 <b class="num" style="color:var(--text)">${n0(b.wave)}</b> · 생존 적 <b class="num" style="color:var(--text)">${n0(b.alive)}</b> · 최고 <b class="num" style="color:var(--text)">${n0(app.p.bestWave)}</b></div>
      <div class="acts"><button class="btn btn-primary" data-act="resume">계속하기</button><button class="btn btn-ghost" data-act="lobby">로비로 (전투는 계속됩니다)</button><button class="btn btn-ghost" data-act="settings">설정</button></div>
      <div class="hint kbd-only"><kbd>Space</kbd> 일시정지 · <kbd>1</kbd>–<kbd>4</kbd> 배속 · <kbd>B</kbd> 보스 도전 · <kbd>A</kbd> 자동 도전 · <kbd>M</kbd> 지도 · <kbd>Esc</kbd> 메뉴</div></div>`,
    { resume: () => { closeModal(); onResume(); }, close: () => { closeModal(); onResume(); }, settings: () => settingsModal(() => pauseMenu(onResume)), lobby: () => { closeModal(); onResume(); app.go('lobby'); } });
  }
  // 자리를 비운 동안 광산이 캔 것
  function awayReport(r) {
    const h = Math.floor(r.sec / 3600), m = Math.floor((r.sec % 3600) / 60);
    modal(`<div class="dlg panel nox-top"><h2>돌아오셨습니까, 마왕님</h2>
      <p class="hint">자리를 비운 ${h ? h + '시간 ' : ''}${m}분 동안 광산에서 캐 왔습니다.${r.sec >= D.MINE.offlineCap ? ' (최대 12시간)' : ''}</p>
      <div class="rewards"><div class="reward">${coin}<span class="num">${big(r.gold)}</span></div><div class="reward">${gem}<span class="num">${big(r.gems)}</span></div></div>
      <div class="acts"><button class="btn btn-primary" data-act="close">받기</button></div></div>`, { close: () => { closeModal(); if (screenEl.querySelector('.lobby')) lobby(); } });
  }
  // 메뉴 화면을 보는 동안에도 지갑 숫자를 실시간으로
  function tick(p) {
    if (!screenEl || !screenEl.firstElementChild) return;
    $$('.w-g', screenEl).forEach((e) => (e.textContent = big(p.gold)));
    $$('.w-ge', screenEl).forEach((e) => (e.textContent = big(p.gems)));
    if (onTick) onTick();
  }
  function settingsModal(back) {
    const s = app.p.settings;
    const tg = (k, label, desc) => `<div class="toggle ${s[k] !== false ? 'on' : ''}" data-act="tg" data-arg="${k}"><div><div>${label}</div><div class="hint">${desc}</div></div><i class="sw"></i></div>`;
    modal(`<div class="dlg panel nox-top"><h2>설정</h2>
      ${tg('autoEquip', '자동 장착', '장비를 얻으면 전투력이 오르는 장비로 자동으로 바꿔 낍니다.')}
      ${tg('autoFam', '사역마 자동 장착', '사역마를 얻으면 전투력이 가장 오르는 조합으로 바꿔 데려갑니다.')}
      ${tg('bgRun', '백그라운드 진행', '창을 내리거나 다른 탭을 봐도 전투가 계속됩니다. 휴대폰은 돌아오면 밀린 만큼 계산합니다.')}
      ${tg('fast', '빠른 진행', '필드에 적이 없으면 다음 적을 바로 부릅니다.')}
      ${tg('dmgNumbers', '피해 숫자 표시', '적에게 준 피해를 숫자로 띄웁니다.')}
      ${tg('reduceMotion', '움직임 줄이기', '화면 흔들림을 끕니다.')}
      <div class="acts"><button class="btn btn-primary" data-act="close">닫기</button><button class="btn btn-ghost" data-act="data">저장 데이터 내보내기 · 불러오기</button><button class="btn btn-danger" data-act="reset">저장 데이터 초기화</button></div></div>`,
    {
      data: () => dataModal(() => settingsModal(back)),
      tg: (k) => { s[k] = s[k] === false; app.save(); app.applySettings(); if (k === 'autoEquip' && s[k]) { const ch = M.autoEquip(app.p); if (ch.length) { commit(); toast(`자동 장착: ${ch.map((x) => D.SLOT[x].name).join(', ')}`); } }
      if (k === 'autoFam' && s[k] && M.autoFam(app.p)) { commit(); toast('사역마를 자동으로 바꿨습니다.'); } settingsModal(back); },
      close: () => { closeModal(); if (back) back(); },
      reset: () => modal(`<div class="dlg panel"><h2>초기화할까요?</h2><p class="muted" style="font-size:30px">골드, 보석, 연구, 장비, 사역마, 기록이 모두 사라집니다. 직전 데이터는 백업 한 칸에 남습니다.</p><div class="acts"><button class="btn btn-ghost" data-act="no">취소</button><button class="btn btn-danger" data-act="yes">모두 지우기</button></div></div>`,
        { no: () => settingsModal(back), yes: () => { app.resetSave(); closeModal(); } }),
    });
  }

  // ───────── 저장 데이터 (다른 기기로 옮기기) ─────────
  const when = (t) => (t ? new Date(t).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) : '날짜 모름');
  const summary = (q) => `최고 W${n0(q.bestWave)} · 현재 W${n0(q.wave || 1)} · 시대 ${q.era}<br>${coin} ${big(q.gold)} · ${gem} ${big(q.gems)}`;
  function dataModal(back) {
    const p = app.p, locked = false, dis = '', bk = M.backupInfo();
    let code = '';
    const tryImport = async (text) => {
      try { const r = await M.importCode(text); confirmImport(r.profile, r.at, ['불러올까요?', '불러올 데이터', '불러오기'], () => { M.replaceProfile(r.profile); app.loadProfile(r.profile); toast('저장 데이터를 불러왔습니다. 이전 데이터는 백업에 보관했습니다.'); }); }
      catch (e) { toast(e.message, true); }
    };
    function confirmImport(q, at, [title, label, verb], doIt) {
      modal(`<div class="dlg panel nox-top"><h2>${title}</h2>
        <p class="hint">지금 이 기기의 데이터가 아래 데이터로 바뀝니다. 지금 데이터는 백업으로 한 칸 보관되어 되돌릴 수 있습니다.</p>
        <div class="kv"><span>지금 데이터</span><b>${summary(app.p)}</b></div>
        <div class="kv"><span>${label}<br><small class="hint">${when(at)}</small></span><b>${summary(q)}</b></div>
        ${q.bestWave < app.p.bestWave ? '<p class="hint" style="color:var(--caution)">불러올 데이터의 최고 기록이 지금보다 낮습니다.</p>' : ''}
        <div class="acts"><button class="btn btn-danger" data-act="yes">${verb}</button><button class="btn btn-ghost" data-act="no">취소</button></div></div>`,
      { no: () => dataModal(back), close: () => dataModal(back), yes: () => { closeModal(); doIt(); } });
    }
    modal(`<div class="dlg panel nox-top"><h2>저장 데이터</h2>
      <p class="hint">진행은 이 기기(브라우저)에 저장됩니다. 다른 PC나 휴대폰에서 이어 하려면 여기서 내보낸 <b>저장 코드</b>나 <b>저장 파일</b>을 그 기기에서 불러오세요.</p>
      <div class="kv"><span>지금 데이터</span><b>${summary(p)}</b></div>
      <h4 class="sub-t">내보내기</h4>
      <textarea id="exCode" class="code" rows="3" readonly>저장 코드를 만드는 중…</textarea>
      <div class="row2"><button class="btn btn-ghost" data-act="copy">코드 복사</button><button class="btn btn-ghost" data-act="file">파일로 저장</button></div>
      <h4 class="sub-t">불러오기</h4>
      <textarea id="imCode" class="code" rows="3" placeholder="TLO1: 로 시작하는 저장 코드를 붙여 넣으세요" ${dis}></textarea>
      <div class="row2"><button class="btn btn-ghost" data-act="paste" ${dis}>코드로 불러오기</button><button class="btn btn-ghost" data-act="pick" ${dis}>파일에서 불러오기</button></div>
      <input type="file" id="imFile" accept=".tlo,.txt,.json,text/plain,application/json" hidden>
      ${bk ? `<div class="kv"><span>백업 <small class="hint">· ${when(bk.at)}</small><br><small class="hint">${summary(bk.profile)}</small></span><button class="btn btn-ghost btn-sm" data-act="restore" ${dis}>되돌리기</button></div>` : ''}
      <div class="acts"><button class="btn btn-primary" data-act="close">닫기</button></div></div>`,
    {
      close: () => { closeModal(); if (back) back(); },
      copy: async () => {
        if (!code) return;
        try { await navigator.clipboard.writeText(code); toast('저장 코드를 복사했습니다. 다른 기기의 「코드로 불러오기」에 붙여 넣으세요.'); }
        catch (e) { const t = $('#exCode'); t.focus(); t.select(); const ok = document.execCommand && document.execCommand('copy'); toast(ok ? '저장 코드를 복사했습니다.' : '자동 복사가 안 됩니다. 코드를 길게 눌러 직접 복사하세요.', !ok); }
      },
      file: () => {
        if (!code) return;
        const d = new Date(), ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([code], { type: 'text/plain' }));
        a.download = `마왕성_저장_W${p.bestWave}_${ymd}.tlo`; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000); toast('저장 파일을 내려받았습니다.');
      },
      paste: () => tryImport($('#imCode').value),
      pick: () => $('#imFile').click(),
      restore: () => confirmImport(bk.profile, bk.at, ['백업으로 되돌릴까요?', '백업 데이터', '되돌리기'], () => { const q = M.restoreBackup(); if (q) { app.loadProfile(q); toast('백업 데이터로 되돌렸습니다.'); } }),
    });
    $('#imFile').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; if (f.size > 5e6) { toast('파일이 너무 큽니다.', true); return; } tryImport(await f.text()); };
    M.exportCode(p).then((c) => { code = c; const t = $('#exCode'); if (t) t.value = c; }).catch(() => toast('저장 코드를 만들지 못했습니다.', true));
  }

  function go(name, arg) {
    hud.hide(); closeModal(); onTick = null;
    lastCP = M.combatPower(app.p);
    ({ lobby, research, formation, equip, gacha, familiar, mount: mountScr, mine, ach, map: mapScr, tower, shop, dex }[name] || lobby)(arg);
  }

  T.UI = { init(a) { app = a; screenEl = $('#screen'); holdInstall(); }, go, clear, hud, pauseMenu, awayReport, towerResult, tick, settingsModal, dataModal, closeModal, modalOpen, toast, SPEEDS };
})(window.TLO = window.TLO || {});
