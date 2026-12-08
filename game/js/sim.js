// 전투 시뮬레이션 (DOM 없음 · 고정 시간 간격 · node에서도 실행 가능)
// 기획서 2장(웨이브), 3장(전투·등급·종족), 4장(배속 규칙)
// 2.4: 끝나지 않는 전투. 지금 웨이브를 반복 파밍하고, 보스 도전에 성공하면 다음 웨이브로.
// 2.6: 그 웨이브에서 50명을 쓰러뜨려야 보스 도전 가능. 마왕이 쓰러지면 이전 웨이브로 (생존 적 1,000은 출현만 멈춤).
//      opts.tower = 층 → 용사의 탑 전투 (보스 하나, 60초)
//      쓰러뜨린 적의 골드·보석은 this.earned 에 쌓이고 app이 바로 지갑으로 옮긴다.
(function (T) {
  'use strict';
  const D = T.DATA, B = D.BAL, F = B.field;

  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  const BOSS = { gate: 1, mid: 1, big: 1, legend: 1 };
  const SLOT_POS = [[-170, -78], [170, -78], [-340, -52], [340, -52], [0, -160]];

  class Battle {
    constructor(stats, formation, opts = {}) {
      this.st = stats; this.rnd = rng(opts.seed != null ? opts.seed : (Date.now() & 0x7fffffff));
      this.t = 0; this.wave = 0; this.waveT = 0; this.waveLen = 36; this.queue = [];
      this.enemies = []; this.alive = 0; this.proj = []; this.areas = []; this.minions = []; this.skeletons = []; this.fams = [];
      this.kills = { normal: 0, elite: 0, boss: 0 }; this.raceKills = {}; this.events = [];
      this.over = false; this.result = null; this.nextId = 1; this.boss = null; this.seenRaces = new Set(); this.alert = 0;
      this.mode = 'farm'; this.bossT = 0; this.auto = !!opts.auto; this.autoT = D.STAGE.autoDelay; this.loops = 0; this.wk = 0;
      this.tower = opts.tower || 0; this.done = null;
      this.earned = { gold: 0, gems: 0 }; this.cleared = [];          // cleared: 이번에 처음 넘은 웨이브 (app이 가져간다)
      const O = { x: F.overlordX, y: F.overlordY };
      this.ov = { ...O, castOff: 0, hp: stats.hp, maxHp: stats.hp, down: 0, cd: 0.5, castT: 0, shield: 0, shieldCd: 3, undyingCd: 0, frenzyT: 0 };
      this.nox = { x: O.x + 100, y: O.y - 130, cd: 1.5 };
      this.bombCd = 4; this.fast = opts.fast !== false; this.fastGap = 0.6;
      (formation || []).slice(0, stats.minionSlots).forEach((id, i) => this.minions.push(this.makeMinion(id, i)));
      this.passiveFams = stats.famPassive || [];
      this.fams = stats.famActive.map((f, i) => ({ ...f, t: f.cd * (0.3 + 0.2 * i), ang: i * 2.1 }));
      if (this.tower) { this.startTower(); return; }
      this.emit({ type: 'nox', key: 'start' });
      this.startWave(Math.max(1, Math.min(B.maxWave, opts.wave || 1)));
    }
    // 연구·장비가 바뀌면 싸우는 중에도 바로 반영한다
    setStats(st, formation) {
      const ov = this.ov, ratio = ov.maxHp ? ov.hp / ov.maxHp : 1;
      this.st = st; ov.maxHp = st.hp; ov.hp = ov.down > 0 ? 0 : st.hp * ratio;
      const ids = (formation || []).slice(0, st.minionSlots);
      const same = ids.length === this.minions.length && ids.every((id, i) => this.minions[i].def.id === id);
      if (same) for (const m of this.minions) { const f = this.makeMinion(m.def.id, m.slot); const r = m.maxHp ? m.hp / m.maxHp : 1; m.atk = f.atk; m.maxHp = f.maxHp; m.hp = m.dead ? 0 : f.maxHp * r; m.aspd = f.aspd; }
      else this.minions = ids.map((id, i) => this.makeMinion(id, i));
      this.passiveFams = st.famPassive || [];
      this.fams = st.famActive.map((f, i) => ({ ...f, t: f.cd * (0.3 + 0.2 * i), ang: i * 2.1 }));
    }
    emit(ev) { if (this.events.length < 4000) this.events.push(ev); }
    takeEvents() { const e = this.events; this.events = []; return e; }

    // ───────── 웨이브 ─────────
    startWave(w) {
      const fresh = w !== this.wave;
      w = Math.min(w, B.maxWave); this.wave = w; this.waveT = 0; if (fresh) { this.loops = 0; this.wk = 0; this.autoT = D.STAGE.autoDelay; } else this.loops++;
      const n = D.farmCount(w), ne = D.eliteCount(w), bt = D.bossTier(w);
      this.waveLen = B.waveTime * B.spawnFrac;
      const interval = this.waveLen / n;
      const races = Object.keys(D.RACES).filter((r) => D.RACES[r].first <= w);
      const main = new Set(); const mainN = 1 + Math.floor(this.rnd() * Math.min(3, races.length));
      while (main.size < mainN) main.add(races[Math.floor(this.rnd() * races.length)]);
      main.add(races[races.length - 1]);                            // 막 합류한 종족은 주력으로
      const pickRace = () => { const pool = []; for (const r of races) for (let k = 0; k < (main.has(r) ? 4 : 1); k++) pool.push(r); return pool[Math.floor(this.rnd() * pool.length)]; };
      const holy = D.ENEMIES.filter((e) => e.holy && e.first <= w);
      const eliteIdx = new Set(); while (eliteIdx.size < ne) eliteIdx.add(Math.floor(this.rnd() * n));
      const q = [];
      for (let i = 0; i < n; i++) {
        const elite = eliteIdx.has(i); let def;
        if (!elite && holy.length && this.rnd() < 0.08) def = holy[Math.floor(this.rnd() * holy.length)];
        else def = this.defFor(pickRace(), elite ? 'elite' : 'normal');
        q.push({ t: i * interval, def, tier: elite ? 'elite' : 'normal' });
      }
      q.sort((a, b) => a.t - b.t);
      this.queue = q;
      if (fresh) this.emit({ type: 'wave', n: w, boss: bt });
    }
    // ───────── 보스 도전 ─────────
    need() { return Math.max(30, D.STAGE.killsToBoss - (this.st.killsReq || 0)); }   // 보스 도전에 필요한 처치 수 (연구 「도발」)
    canChallenge() { return this.mode === 'farm' && !this.tower && this.wave < B.maxWave && this.wk >= this.need(); }
    clearField() {
      for (const e of this.enemies) e.dead = true;
      this.enemies.length = 0; this.alive = 0; this.queue = []; this.proj.length = 0; this.areas.length = 0; this.boss = null;
      this.emit({ type: 'clearfield' });
    }
    // 지도: 이미 연 웨이브로 바로 이동 (보스전 중이면 포기)
    goWave(w) {
      w = Math.max(1, Math.min(B.maxWave, w | 0));
      this.clearField(); this.mode = 'farm'; this.bossT = 0;
      this.wave = 0; this.startWave(w);
    }
    // 용사의 탑: 그 층의 수문장 하나와 60초 대결
    startTower() {
      const f = this.tower, w = D.TOWER.wave(f); this.wave = w; this.queue = []; this.waveLen = 1e9;
      const races = Object.keys(D.RACES).filter((r) => D.RACES[r].first <= w);
      const def = this.defFor(races[f % races.length], 'boss');
      this.mode = 'boss'; this.bossT = D.TOWER.time;
      this.spawn({ def, tier: f % 10 === 0 ? 'big' : 'gate', gate: true });
      const e = this.boss;
      e.hp = e.maxHp = D.towerHp(f);
      e.atk = B.enemy.atk * D.atkScale(w) * 3 * D.TOWER.atkMul; e.y = 420; e.mul = 1;
      e.name = `용사의 탑 ${f}층 · ${def.name}`;
      this.emit({ type: 'nox', key: 'tower' });
    }
    endTower(win) { if (this.done) return; this.done = win ? 'win' : 'lose'; this.emit({ type: win ? 'towerwin' : 'towerlose', floor: this.tower }); }
    // 마왕이 쓰러짐 → 이전 웨이브로 물러나 계속 사냥 (자동 도전 꺼짐)
    defeat() {
      const ov = this.ov; ov.hp = ov.maxHp; ov.down = 0; ov.shield = 0;
      if (this.tower) { this.endTower(false); return; }
      const w = this.wave, to = Math.max(1, w - 1);
      this.clearField(); this.mode = 'farm'; this.bossT = 0; this.auto = false;
      for (const m of this.minions) { m.dead = false; m.hp = m.maxHp; }
      this.emit({ type: 'defeat', from: w, to }); this.emit({ type: 'nox', key: 'defeat' });
      this.wave = 0; this.startWave(to);
    }
    challenge() {
      if (!this.canChallenge()) return false;
      const w = this.wave, tier = D.bossTier(w) || 'gate', mul = D.STAGE.bossMul[tier];
      this.clearField();                                              // 필드를 비우고 일대일
      const races = Object.keys(D.RACES).filter((r) => D.RACES[r].first <= w);
      const def = this.defFor(races[Math.floor(this.rnd() * races.length)], 'boss');
      this.mode = 'boss'; this.bossT = D.STAGE.bossTime + (this.st.bossTime || 0);
      this.spawn({ def, tier, gate: true });
      const e = this.boss;
      e.hp = e.maxHp = B.enemy.hp * D.hpScale(w) * (D.STAGE.bossBase + D.STAGE.bossPerN * D.waveCount(w)) * mul * D.STAGE.bossHard(w);
      e.atk = B.enemy.atk * D.atkScale(w) * 3 * mul; e.y = 420; e.mul = mul;   // 위쪽 보스 체력 막대 아래에서 등장
      e.name = `W${w} ${{ gate: '수문장', mid: '중보스', big: '대보스', legend: '전설 보스' }[tier]} · ${def.name}`;
      this.emit({ type: 'nox', key: 'challenge' });
      return true;
    }
    bossResult(win) {
      const w = this.wave, e = this.boss;
      this.mode = 'farm'; this.bossT = 0;
      if (win) {
        const mul = (e && e.mul) || 1;
        this.earned.gold += D.REWARD.bossGold(w, mul) * this.gainMul(); this.earned.gems += D.REWARD.bossGems(w, mul) * this.gainMul('gems');
        this.cleared.push(w); this.emit({ type: 'clear', wave: w }); this.emit({ type: 'nox', key: 'clear' });
        this.startWave(w + 1);
      } else {
        if (e && !e.dead) { e.dead = true; this.alive = Math.max(0, this.alive - 1); }
        this.boss = null;
        this.emit({ type: 'bossfail', wave: w }); this.emit({ type: 'nox', key: 'fail' });
        this.startWave(w); this.loops = 0; this.wk = 0;               // 그 웨이브에서 다시 50명을 잡으면 또 도전 (자동 도전은 유지)
      }
    }
    gainMul(kind) { const st = this.st; return (1 + (kind === 'gems' ? st.gemPct : st.goldPct)) * (1 + st.settleBonus); }
    defFor(race, tier) { return D.ENEMIES.find((e) => e.race === race && e.tier === tier); }

    spawn({ def, tier, gate }) {
      const w = this.wave, rc = D.RACES[def.race] || {}, tt = B.tiers[tier];
      const isBoss = !!BOSS[tier];
      const pick = (k, dflt) => (def[k] !== undefined ? def[k] : rc[k] !== undefined ? rc[k] : dflt);
      const ranged = pick('ranged', false), r = this.rnd;
      const hp = B.enemy.hp * D.hpScale(w) * tt.hp * (rc.hp || 1) * (def.hp || 1);
      const e = {
        id: this.nextId++, def, tier, isBoss, race: def.race, gate: !!gate,
        x: 60 + r() * (F.w - 120), y: -30 - r() * 40,
        stopY: isBoss ? F.bossStop + r() * 30 : ranged ? F.rangedStop[0] + r() * (F.rangedStop[1] - F.rangedStop[0]) : F.meleeStop[0] + r() * (F.meleeStop[1] - F.meleeStop[0]),
        hp, maxHp: hp, atk: B.enemy.atk * D.atkScale(w) * tt.atk * (rc.atk || 1),
        speed: B.enemy.speed * (def.spd || rc.spd || 1) * (isBoss ? 0.7 : 1), aspd: B.enemy.aspd * (isBoss ? 0.6 : 1), atkT: r(),
        ranged, fly: pick('fly', false), armor: pick('armor', 0), evade: rc.evade || 0, heal: pick('heal', false), healT: 2 + r() * 2,
        stealth: !!def.stealth, shieldOn: !!def.shield, shieldT: r() * 6, rage: !!def.rage, aura: !!def.aura, burnRes: !!rc.burnRes,
        burnDps: 0, burnT: 0, poisonDps: 0, poisonT: 0, slowT: 0, slowF: 0, curseT: 0, voidT: 0, stunT: 0, flash: 0,
        anim: r() * 4, dead: false, blocked: null, scale: tier === 'big' ? 2.6 : tier === 'legend' ? 3.2 : 2,
      };
      if (isBoss) { const names = { mid: '중보스', big: '대보스', legend: '전설 보스' }; e.name = `${names[tier]} · ${def.name}`; }
      this.enemies.push(e); this.alive++;
      if (isBoss) { this.boss = e; this.emit({ type: 'boss', e }); }
      if (def.race !== 'holy' && !this.seenRaces.has(def.race)) { this.seenRaces.add(def.race); if (this.seenRaces.size > 1) this.emit({ type: 'nox', key: 'newRace', name: D.RACES[def.race].name }); }
    }
    finish(reason) {
      if (this.over) return;
      this.over = true;
      this.result = { reason, wave: this.wave, kills: { ...this.kills }, raceKills: { ...this.raceKills }, alive: this.alive, time: this.t, settled: false };
      this.emit({ type: 'over', reason });
    }

    // ───────── 한 단계 ─────────
    step(dt) {
      if (this.over || this.done) return;
      this.t += dt; this.waveT += dt;
      if (this.tower) {
        this.bossT -= dt;
        if (!this.boss) this.endTower(true); else if (this.bossT <= 0) this.endTower(false);
        if (this.done) return;
      }
      while (this.queue.length && this.queue[0].t <= this.waveT && this.alive < B.aliveLimit) this.spawn(this.queue.shift());   // 1,000명이면 출현만 멈춘다
      if (this.over) return;
      // 빠른 진행 (설정): 필드가 비면 다음 적을 바로 부른다
      if (this.fast && this.alive === 0 && this.mode === 'farm') {
        this.fastGap -= dt;
        if (this.fastGap <= 0) { this.fastGap = 0.6; if (this.queue.length) { const shift = this.queue[0].t - this.waveT; for (const q of this.queue) q.t -= shift; } else this.waveT = this.waveLen; }
      } else this.fastGap = 0.6;
      if (this.tower) { /* 위에서 처리 */ }
      else if (this.mode === 'boss') {
        this.bossT -= dt;
        if (!this.boss) this.bossResult(true); else if (this.bossT <= 0) this.bossResult(false);
      } else {
        if (!this.queue.length && this.waveT >= this.waveLen) this.startWave(this.wave);   // 같은 웨이브 반복 (파밍)
        if (this.auto && this.canChallenge()) { this.autoT -= dt; if (this.autoT <= 0) { this.autoT = D.STAGE.autoDelay; this.challenge(); } }
      }
      this.updateOverlord(dt); this.updateNox(dt); this.updateFams(dt);
      for (const m of this.minions) this.updateMinion(m, dt);
      this.updateSkeletons(dt); this.updateEnemies(dt); this.updateProj(dt); this.updateAreas(dt);
      this.compact();
      const lv = this.alive >= 900 ? 2 : this.alive >= 700 ? 1 : 0;
      if (lv > this.alert) { this.emit({ type: 'nox', key: lv === 2 ? 'danger' : 'caution' }); this.alert = lv; }
      else if (this.alive < 650) this.alert = 0;
    }
    compact() {
      let j = 0; const a = this.enemies;
      for (let i = 0; i < a.length; i++) if (!a[i].dead) a[j++] = a[i];
      a.length = j;
    }

    // ───────── 대상 고르기 ─────────
    targetable(e) { return !e.dead && e.y > -10 && (!e.stealth || e.y > F.stealthY); }
    frontMost(exclude) {
      let best = null, by = -1e9;
      for (const e of this.enemies) if (this.targetable(e) && e !== exclude && e.y > by) { by = e.y; best = e; }
      return best;
    }
    frontList(k) {
      let list = this.enemies.filter((e) => this.targetable(e) && !e.isBoss);      // 잔챙이 먼저, 보스는 NOX가 맡는다
      if (!list.length) list = this.enemies.filter((e) => this.targetable(e));
      list.sort((a, b) => b.y - a.y); return list.slice(0, k);
    }
    nearest(p, maxD = 1e9, filt) {
      let best = null, bd = maxD * maxD;
      for (const e of this.enemies) { if (!this.targetable(e) || (filt && !filt(e))) continue; const d = dist2(p, e); if (d < bd) { bd = d; best = e; } }
      return best;
    }
    densest(r = 120) {
      const cells = new Map(); let best = null, bc = 0;
      for (const e of this.enemies) {
        if (!this.targetable(e)) continue;
        const k = Math.floor(e.x / r) + ',' + Math.floor(e.y / r);
        let c = cells.get(k); if (!c) { c = { n: 0, x: 0, y: 0 }; cells.set(k, c); }
        c.n++; c.x += e.x; c.y += e.y;
        if (c.n > bc) { bc = c.n; best = c; }
      }
      return best ? { x: best.x / best.n, y: best.y / best.n, n: best.n } : null;
    }
    inRadius(x, y, r, fn) { const r2 = r * r; for (const e of this.enemies) if (!e.dead && e.y > -10 && (e.x - x) ** 2 + (e.y - y) ** 2 <= r2) fn(e); }

    // ───────── 피해 ─────────
    damage(e, dmg, o = {}) {
      if (e.dead || dmg <= 0) return 0;
      if (this.tower && this.st.towerDmg) dmg *= 1 + this.st.towerDmg;
      if (!o.dot && e.evade && this.rnd() < e.evade) { this.emit({ type: 'miss', x: e.x, y: e.y - 40 }); return 0; }
      if (e.shieldOn && e.shieldT < 1) { this.emit({ type: 'block', x: e.x, y: e.y - 40 }); return 0; }
      let m = 1 - e.armor;
      if (e.curseT > 0) m *= 1.15;
      if (e.voidT > 0) m *= 1.2;
      if (!e.isBoss && this.auraNear(e)) m *= 0.8;
      dmg *= m;
      e.hp -= dmg; if (!o.dot) e.flash = 0.08;
      if (!o.dot && (o.crit || e.isBoss || e.tier === 'elite' || this.rnd() < 0.35)) this.emit({ type: 'dmg', x: e.x, y: e.y - 20 * e.scale, v: dmg, crit: !!o.crit, src: o.src });
      if (e.hp <= 0) this.kill(e, o.src);
      return dmg;
    }
    auraNear(e) {
      if (!this.auraCache) return false;
      for (const a of this.auraCache) if (a !== e && !a.dead && (a.x - e.x) ** 2 + (a.y - e.y) ** 2 < 150 * 150) return true;
      return false;
    }
    kill(e, src) {
      if (e.dead) return;
      e.dead = true; this.alive--;
      const cat = e.isBoss ? 'boss' : e.tier === 'elite' ? 'elite' : 'normal';
      this.kills[cat]++; this.raceKills[e.race] = (this.raceKills[e.race] || 0) + 1;
      if (!e.gate && this.mode === 'farm') { this.wk++; if (this.wk === this.need() && this.wave < B.maxWave) this.emit({ type: 'ready', wave: this.wave }); }
      if (!e.gate) { const k = (D.REWARD.tierMul[e.tier] || 5) * (e.tier === 'elite' ? 1 + this.st.eliteReward : 1); this.earned.gold += D.REWARD.gold(this.wave) * k * this.gainMul(); this.earned.gems += D.REWARD.gems(this.wave) * k * this.gainMul('gems'); }
      this.emit({ type: 'death', e });
      if (e === this.boss) { this.boss = null; this.emit({ type: 'bossdown', e }); }
      if (this.st.frenzy && this.rnd() < this.st.frenzy) this.ov.frenzyT = 3;
      const necro = this.minions.find((m) => m.def.id === 'minion_necromancer' && !m.dead);
      if (necro && this.skeletons.length < 40 && this.rnd() < 0.1) this.skeletons.push({ x: e.x, y: Math.max(e.y, F.wallY - 400), hp: necro.maxHp * 0.3, maxHp: necro.maxHp * 0.3, atk: necro.atk * 0.7, cd: 0.5, t: 10, owner: necro, anim: 0 });
    }
    // 마왕 마력탄 명중
    ovHit(e, base, o = {}) {
      const st = this.st; if (e.dead) return;
      let dmg = base, crit = false;
      if (this.rnd() < st.crit) { crit = true; dmg *= st.critDmg + (e.isBoss || e.tier === 'elite' ? st.eliteCrit : 0); }
      if (e.isBoss) dmg *= 1 + st.bossDmg;
      const dealt = this.damage(e, dmg, { crit, src: o.src || 'ov' });
      if (st.lifesteal && dealt > 0 && !this.ov.down) this.ov.hp = Math.min(this.ov.maxHp, this.ov.hp + dealt * st.lifesteal);
      let proc = false;
      if ((st.burn || o.burn) && !e.burnRes && !e.dead) { e.burnDps = Math.max(e.burnDps, (dmg * (st.burn + (o.burn || 0)) / 3) * (1 + st.dotPct)); e.burnT = 3; proc = true; }
      if (st.slowChance && this.rnd() < st.slowChance) { e.slowT = 2; e.slowF = 0.4; proc = true; this.emit({ type: 'frost', x: e.x, y: e.y }); }
      if (st.chainChance && this.rnd() < st.chainChance) { this.chain(e, dmg * 0.5, 3, '#FFE07A'); proc = true; }
      if (st.splash && !o.noSplash) {
        const sp = dmg * 0.6;
        this.inRadius(e.x, e.y, st.splash, (o2) => { if (o2 !== e) this.damage(o2, sp, { src: 'splash' }); });
        this.emit({ type: 'boom', x: e.x, y: e.y, r: st.splash, color: '#B49CFF' });
      }
      if (proc && st.elemBurst && this.rnd() < st.elemBurst) { this.inRadius(e.x, e.y, 80, (o2) => this.damage(o2, dmg, { src: 'burst' })); this.emit({ type: 'boom', x: e.x, y: e.y, r: 80, color: '#FF8A1F' }); }
    }
    chain(from, dmg, n, color) {
      let cur = from; const hit = new Set([from]);
      for (let k = 0; k < n; k++) {
        const nx = this.nearest(cur, 240, (o) => !hit.has(o)); if (!nx) break;
        this.emit({ type: 'line', x1: cur.x, y1: cur.y - 20, x2: nx.x, y2: nx.y - 20, color, w: 3 });
        this.damage(nx, dmg, { src: 'chain' }); hit.add(nx); cur = nx;
      }
    }
    hitOverlord(dmg, from) {
      const ov = this.ov, st = this.st;
      if (ov.down > 0 || this.over) return;
      if (st.dodge && this.rnd() < st.dodge) return;
      const fk = this.minions.find((m) => m.def.id === 'minion_fallen_knight' && !m.dead);
      if (fk) { const part = dmg * 0.2; dmg -= part; this.hitMinion(fk, part); }
      dmg *= 1 - st.dr;
      if (ov.shield > 0) { const a = Math.min(ov.shield, dmg); ov.shield -= a; dmg -= a; }
      ov.hp -= dmg;
      if (ov.hp <= 0) {
        if (st.undying && ov.undyingCd <= 0) { ov.hp = 1; ov.undyingCd = 60; this.emit({ type: 'undying' }); return; }
        ov.hp = 0; this.emit({ type: 'down' }); this.defeat();
      }
    }
    hitMinion(m, dmg) {
      if (m.dead) return;
      m.hp -= dmg; m.flash = 0.08;
      if (m.hp <= 0) {
        m.dead = true; m.hp = 0;
        const half = this.st.respawnHalf ? 0.5 : 1;
        m.respawnT = (m.def.id === 'minion_bone_knight' ? 8 : B.minionRespawn) * half;
        this.emit({ type: 'mdeath', x: m.x, y: m.y });
      }
    }

    // ───────── 마왕 ─────────
    updateOverlord(dt) {
      const ov = this.ov, st = this.st;
      ov.castT = Math.max(0, ov.castT - dt); ov.undyingCd -= dt; ov.frenzyT -= dt;
      if (ov.down > 0) { ov.down -= dt; if (ov.down <= 0) { ov.hp = ov.maxHp; this.emit({ type: 'revive' }); } return; }
      ov.hp = Math.min(ov.maxHp, ov.hp + ov.maxHp * st.regen * dt);
      if (st.shield) { ov.shieldCd -= dt; if (ov.shieldCd <= 0) { ov.shield = ov.maxHp * st.shield; ov.shieldCd = 20; this.emit({ type: 'shield' }); } }
      ov.cd -= dt * (ov.frenzyT > 0 ? 1.4 : 1);
      if (ov.cd <= 0) {
        const targets = this.frontList(1 + st.multishot);
        if (!targets.length) { ov.cd = 0.1; return; }
        ov.cd = 1 / st.aspd; ov.castT = 0.33;
        for (const t of targets) this.fire(t, st.atk);
        if (st.doubleShot && this.rnd() < st.doubleShot) this.fire(targets[0], st.atk, 0.12);
      }
      if (st.bomb) { this.bombCd -= dt; if (this.bombCd <= 0) { this.bombCd = 4; const c = this.densest(140); if (c) { this.inRadius(c.x, c.y, 140, (e) => this.ovHit(e, st.atk * st.bomb, { noSplash: true, src: 'mount' })); this.emit({ type: 'boom', x: c.x, y: c.y, r: 140, color: '#FF8A1F', big: true }); } } }
    }
    fire(t, dmg, delay = 0) {
      const ov = this.ov;
      this.proj.push({ kind: 'fire', x: ov.x - 36, y: ov.y - 120 - (this.st.mount ? 74 : 0), target: t, tx: t.x, ty: t.y, speed: B.overlord.projSpeed, delay, era: this.st.era,
        hit: (e) => this.ovHit(e, dmg) });
    }
    updateNox(dt) {
      const nx = this.nox; nx.cd -= dt;
      if (nx.cd > 0 || this.ov.down > 0) return;
      let target = this.boss && this.targetable(this.boss) ? this.boss : null;
      if (!target) { let bh = -1; for (const e of this.enemies) if (this.targetable(e) && e.tier === 'elite' && e.hp > bh) { bh = e.hp; target = e; } }
      if (!target) target = this.frontMost();
      if (!target) { nx.cd = 0.2; return; }
      nx.cd = [2, 1.7, 1.4, 1.2, 1][this.st.era - 1];
      const dmg = this.st.atk * 0.6 * (1 + this.st.noxDmg) * (1 + 0.15 * (this.st.era - 1));
      this.emit({ type: 'line', x1: nx.x, y1: nx.y, x2: target.x, y2: target.y - 20, color: '#36E2D2', w: 3, nox: true });
      this.damage(target, dmg, { src: 'nox' });
    }
    updateFams(dt) {
      const st = this.st;
      for (const f of this.fams) {
        f.ang += dt * 1.2; f.t -= dt; if (f.t > 0) continue; f.t = f.cd;
        const fx = this.ov.x + Math.cos(f.ang) * 90, fy = this.ov.y - 70 + Math.sin(f.ang) * 24;
        if (f.id === 'hellfox') { const t = this.frontMost(); if (t) this.proj.push({ kind: 'fox', x: fx, y: fy, target: t, tx: t.x, ty: t.y, speed: 800, delay: 0, hit: (e) => this.ovHit(e, st.atk * f.v, { burn: 0.15, noSplash: true, src: 'fam' }) }); }
        else if (f.id === 'stormcrow') { const t = this.frontMost(); if (t) { this.emit({ type: 'line', x1: fx, y1: fy, x2: t.x, y2: t.y - 20, color: '#FFE07A', w: 3 }); this.damage(t, st.atk * f.v, { src: 'fam' }); this.chain(t, st.atk * f.v, 3, '#FFE07A'); } }
        else if (f.id === 'corrosion') { const c = this.densest(100); if (c) this.areas.push({ kind: 'poison', x: c.x, y: c.y, r: 80, dps: st.atk * f.v * (1 + st.dotPct), t: 4 }); }
        else if (f.id === 'steelwyvern') { const c = this.densest(120); if (c) { this.inRadius(c.x, c.y, 120, (e) => this.damage(e, st.atk * f.v, { src: 'fam' })); this.emit({ type: 'boom', x: c.x, y: c.y, r: 120, color: '#F2884A', big: true }); } }
      }
    }

    // ───────── 부하 ─────────
    makeMinion(id, slot) {
      const def = D.MINION[id], st = this.st, [ox, oy] = SLOT_POS[slot];
      const hx = F.overlordX + ox, hy = F.overlordY + oy;
      const ratio = (r) => r + st.minionRatio;
      return { def, slot, x: hx, y: hy, hx, hy, atk: st.atk * ratio(def.atk), maxHp: st.hp * ratio(def.hp), hp: st.hp * ratio(def.hp),
        aspd: def.aspd * (1 + st.minionAspd), cd: 0.5 + slot * 0.2, skillCd: 3 + slot, dead: false, respawnT: 0, flash: 0, anim: slot, burst: 0, overT: 0, stopT: 0, tauntT: 0, face: 0 };
    }
    updateMinion(m, dt) {
      m.flash = Math.max(0, m.flash - dt); m.anim += dt;
      if (m.dead) {
        m.respawnT -= dt;
        if (m.respawnT <= 0) { m.dead = false; m.hp = m.maxHp * (m.def.id === 'minion_bone_knight' ? 0.5 : 1); m.x = m.hx; m.y = m.hy; this.emit({ type: 'mrevive', x: m.x, y: m.y }); }
        return;
      }
      m.cd -= dt; m.skillCd -= dt; m.tauntT -= dt;
      const id = m.def.id;
      const moveTo = (x, y, sp) => { const dx = x - m.x, dy = y - m.y, d = Math.hypot(dx, dy); if (d > 2) { const s = Math.min(d, sp * dt); m.x += (dx / d) * s; m.y += (dy / d) * s; } return d; };
      if (id === 'minion_bone_knight') {
        const t = this.nearest({ x: m.hx, y: m.hy - 60 }, 340);
        if (!t) { moveTo(m.hx, m.hy, 160); return; }
        const d = moveTo(t.x, t.y + 26, 170);
        if (d < 44 && m.cd <= 0) { m.cd = 1 / m.aspd; this.inRadius(t.x, t.y, 52, (e) => this.damage(e, m.atk, { src: 'minion' })); this.emit({ type: 'slash', x: t.x, y: t.y - 16, color: '#B49CFF' }); }
        if (d < 60 && m.skillCd <= 0) { m.skillCd = 6; this.inRadius(m.x, m.y - 20, 95, (e) => { this.damage(e, m.atk * 2, { src: 'minion' }); e.stunT = 0.5; }); this.emit({ type: 'boom', x: m.x, y: m.y - 20, r: 95, color: '#7B4DFF' }); }
      } else if (id === 'minion_cursed_archer') {
        if (m.skillCd <= 0) { m.skillCd = 10; m.burst = 6; }
        if (m.burst > 0 && m.cd <= 0) {
          let t = null, bh = -1; for (const e of this.enemies) if (this.targetable(e) && e.maxHp > bh) { bh = e.maxHp; t = e; }
          if (t) this.shoot(m, t, 'arrow', 1300, (e) => { this.damage(e, m.atk, { src: 'minion' }); e.curseT = 5; }); m.burst--; m.cd = 0.1; return;
        }
        if (m.cd <= 0) { const t = this.frontMost(); if (t) { m.cd = 1 / m.aspd; this.shoot(m, t, 'arrow', 1300, (e) => { this.damage(e, m.atk, { src: 'minion' }); e.curseT = 5; }); } }
      } else if (id === 'minion_abyss_witch') {
        if (m.cd <= 0) { const c = this.densest(100); if (c) { m.cd = 1 / m.aspd; this.proj.push({ kind: 'orb', x: m.x, y: m.y - 50, tx: c.x, ty: c.y, target: null, speed: 620, delay: 0, hitPos: (x, y) => { this.inRadius(x, y, 90, (e) => this.damage(e, m.atk, { src: 'minion' })); this.emit({ type: 'boom', x, y, r: 90, color: '#7B4DFF' }); } }); } }
        if (m.skillCd <= 0) { const c = this.densest(140); if (c) { m.skillCd = 14; this.areas.push({ kind: 'void', x: c.x, y: c.y, r: 140, t: 3, dps: 0 }); } }
      } else if (id === 'minion_shadow_executioner') {
        if (m.skillCd <= 0) {
          let t = null; for (const e of this.enemies) if (this.targetable(e) && e.tier === 'elite' && e.hp < e.maxHp * 0.15) { t = e; break; }
          if (t) { m.skillCd = 12; this.blink(m, t); this.emit({ type: 'execute', x: t.x, y: t.y }); this.kill(t, 'minion'); }
          else if (this.boss && this.targetable(this.boss)) { m.skillCd = 12; this.blink(m, this.boss); this.damage(this.boss, m.atk * 3, { src: 'minion', crit: true }); }
        }
        if (m.cd <= 0) {
          let t = null, lh = 1e18; for (const e of this.enemies) if (this.targetable(e) && e.y > 200 && e.hp < lh) { lh = e.hp; t = e; }
          if (t) { m.cd = 1 / m.aspd; this.blink(m, t); this.damage(t, m.atk, { src: 'minion' }); this.emit({ type: 'slash', x: t.x, y: t.y - 16, color: '#FF4D5E' }); }
          else moveTo(m.hx, m.hy, 300);
        }
      } else if (id === 'minion_fallen_knight') {
        const t = this.nearest({ x: m.hx, y: m.hy - 40 }, 170);
        if (t) { const d = moveTo(t.x, t.y + 28, 110); if (d < 48 && m.cd <= 0) { m.cd = 1 / m.aspd; this.damage(t, m.atk, { src: 'minion' }); this.emit({ type: 'slash', x: t.x, y: t.y - 16, color: '#B49CFF' }); } }
        else moveTo(m.hx, m.hy, 110);
        if (m.skillCd <= 0 && this.alive > 0) { m.skillCd = 10; m.tauntT = 4; this.emit({ type: 'taunt', x: m.x, y: m.y }); }
      } else if (id === 'minion_necromancer') {
        if (m.cd <= 0) { const t = this.frontMost(); if (t) { m.cd = 1 / m.aspd; this.shoot(m, t, 'soul', 900, (e) => this.damage(e, m.atk, { src: 'minion' })); } }
        if (m.skillCd <= 0 && this.skeletons.length >= 6) {
          m.skillCd = 16;
          for (const s of this.skeletons) { this.inRadius(s.x, s.y, 70, (e) => this.damage(e, m.atk * 1.5, { src: 'minion' })); this.emit({ type: 'boom', x: s.x, y: s.y, r: 70, color: '#7BE33E' }); }
          this.skeletons.length = 0;
        }
      } else if (id === 'minion_magitech_golem') {
        if (m.stopT > 0) { m.stopT -= dt; return; }
        if (m.overT > 0) { m.overT -= dt; if (m.overT <= 0) m.stopT = 3; }
        if (m.skillCd <= 0) { m.skillCd = 30; m.overT = 5; this.emit({ type: 'overload', x: m.x, y: m.y }); }
        if (m.cd <= 0) {
          const t = this.frontMost(); if (!t) return;
          m.cd = 1 / (m.aspd * (m.overT > 0 ? 2 : 1));
          const sx = m.x, sy = m.y - 50, dx = t.x - sx, dy = t.y - 20 - sy, L = Math.hypot(dx, dy) || 1;
          const ux = dx / L, uy = dy / L, ex = sx + ux * 2400, ey = sy + uy * 2400;
          for (const e of this.enemies) {
            if (!this.targetable(e)) continue;
            const px = e.x - sx, py = e.y - 20 - sy, proj = px * ux + py * uy;
            if (proj < 0) continue;
            if (Math.abs(px * uy - py * ux) < 24 * (e.scale / 2)) this.damage(e, m.atk, { src: 'minion' });
          }
          this.emit({ type: 'line', x1: sx, y1: sy, x2: ex, y2: ey, color: '#B49CFF', w: 7, beam: true });
        }
      }
    }
    blink(m, t) { this.emit({ type: 'blink', x: m.x, y: m.y }); m.x = t.x + (this.rnd() < 0.5 ? -22 : 22); m.y = t.y + 24; }
    shoot(m, t, kind, speed, hit) { this.proj.push({ kind, x: m.x, y: m.y - 46, target: t, tx: t.x, ty: t.y, speed, delay: 0, hit }); }
    updateSkeletons(dt) {
      const s = this.skeletons;
      for (let i = s.length - 1; i >= 0; i--) {
        const k = s[i]; k.t -= dt; k.cd -= dt; k.anim += dt;
        if (k.t <= 0 || k.hp <= 0) { this.emit({ type: 'mdeath', x: k.x, y: k.y, small: true }); s.splice(i, 1); continue; }
        const t = this.nearest(k, 240); if (!t) continue;
        const dx = t.x - k.x, dy = t.y + 20 - k.y, d = Math.hypot(dx, dy);
        if (d > 30) { k.x += (dx / d) * 90 * dt; k.y += (dy / d) * 90 * dt; }
        else if (k.cd <= 0) { k.cd = 1; this.damage(t, k.atk, { src: 'minion' }); }
      }
    }
    blockers() {
      const list = [];
      for (const m of this.minions) if (!m.dead && m.def.melee) list.push({ o: m, x: m.x, y: m.y, r: m.tauntT > 0 ? 84 : 30, minion: true });
      for (const k of this.skeletons) list.push({ o: k, x: k.x, y: k.y, r: 22, skel: true });
      return list;
    }

    // ───────── 적 ─────────
    updateEnemies(dt) {
      const blk = this.blockers();
      this.auraCache = this.enemies.filter((e) => e.aura && !e.dead);
      for (const e of this.enemies) {
        if (e.dead) continue;
        e.anim += dt; e.flash = Math.max(0, e.flash - dt);
        if (e.shieldOn) e.shieldT = (e.shieldT + dt) % 6;
        if (e.burnT > 0) { e.burnT -= dt; this.damage(e, e.burnDps * dt, { dot: true, src: 'burn' }); if (e.dead) continue; }
        if (e.poisonT > 0) { e.poisonT -= dt; this.damage(e, e.poisonDps * dt, { dot: true, src: 'poison' }); if (e.dead) continue; }
        e.curseT -= dt; e.voidT -= dt; e.slowT -= dt;
        if (e.heal) { e.healT -= dt; if (e.healT <= 0) { e.healT = e.isBoss ? 8 : 3; const r = e.isBoss ? 220 : 140, f = e.gate ? 0.03 : e.isBoss ? 0.1 : 0.06; this.inRadius(e.x, e.y, r, (o) => { o.hp = Math.min(o.maxHp, o.hp + o.maxHp * f); }); this.emit({ type: 'heal', x: e.x, y: e.y, r }); } }
        if (e.isBoss && !e.heal) { e.healT -= dt; if (e.healT <= 0) { e.healT = 12; this.inRadius(e.x, e.y, 200, (o) => { if (o !== e) o.hp = Math.min(o.maxHp, o.hp + o.maxHp * 0.08); }); this.emit({ type: 'heal', x: e.x, y: e.y, r: 200 }); } }
        if (e.stunT > 0) { e.stunT -= dt; continue; }
        // 막힘 판정 (날지 않는 적은 근접 부하·해골병에게 막힌다)
        e.blocked = null;
        if (!e.fly && e.y > 200) for (const b of blk) { const rr = b.r + 12 * (e.scale / 2); if ((b.x - e.x) ** 2 + (b.y - 18 - e.y) ** 2 < rr * rr) { e.blocked = b; break; } }
        if (!e.blocked && e.y < e.stopY) { const sp = e.speed * (e.slowT > 0 ? 1 - e.slowF : 1); e.y = Math.min(e.stopY, e.y + sp * dt); continue; }
        e.atkT -= dt;
        if (e.atkT > 0) continue;
        e.atkT = 1 / e.aspd;
        const atk = e.atk * (e.rage ? 2 - e.hp / e.maxHp : 1);
        if (e.blocked) { const b = e.blocked; if (b.minion) this.hitMinion(b.o, atk); else b.o.hp -= atk; this.emit({ type: 'ehit', x: b.x, y: b.y - 16 }); }
        else { if (e.ranged) this.emit({ type: 'earrow', x1: e.x, y1: e.y - 30, x2: this.ov.x + (this.rnd() - 0.5) * 300, y2: F.wallY + 20 }); this.hitOverlord(atk, e); }
      }
    }
    updateProj(dt) {
      const P = this.proj;
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i];
        if (p.delay > 0) { p.delay -= dt; continue; }
        if (p.target && !p.target.dead) { p.tx = p.target.x; p.ty = p.target.y - 20 * (p.target.scale / 2); }
        const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), s = p.speed * dt;
        if (d <= s) {
          P.splice(i, 1);
          if (p.hitPos) p.hitPos(p.tx, p.ty);
          else if (p.target && !p.target.dead) p.hit(p.target);
          continue;
        }
        p.x += (dx / d) * s; p.y += (dy / d) * s; p.ang = Math.atan2(dy, dx);
      }
    }
    updateAreas(dt) {
      const A = this.areas;
      for (let i = A.length - 1; i >= 0; i--) {
        const a = A[i]; a.t -= dt;
        if (a.t <= 0) { A.splice(i, 1); continue; }
        if (a.kind === 'poison') this.inRadius(a.x, a.y, a.r, (e) => { e.poisonDps = Math.max(e.poisonDps, a.dps); e.poisonT = Math.max(e.poisonT, 0.3); });
        else if (a.kind === 'void') this.inRadius(a.x, a.y, a.r, (e) => { e.voidT = 0.3; e.slowT = 0.3; e.slowF = 0.4; });
      }
    }
  }
  T.Battle = Battle; T.rng = rng;
})(typeof window !== 'undefined' ? (window.TLO = window.TLO || {}) : (global.TLO = global.TLO || {}));
