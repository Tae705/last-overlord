// 영구 성장: 저장, 능력치 계산, 연구, 가챠, 장비, 사역마, 탈것, 정산
(function (T) {
  'use strict';
  const D = T.DATA;
  let SAVE_KEY = 'tlo_save'; const SAVE_VERSION = 1;
  const setKey = (k) => { SAVE_KEY = k; };

  function newProfile() {
    return {
      v: SAVE_VERSION, gold: 0, gems: D.BAL.startGems, shards: 0, bestWave: 0, runs: 0, era: 1,
      research: { core: 1 }, formation: [], equip: {}, items: {}, familiars: {}, famEquip: [],
      mounts: {}, mountEquip: null,
      gacha: { equip: { lv: 1, count: 0, total: 0 }, fam: { lv: 1, count: 0, total: 0 } },
      speed: 1, record: { normal: 0, elite: 0, boss: 0, race: {}, goldEarned: 0, gemsEarned: 0, synth: 0 },
      wave: 1, autoBoss: false, mine: { gold: 0, gem: 0, at: 0, gemFrac: 0 }, ach: {}, tower: 0, shop: { day: '', buy: 0 }, dex: {}, settings: { reduceMotion: false, dmgNumbers: true, fast: true, bgRun: true, autoEquip: true, autoFam: true },
      seen: {},
    };
  }
  function migrate(p) {
    const base = newProfile();
    for (const k of Object.keys(base)) if (p[k] === undefined) p[k] = base[k];
    p.settings = { ...base.settings, ...p.settings };
    p.record = { ...base.record, ...p.record };
    p.mine = { ...base.mine, ...p.mine };
    p.shop = { ...base.shop, ...p.shop };
    if (!p.dex) p.dex = {};
    if (!(p.wave >= 1)) p.wave = Math.max(1, p.bestWave || 1);       // 2.4 이전 저장: 최고 기록에서 파밍 시작
    p.v = SAVE_VERSION;
    return p;
  }
  function load() {
    try { const s = localStorage.getItem(SAVE_KEY); if (s) return migrate(JSON.parse(s)); } catch (e) { console.warn('저장 데이터 읽기 실패', e); }
    return newProfile();
  }
  function save(p) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(p)); } catch (e) { console.warn('저장 실패', e); } }
  function reset() { backup(); localStorage.removeItem(SAVE_KEY); }

  // ───────── 내보내기 · 불러오기 (다른 기기로 옮기기) ─────────
  // 저장 코드: "TLO1:" + base64url(gzip(JSON)) + ":" + 검사값.  압축을 못 하는 브라우저는 "TLO0:"(압축 없음)
  const CODE_RE = /^TLO([01]):([A-Za-z0-9_-]+):([0-9a-f]{8})$/;
  function fnv(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); }
  const toB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const fromB64 = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b; };
  async function gzip(bytes, inflate) {
    const stream = new Blob([bytes]).stream().pipeThrough(inflate ? new DecompressionStream('gzip') : new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const canGzip = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';
  async function exportCode(p) {
    const json = JSON.stringify({ app: 'TLO', v: SAVE_VERSION, at: Date.now(), data: p });
    const raw = new TextEncoder().encode(json);
    const zip = canGzip();
    return `TLO${zip ? 1 : 0}:${toB64(zip ? await gzip(raw) : raw)}:${fnv(json)}`;
  }
  // 코드 또는 파일 내용 → { profile, at }. 잘못된 데이터면 사람이 읽을 수 있는 오류를 던진다.
  async function importCode(text) {
    const s = String(text || '').replace(/\s+/g, '');
    if (!s) throw new Error('저장 코드가 비어 있습니다.');
    let json;
    if (s[0] === '{') json = String(text).trim();                       // 예전 방식: JSON 그대로
    else {
      const m = CODE_RE.exec(s);
      if (!m) throw new Error('저장 코드 형식이 아닙니다. TLO로 시작하는 코드 전체를 붙여 넣으세요.');
      let bytes;
      try { bytes = fromB64(m[2]); if (m[1] === '1') { if (!canGzip()) throw new Error('이 브라우저는 압축된 저장 코드를 풀 수 없습니다. 최신 브라우저를 사용하세요.'); bytes = await gzip(bytes, true); } }
      catch (e) { throw new Error(e.message.startsWith('이 브라우저') ? e.message : '저장 코드가 손상되었습니다. 일부가 빠졌는지 확인하세요.'); }
      json = new TextDecoder().decode(bytes);
      if (fnv(json) !== m[3]) throw new Error('저장 코드가 손상되었습니다 (검사값 불일치). 코드 전체를 다시 복사하세요.');
    }
    let obj; try { obj = JSON.parse(json); } catch (e) { throw new Error('저장 데이터를 읽을 수 없습니다.'); }
    const data = obj && obj.app === 'TLO' ? obj.data : obj;
    if (!data || typeof data !== 'object' || typeof data.research !== 'object' || !Number.isFinite(data.gold) || !Number.isFinite(data.gems))
      throw new Error('THE LAST OVERLORD 저장 데이터가 아닙니다.');
    if ((data.v || 0) > SAVE_VERSION) throw new Error('더 새 버전의 게임에서 만든 저장 데이터입니다. 게임을 업데이트하세요.');
    return { profile: migrate(data), at: obj.at || null };
  }
  // 덮어쓰기 전에 현재 데이터를 한 칸 보관한다
  const BACKUP = () => SAVE_KEY + '_backup';
  function backup() { try { const cur = localStorage.getItem(SAVE_KEY); if (cur) localStorage.setItem(BACKUP(), JSON.stringify({ at: Date.now(), data: cur })); } catch (e) {} }
  function backupInfo() { try { const b = JSON.parse(localStorage.getItem(BACKUP())); return b ? { at: b.at, profile: migrate(JSON.parse(b.data)) } : null; } catch (e) { return null; } }
  function replaceProfile(p) { backup(); save(p); }
  function restoreBackup() { const b = backupInfo(); if (!b) return null; const cur = localStorage.getItem(SAVE_KEY); save(b.profile); if (cur) localStorage.setItem(BACKUP(), JSON.stringify({ at: Date.now(), data: cur })); return b.profile; }

  // ───────── 연구 ─────────
  const lvOf = (p, id) => p.research[id] || 0;
  const levelCap = (p, n) => (n.capW ? Math.min(n.max, (n.capBase || 0) + Math.floor(Math.max(0, p.bestWave) / n.capW)) : n.max);
  function nodeState(p, n) {
    const lv = lvOf(p, n.id);
    if (n.id === 'core') return { lv, state: 'done' };
    const parentOk = n.parents.some((id) => lvOf(p, id) > 0);
    const exclBlocked = n.excl && lvOf(p, n.excl) > 0;
    const reqOk = !n.req || p.bestWave >= n.req;
    const maxed = lv >= n.max;
    const cost = maxed ? 0 : D.nodeCost(n, lv);
    let state = 'locked';
    if (maxed) state = 'done';
    else if (exclBlocked) state = 'blocked';
    else if (parentOk && reqOk) state = p.gold >= cost ? 'ready' : 'poor';
    else if (parentOk && !reqOk) state = 'wave';
    // 3.0: 심연 각성은 최고 웨이브만큼만 올릴 수 있다 (골드로 끝없이 올려 폭주하지 않게)
    const cap = levelCap(p, n), capOk = lv < cap;
    if (!capOk && (state === 'ready' || state === 'poor')) state = 'wave';
    return { lv, state, cost, parentOk, reqOk, exclBlocked, maxed, cap, capOk };
  }
  function unlock(p, id) {
    const n = D.RNODE[id]; const s = nodeState(p, n);
    if (s.state !== 'ready') return false;
    p.gold -= s.cost; p.research[id] = s.lv + 1;
    if (n.eff.era) p.era = Math.max(p.era, n.eff.era);
    return true;
  }
  // 여러 레벨 한 번에: n번(또는 골드·최대 레벨이 허락하는 만큼) 올린다. 올린 횟수를 돌려준다.
  function unlockN(p, id, n = 1) { let k = 0; while (k < n && unlock(p, id)) k++; return k; }
  // 지금 골드로 몇 레벨 올릴 수 있는지 (실제로 올리지 않고 계산)
  function affordN(p, id, cap = Infinity) {
    const q = { ...p, research: { ...p.research } }; let k = 0;
    while (k < cap && unlock(q, id)) k++;
    return k;
  }
  const unlockedMinions = (p) => D.MINIONS.filter((m) => lvOf(p, m.node) > 0).map((m) => m.id);
  function speedMax(p) {
    let s = 2;
    if (lvOf(p, 't1') || p.bestWave >= 100) s = 3;
    if (lvOf(p, 't4') || p.bestWave >= 1000) s = 5;
    if (lvOf(p, 't10') || p.bestWave >= 3000) s = 10;
    return s;
  }

  // ───────── 장비 값 ─────────
  function itemStats(it, equipPct = 0) {
    const slot = D.SLOT[it.slot]; const out = {};
    for (const [k, kind, base] of slot.stats) {
      out[k] = kind === 'flat'
        ? base * D.GRADE_FLAT[it.g] * D.ERA_FLAT[it.era - 1] * (1 + 0.1 * it.lv) * (1 + equipPct)
        : base * D.gradePct(it.g) * D.eraPct(it.era) * (1 + 0.05 * it.lv) * (1 + equipPct);
    }
    return out;
  }
  const itemName = (it) => D.SLOT[it.slot].names[it.era - 1];

  // ───────── 능력치 ─────────
  function computeStats(p) {
    const a = {};
    const add = (k, v) => { a[k] = (a[k] || 0) + v; };
    let mulAtk = 1, mulHp = 1;
    for (const n of D.RESEARCH) {
      const lv = lvOf(p, n.id); if (!lv) continue;
      for (const [k, v] of Object.entries(n.eff)) {
        if (k === 'mulAtk') mulAtk *= Math.pow(1 + v, lv);
        else if (k === 'mulHp') mulHp *= Math.pow(1 + v, lv);
        else if (typeof v === 'number' && !['era', 'speed', 'mountSlot'].includes(k)) add(k, v * lv);
      }
    }
    // 도감 보유 효과: 가지고만 있어도 붙는다
    const dx = dexBonus(p); for (const k in dx) add(k, dx[k]);
    const equipPct = a.equipPct || 0;
    for (const key of Object.values(p.equip)) { const it = p.items[key]; if (!it) continue; for (const [k, v] of Object.entries(itemStats(it, equipPct))) add(k === 'atk' ? 'atkFlat' : k === 'hp' ? 'hpFlat' : k, v); }
    const famPct = a.famPct || 0;
    const fams = p.famEquip.map((k) => p.familiars[k]).filter(Boolean).slice(0, 1 + (a.famSlots || 0));
    const famActive = [], famPassive = [];
    for (const f of fams) {
      const def = D.FAMILIAR[f.id]; const pow = D.famPower(f) * (1 + famPct);
      const v = def.v * pow;
      ({ frostbat: () => add('slowChance', v), mimic: () => add('goldPct', v), gemcat: () => add('gemPct', v), shadowwolf: () => add('crit', v),
        skullturtle: () => add('dr', v), clockimp: () => add('minionAspd', v), pip: () => add('atkPct', v) }[f.id] || (() => famActive.push({ id: f.id, v, cd: def.cd })))();
      if (!def.cd) famPassive.push(f.id);
    }
    let mount = null;
    if (p.mountEquip && lvOf(p, 't3') && p.mounts[p.mountEquip]) {
      const m = D.MOUNT[p.mountEquip]; const lv = p.mounts[p.mountEquip];
      mount = { id: m.id, lv }; for (const [k, v] of Object.entries(m.eff(lv))) add(k, v);
    }
    const O = D.BAL.overlord, eraMul = D.BAL.eraAtk[p.era - 1];
    const atk = (O.atk + (a.atkFlat || 0)) * eraMul * (1 + (a.atkPct || 0)) * (1 + (a.finalAtk || 0)) * mulAtk;
    const hp = (O.hp + (a.hpFlat || 0)) * eraMul * (1 + (a.hpPct || 0)) * mulHp;
    return {
      atk, hp, aspd: Math.min(8, O.aspd * (1 + (a.aspdPct || 0))),
      crit: Math.min(0.9, O.crit + (a.crit || 0)), critDmg: O.critDmg + (a.critDmg || 0),
      bossDmg: a.bossDmg || 0, eliteCrit: a.eliteCrit || 0, doubleShot: Math.min(0.6, a.doubleShot || 0), multishot: a.multishot || 0,
      splash: a.splash || 0, frenzy: a.frenzy || 0, burn: a.burn || 0, slowChance: Math.min(0.6, a.slowChance || 0),
      chainChance: Math.min(0.6, a.chainChance || 0), dotPct: a.dotPct || 0, elemBurst: a.elemBurst || 0,
      regen: O.regen + (a.regenPct || 0), dr: Math.min(0.75, a.dr || 0), dodge: Math.min(0.5, a.dodge || 0), lifesteal: a.lifesteal || 0, shield: a.shield || 0, undying: a.undying || 0,
      goldPct: a.goldPct || 0, gemPct: a.gemPct || 0, eliteReward: a.eliteReward || 0, bossReward: a.bossReward || 0, settleBonus: a.settleBonus || 0,
      minionRatio: a.minionRatio || 0, minionAspd: a.minionAspd || 0, minionSlots: 3 + (a.minionSlots || 0), respawnHalf: !!a.respawnHalf,
      famSlots: 1 + (a.famSlots || 0), famActive, famPassive, noxDmg: a.noxDmg || 0, bomb: a.bomb || 0,
      equipPctRaw: equipPct, famPctRaw: famPct, mulAtk, mulHp,
      mineBonus: a.mineBonus || 0, offlineH: a.offlineH || 0, shopDisc: Math.min(0.5, a.shopDisc || 0), towerReward: a.towerReward || 0,
      bossTime: a.bossTime || 0, killsReq: a.killsReq || 0, towerDmg: a.towerDmg || 0, era: p.era, mount, speedMax: speedMax(p), minions: unlockedMinions(p),
    };
  }

  // ───────── 가챠 ─────────
  function rollGrade(lv, rnd) {
    const row = D.RATES[Math.min(D.GACHA.maxLevel, lv) - 1];
    let r = rnd() * 100;
    for (let g = 0; g < row.length; g++) { if (r < row[g]) return g; r -= row[g]; }
    return 0;
  }
  // 10회 단위는 10회 묶음 가격 (100회 = 10회 × 10)
  const pullCost = (count) => (count % 10 === 0 ? (D.GACHA.cost10 * count) / 10 : D.GACHA.cost1 * count);
  function pull(p, banner, count, rnd = Math.random) {
    const cost = pullCost(count);
    if (p.gems < cost) return null;
    p.gems -= cost;
    const b = p.gacha[banner]; const results = [];
    for (let k = 0; k < count; k++) {
      const g = rollGrade(b.lv, rnd);
      if (banner === 'equip') {
        const slots = D.SLOTS.filter((s) => !s.era || p.era >= s.era);
        const slot = slots[Math.floor(rnd() * slots.length)].id;
        const era = Math.max(D.SLOT[slot].era || 1, 1 + Math.floor(rnd() * p.era));
        const key = `${slot}:${era}:${g}`;
        if (p.items[key]) { p.items[key].n = (p.items[key].n || 0) + 1; results.push({ kind: 'equip', key, slot, era, g, dup: true }); }
        else { p.items[key] = { slot, era, g, lv: 0 }; results.push({ kind: 'equip', key, slot, era, g, dup: false }); }
      } else {
        const pool = D.FAMILIARS.filter((f) => f.era <= p.era);
        const id = pool[Math.floor(rnd() * pool.length)].id;
        const key = `${id}:${g}`;
        if (p.familiars[key]) { const exp = D.DUP_FAM_EXP[g]; const lvUp = famGainExp(p.familiars[key], exp); results.push({ kind: 'fam', key, id, g, dup: true, gain: exp, lvUp }); }
        else { p.familiars[key] = { id, g, lv: 1, exp: 0 }; results.push({ kind: 'fam', key, id, g, dup: false }); }
      }
      b.count++; b.total++;
      while (b.lv < D.GACHA.maxLevel && b.count >= D.GACHA.need(b.lv)) { b.count -= D.GACHA.need(b.lv); b.lv++; }
    }
    return results;
  }
  function famGainExp(f, exp) {
    const before = f.lv; f.exp += exp;
    while (f.lv < D.famMaxLv(f.g) && f.exp >= D.famExpNeed(f.lv)) { f.exp -= D.famExpNeed(f.lv); f.lv++; }
    if (f.lv >= D.famMaxLv(f.g)) f.exp = 0;
    return f.lv - before;
  }

  // ───────── 장비·사역마·탈것 조작 ─────────
  function equipItem(p, key) { const it = p.items[key]; if (!it) return; if (it.slot === 'module' && p.era < 2) return; p.equip[it.slot] = key; }
  function unequipSlot(p, slot) { delete p.equip[slot]; }
  function enhance(p, key) {
    const it = p.items[key]; if (!it || it.lv >= D.ENHANCE_MAX) return false;
    const c = D.enhanceCost(it); if (p.shards < c) return false;
    p.shards -= c; it.lv++; return true;
  }
  function enhanceN(p, key, n = 1) { let k = 0; while (k < n && enhance(p, key)) k++; return k; }
  function enhanceAfford(p, key, cap = Infinity) {
    const it = p.items[key]; if (!it) return 0; let lv = it.lv, s = p.shards, k = 0;
    while (k < cap && lv < D.ENHANCE_MAX) { const c = D.enhanceCost({ ...it, lv }); if (s < c) break; s -= c; lv++; k++; }
    return k;
  }
  // 한 부위에서 전투력이 가장 높아지는 장비. 지금 장비보다 나아야만 바꾼다.
  function bestItemFor(p, slot) {
    const cur = p.equip[slot] || null;
    let best = cur, bestV = cur ? power(p) : -1;
    for (const [key, it] of Object.entries(p.items)) {
      if (it.slot !== slot || key === cur) continue;
      p.equip[slot] = key; const v = power(p);
      if (v > bestV + 1e-9) { bestV = v; best = key; }
    }
    if (cur) p.equip[slot] = cur; else delete p.equip[slot];
    return best;
  }
  // 모든 부위를 전투력 기준으로 바꾼다. 바뀐 부위 목록을 돌려준다.
  function autoEquip(p) {
    const changed = [];
    for (let pass = 0; pass < 2; pass++) for (const s of D.SLOTS) {    // 부위끼리 서로 영향(장비 효율 연구 등)이 있어 두 번 본다
      if (s.era && p.era < s.era) continue;
      const k = bestItemFor(p, s.id);
      if (k && k !== p.equip[s.id]) { p.equip[s.id] = k; if (!changed.includes(s.id)) changed.push(s.id); }
    }
    return changed;
  }

  // ───────── 장비 합성 · 분해 ─────────
  // 같은 등급의 여분(중복으로 얻은 장비) K개 → 한 등급 위 장비 1개 (무작위 부위, 재료 중 가장 높은 시대).
  // 가진 장비 자체(1개째)는 재료로 쓰지 않는다.
  const spareOf = (p, g) => Object.values(p.items).reduce((s, it) => s + (it.g === g ? it.n || 0 : 0), 0);
  function synth(p, g, rnd = Math.random) {
    const need = D.SYNTH.need[g];
    if (!need || spareOf(p, g) < need) return null;
    const src = Object.values(p.items).filter((it) => it.g === g && it.n > 0).sort((a, b) => a.era - b.era || a.lv - b.lv);
    let left = need, era = 1;
    for (const it of src) { const k = Math.min(left, it.n); it.n -= k; left -= k; era = Math.max(era, it.era); if (!left) break; }
    const slots = D.SLOTS.filter((s) => (!s.era || p.era >= s.era) && era >= (s.era || 1));
    const slot = slots[Math.floor(rnd() * slots.length)].id, ng = g + 1, key = `${slot}:${era}:${ng}`;
    p.record.synth = (p.record.synth || 0) + 1;
    let dup = false;
    if (p.items[key]) { p.items[key].n = (p.items[key].n || 0) + 1; dup = true; } else p.items[key] = { slot, era, g: ng, lv: 0 };
    return { kind: 'equip', key, slot, era, g: ng, dup, synth: true };
  }
  // 한 등급을 가능한 만큼 합성. upTo를 주면 그 등급까지 연쇄로 올라간다.
  function synthAll(p, g, upTo = g, rnd = Math.random) {
    const out = [];
    for (let k = g; k <= upTo && k < D.SYNTH.need.length; k++) { let r; while ((r = synth(p, k, rnd))) out.push(r); }
    return out;
  }
  function dismantle(p, g) {
    let n = 0; for (const it of Object.values(p.items)) if (it.g === g && it.n) { n += it.n; it.n = 0; }
    const gain = n * D.DUP_SHARDS[g]; p.shards += gain; return { n, gain };
  }

  // ───────── 전투력 ─────────
  // 마왕·부하·사역마의 공격과 버티는 힘을 한 숫자로. 연구·장비·강화·사역마·탈것이 모두 반영된다.
  function combatPower(p, st = computeStats(p)) {
    const crit = 1 + st.crit * (st.critDmg - 1);
    const extra = 1 + st.doubleShot * 0.6 + st.multishot * 0.35 + st.splash * 0.5 + st.chainChance * 0.4 + st.bossDmg * 0.25
      + st.dotPct * 0.25 + st.burn * 0.3 + st.frenzy * 0.3 + st.elemBurst * 0.25 + st.noxDmg * 0.3 + st.bomb * 0.2 + st.slowChance * 0.3;
    const offense = st.atk * st.aspd * crit * extra;
    const minions = p.formation.length * st.atk * (0.5 + st.minionRatio) * (1 + st.minionAspd) * (st.respawnHalf ? 1.1 : 1);
    const fam = st.famActive.reduce((s, f) => s + st.atk * f.v / (f.cd || 1), 0);
    const defense = st.hp / (1 - st.dr) / (1 - st.dodge) * (1 + st.lifesteal + st.shield * 0.5 + st.undying * 0.3);
    const econ = 1 + st.goldPct * 0.05 + st.gemPct * 0.05 + st.settleBonus * 0.05;
    let rLv = 0; for (const id in p.research) if (id !== 'core') rLv += p.research[id];
    const mount = st.mount ? 1 + st.mount.lv * 0.01 : 1;
    return Math.round((offense * 10 + minions * 6 + fam * 6 + defense * 0.5) * econ * (1 + Math.min(rLv, 600) * 0.01) * mount);
  }
  const power = (p) => combatPower(p);
  function toggleFamiliar(p, key) {
    const i = p.famEquip.indexOf(key);
    if (i >= 0) { p.famEquip.splice(i, 1); return true; }
    const slots = computeStats(p).famSlots;
    const id = p.familiars[key].id;
    p.famEquip = p.famEquip.filter((k) => p.familiars[k] && p.familiars[k].id !== id);   // 같은 사역마는 하나만
    if (p.famEquip.length >= slots) p.famEquip.shift();
    p.famEquip.push(key); return true;
  }
  function buyMount(p, id) {
    const m = D.MOUNT[id]; if (!lvOf(p, 't3') || p.era < m.era || p.mounts[id]) return false;
    const c = D.mountUnlockCost(m); if (p.gold < c) return false;
    p.gold -= c; p.mounts[id] = 1; if (!p.mountEquip) p.mountEquip = id; return true;
  }
  function upgradeMount(p, id) {
    const m = D.MOUNT[id]; const lv = p.mounts[id]; if (!lv || lv >= D.MOUNT_MAX) return false;
    const c = D.mountLvCost(m, lv); if (p.gold < c) return false;
    p.gold -= c; p.mounts[id] = lv + 1; return true;
  }
  // 장비를 얻은 뒤: 설정이 켜져 있으면 전투력이 오르는 장비로 바꿔 낀다
  function afterGain(p) { return p.settings.autoEquip !== false ? autoEquip(p) : []; }
  // 사역마 자동 장착: 슬롯마다 전투력이 가장 많이 오르는 사역마 (같은 종류는 하나만)
  function autoFam(p) {
    const before = p.famEquip.slice(), slots = computeStats(p).famSlots, keys = Object.keys(p.familiars);
    // 종류마다 가장 강한 개체만 후보로
    const best = {}; for (const k of keys) { const f = p.familiars[k], b = best[f.id]; if (!b || D.famPower(f) > D.famPower(p.familiars[b])) best[f.id] = k; }
    const cand = Object.values(best); p.famEquip = [];
    for (let s = 0; s < slots; s++) {
      let pick = null, top = -1;
      for (const k of cand) { if (p.famEquip.includes(k)) continue; p.famEquip.push(k); const v = combatPower(p); p.famEquip.pop(); if (v > top) { top = v; pick = k; } }
      if (pick) p.famEquip.push(pick);
    }
    return p.famEquip.join() !== before.join();
  }
  function afterFam(p) { return p.settings.autoFam !== false ? autoFam(p) : false; }

  // ───────── 도감 (2.7) ─────────
  // 장비: 부위 × 시대 × 등급, 사역마: 종류 × 등급. 가진 적이 있으면 등록(지금 가진 것 기준).
  function dexOwned(p) {
    const out = [];
    for (const it of Object.values(p.items)) out.push('e:' + it.slot + ':' + it.era + ':' + it.g);
    for (const f of Object.values(p.familiars)) out.push('f:' + f.id + ':' + f.g);
    return out;
  }
  const dexGems = (key) => { const q = key.split(':'); return q[0] === 'e' ? D.DEX.equipGems[+q[3]] : D.DEX.famGems[+q[2]]; };
  function dexPos(key) {
    const q = key.split(':');
    if (q[0] === 'e') { const v = D.DEX.equipPos[+q[3]] * D.DEX.eraPos(+q[2]); return { atkPct: v, hpPct: v }; }
    const [k, v] = D.DEX.famPos[q[1]] || ['atkPct', 0.01]; return { [k]: v * D.FAM_GRADE[+q[2]] };
  }
  function dexBonus(p) { const o = {}; for (const key of dexOwned(p)) { const e = dexPos(key); for (const k in e) o[k] = (o[k] || 0) + e[k]; } return o; }
  const dexReady = (p) => dexOwned(p).filter((k) => !p.dex[k]);
  function claimDex(p, key) { if (p.dex[key] || !dexOwned(p).includes(key)) return 0; p.dex[key] = 1; const g = dexGems(key); earn(p, 0, g); return g; }
  function claimAllDex(p) { let g = 0; for (const k of dexReady(p)) g += claimDex(p, k); return g; }
  function setFormation(p, list) {
    const st = computeStats(p);
    p.formation = list.filter((id, i) => st.minions.includes(id) && list.indexOf(id) === i).slice(0, st.minionSlots);
  }

  // ───────── 실시간 재화 · 웨이브 진행 ─────────
  function earn(p, gold, gems) {
    p.gold += gold; p.gems += gems;
    p.record.goldEarned += gold; p.record.gemsEarned += gems;
  }
  // 보스를 넘은 웨이브 w → 다음 웨이브에서 파밍
  function reachWave(p, w) { p.wave = Math.max(1, w); p.bestWave = Math.max(p.bestWave, w); }
  const maxWaveOpen = (p) => Math.max(1, p.bestWave);                 // 지도로 갈 수 있는 가장 높은 웨이브

  // ───────── 용사의 탑 (2.6) ─────────
  // 처음 깬 층만 보상. 다음 층은 바로 위 한 층씩 열린다.
  function towerClear(p, f) {
    if (f !== p.tower + 1 || f > D.TOWER.floors) return null;
    const m = 1 + computeStats(p).towerReward;
    p.tower = f; const g = Math.round(D.TOWER.gold(f, p.bestWave) * m), gm = Math.round(D.TOWER.gems(f) * m); earn(p, g, gm);
    return { gold: g, gems: gm };
  }

  // ───────── 상점 (2.6): 골드 ↔ 보석 ─────────
  const today = (now = Date.now()) => { const d = new Date(now); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  function shopState(p, now) { if (p.shop.day !== today(now)) { p.shop.day = today(now); p.shop.buy = 0; } return p.shop; }
  const buyPrice = (p, now) => Math.round(D.SHOP.buyBase(p.bestWave) * Math.pow(D.SHOP.buyGrow, shopState(p, now).buy) * (1 - computeStats(p).shopDisc));
  function buyGems(p, now) {
    const sh = shopState(p, now); if (sh.buy >= D.SHOP.buyMax) return 0;
    const c = buyPrice(p, now); if (p.gold < c) return 0;
    p.gold -= c; p.gems += D.SHOP.pack; sh.buy++; return D.SHOP.pack;
  }
  function sellGems(p, times = 1) {
    const n = Math.min(times, Math.floor(p.gems / D.SHOP.pack)); if (n <= 0) return 0;
    const g = D.SHOP.sell(p.bestWave) * n; p.gems -= D.SHOP.pack * n; p.gold += g; return g;
  }

  // ───────── 광산 ─────────
  const mineOpen = (p) => p.bestWave >= D.MINE.unlockWave;
  function mineRate(p, st = computeStats(p)) { const b = 1 + st.mineBonus; return { gold: D.MINE.gold.rate(p.mine.gold, p.bestWave) * b, gems: D.MINE.gem.rate(p.mine.gem) * b }; }
  const mineCap = (p, st = computeStats(p)) => D.MINE.offlineCap + st.offlineH * 3600;
  // 마지막으로 캔 뒤 흐른 시간만큼 캔다 (최대 12시간). 캔 양을 돌려준다.
  function mineTick(p, now = Date.now()) {
    if (!mineOpen(p)) { p.mine.at = now; return { gold: 0, gems: 0, sec: 0 }; }
    if (!p.mine.at) p.mine.at = now;
    const st = computeStats(p);
    const sec = Math.min(mineCap(p, st), Math.max(0, (now - p.mine.at) / 1000)); p.mine.at = now;
    const r = mineRate(p, st), mul = 1 + st.settleBonus;
    const gold = r.gold * sec * mul; let gem = r.gems * sec * mul + (p.mine.gemFrac || 0);
    const gems = Math.floor(gem); p.mine.gemFrac = gem - gems;
    earn(p, gold, gems);
    return { gold, gems, sec };
  }
  function upgradeMine(p, kind, now = Date.now()) {
    const def = D.MINE[kind], lv = p.mine[kind];
    if (!mineOpen(p) || lv >= D.MINE.max) return false;
    const c = def.cost(lv); if (p.gold < c) return false;
    mineTick(p, now); p.gold -= c; p.mine[kind] = lv + 1; return true;
  }

  // ───────── 업적 ─────────
  function achValue(p, id) {
    const r = p.record;
    switch (id) {
      case 'wave': return p.bestWave;
      case 'kills': return r.normal + r.elite + r.boss;
      case 'elite': return r.elite;
      case 'boss': return r.boss;
      case 'research': { let s = 0; for (const k in p.research) if (k !== 'core') s += p.research[k]; return s; }
      case 'era': return p.era;
      case 'minions': return unlockedMinions(p).length;
      case 'pulls': return p.gacha.equip.total + p.gacha.fam.total;
      case 'grade': return Object.values(p.items).reduce((g, it) => Math.max(g, it.g), 0);
      case 'synth': return r.synth || 0;
      case 'famDex': return new Set(Object.values(p.familiars).map((f) => f.id)).size;
      case 'mine': return p.mine.gold + p.mine.gem;
      case 'tower': return p.tower;
      case 'dex': return dexOwned(p).length;
      case 'gold': return r.goldEarned;
      case 'cp': return combatPower(p);
    }
    return 0;
  }
  // 업적마다: 받은 단계 수, 지금 값, 받을 수 있는 단계 수와 보석
  function achList(p) {
    return D.ACH.map((a) => {
      const done = p.ach[a.id] || 0, v = achValue(p, a.id);
      let ready = 0, gems = 0;
      for (let i = done; i < a.steps.length && v >= a.steps[i][0]; i++) { ready++; gems += a.steps[i][1]; }
      return { def: a, done, value: v, ready, gems, next: a.steps[done] || null };
    });
  }
  const achReady = (p) => achList(p).reduce((s, a) => s + a.ready, 0);
  function claimAch(p, id) {
    const a = achList(p).find((x) => x.def.id === id); if (!a || !a.ready) return 0;
    p.ach[id] = a.done + a.ready; earn(p, 0, a.gems); return a.gems;
  }
  function claimAllAch(p) { let g = 0; for (const a of D.ACH) g += claimAch(p, a.id); return g; }

  // ───────── 정산 (5.3, 2.4 이전 방식 — 시험용으로만 남김) ─────────
  function calcReward(run, st) {
    const { wave, kills } = run;
    const e = kills.elite * (1 + st.eliteReward), b = kills.boss * (1 + st.bossReward);
    const gold = (wave * 20 + kills.normal * 3 + e * 15 + b * 150) * (1 + st.goldPct) * (1 + st.settleBonus);
    const gems = (10 + Math.floor(wave / 5) + Math.floor(kills.normal / 10) + e * 1 + b * 5) * (1 + st.gemPct) * (1 + st.settleBonus);
    return { gold: Math.round(gold), gems: Math.round(gems) };
  }
  function applyReward(p, run, reward) {
    if (run.settled) return false;                  // 중복 지급 방지 (5.2)
    run.settled = true;
    p.gold += reward.gold; p.gems += reward.gems; p.runs++;
    const newBest = run.wave > p.bestWave; p.bestWave = Math.max(p.bestWave, run.wave);
    p.record.normal += run.kills.normal; p.record.elite += run.kills.elite; p.record.boss += run.kills.boss;
    for (const [r, n] of Object.entries(run.raceKills)) p.record.race[r] = (p.record.race[r] || 0) + n;
    return newBest;
  }

  T.META = { setKey, newProfile, load, save, reset, exportCode, importCode, backupInfo, replaceProfile, restoreBackup, lvOf, nodeState, levelCap, unlock, unlockedMinions, speedMax, itemStats, itemName, computeStats,
    enhanceN, enhanceAfford, unlockN, affordN, pullCost, autoFam, afterFam, dexOwned, dexGems, dexPos, dexBonus, dexReady, claimDex, claimAllDex, mineCap, earn, reachWave, maxWaveOpen, towerClear, shopState, buyPrice, buyGems, sellGems, mineOpen, mineRate, mineTick, upgradeMine, achValue, achList, achReady, claimAch, claimAllAch, rollGrade, pull, equipItem, unequipSlot, enhance, autoEquip, afterGain, bestItemFor, spareOf, synth, synthAll, dismantle, combatPower, toggleFamiliar, buyMount, upgradeMount, setFormation, calcReward, applyReward };
})(typeof window !== 'undefined' ? (window.TLO = window.TLO || {}) : (global.TLO = global.TLO || {}));
