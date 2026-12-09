// 전장 그리기 (Canvas 2D). 시뮬레이션 상태를 읽기만 한다.
(function (T) {
  'use strict';
  const D = T.DATA, F = D.BAL.field;
  const ART = '../art/';

  // ───────── 그림 불러오기 ─────────
  function loadAssets(onDone) {
    const A = { enemy: {}, minion: {}, minionFront: {}, fam: {}, mount: {}, icon: {} };
    const list = [];
    const img = (src) => { const i = new Image(); list.push(new Promise((res) => { i.onload = res; i.onerror = () => { console.warn('그림 없음', src); res(); }; })); i.src = ART + src; return i; };
    for (const e of D.ENEMIES) A.enemy[e.id] = img(`sprites/enemies/${e.id}_walk.png`);
    for (const m of D.MINIONS) { A.minion[m.id] = img(`sprites/minions/${m.id}_idle_back.png`); A.minionFront[m.id] = img(`sprites/minions/${m.id}_idle.png`); }
    for (const f of D.FAMILIARS) A.fam[f.id] = img(`sprites/familiars/fam_${f.id}.png`);
    for (const m of D.MOUNTS) A.mount[m.id] = img(`sprites/mounts/mount_${m.id}.png`);
    for (const s of D.SLOTS) A.icon[s.id] = img(`sprites/icons/slot_${s.id}.png`);
    A.ovIdle = img('sprites/overlord_chibi_idle_back.png'); A.ovCast = img('sprites/overlord_chibi_cast_back.png');
    A.ovFront = img('sprites/overlord_chibi_idle.png');
    A.nox = img('sprites/nox_chibi_float.png'); A.fireball = img('sprites/overlord_fireball.png');
    A.skeleton = img('sprites/minions/skeleton_soldier.png');
    Promise.all(list).then(() => onDone(A));
    return A;
  }

  // 2.7: 큰 수는 한국식 단위 (만 · 억 · 조 · 경 · 해 · 자 · 양 · 구 · 간 · 정 · 재 · 극)
  const KU = ['', '만', '억', '조', '경', '해', '자', '양', '구', '간', '정', '재', '극', '항하사', '아승기', '나유타', '불가사의', '무량대수'];
  // 짧게 (전장 피해 숫자): 1.2억, 345조
  const fmt = (v) => {
    if (!(v >= 1e4)) return Math.round(v || 0).toString();
    const i = Math.min(KU.length - 1, Math.floor(Math.log10(v) / 4)), x = v / Math.pow(1e4, i);
    return (x < 10 ? x.toFixed(1).replace(/.0$/, '') : Math.floor(x)) + KU[i];
  };
  // 두 단위까지 (화면 숫자): 9999경 9999조, 1234만 5678
  const kfmt = (v) => {
    v = Math.floor(v || 0); if (v < 1e4) return v.toLocaleString('ko-KR');
    const i = Math.min(KU.length - 1, Math.floor(Math.log10(v) / 4)), u = Math.pow(1e4, i);
    let hi = Math.floor(v / u), lo = Math.floor((v - hi * u) / (u / 1e4));
    if (hi >= 1e4) { hi = Math.floor(hi); lo = 0; }
    return (hi >= 1e4 ? hi.toLocaleString('ko-KR') : String(hi)) + KU[i] + (lo > 0 ? ' ' + lo + KU[i - 1] : '');
  };

  // ───────── 배경 (시대마다 한 번만 그린다) ─────────
  const ERA_SKY = [['#120C1C', '#1C1428', '#241A2E'], ['#0F0D22', '#181634', '#20203A'], ['#0D1220', '#14202C', '#1C2A32'], ['#11100F', '#1E1A18', '#2A2420'], ['#0A0718', '#160F2C', '#1E1436']];
  function drawBackground(era) {
    const cv = document.createElement('canvas'); cv.width = F.w; cv.height = F.h;
    const c = cv.getContext('2d'); const r = T.rng(1000 + era); const sky = ERA_SKY[era - 1];
    // 대지
    const g = c.createLinearGradient(0, 0, 0, F.wallY); g.addColorStop(0, sky[0]); g.addColorStop(0.18, sky[1]); g.addColorStop(1, sky[2]);
    c.fillStyle = g; c.fillRect(0, 0, F.w, F.h);
    // 먼 지평선: 용사 왕국의 첨탑 실루엣
    c.fillStyle = 'rgba(60,46,86,.55)';
    for (let x = 0; x < F.w; x += 6) { const h = 30 + Math.sin(x * 0.004) * 14 + Math.sin(x * 0.017) * 6; c.fillRect(x, F.horizon - h, 6, h); }
    c.fillStyle = 'rgba(40,30,60,.85)';
    for (let k = 0; k < Math.round(F.w / 210); k++) { const x = 60 + k * 210 + r() * 80, w = 14 + r() * 14, h = 40 + r() * 50, Y = F.horizon; c.fillRect(x, Y - h, w, h); c.beginPath(); c.moveTo(x - 4, Y - h); c.lineTo(x + w / 2, Y - h - 26); c.lineTo(x + w + 4, Y - h); c.fill(); }
    // 깃발의 금빛 점
    c.fillStyle = 'rgba(242,200,91,.5)'; for (let k = 0; k < 14; k++) c.fillRect(40 + r() * (F.w - 80), F.horizon - 60 + r() * 40, 2, 2);
    // 안개 띠
    const fog = c.createLinearGradient(0, F.horizon - 20, 0, F.horizon + 100); fog.addColorStop(0, 'rgba(180,156,255,.10)'); fog.addColorStop(1, 'rgba(180,156,255,0)'); c.fillStyle = fog; c.fillRect(0, F.horizon - 20, F.w, 120);
    // 땅 질감: 흙길·풀·돌 (도트 크기 4)
    for (let k = 0; k < 2600; k++) {
      const x = Math.floor(r() * F.w / 4) * 4, y = F.horizon + 12 + Math.floor(r() * (F.wallY - F.horizon - 12) / 4) * 4, t = r();
      c.fillStyle = t < 0.5 ? 'rgba(10,8,16,.35)' : t < 0.8 ? 'rgba(90,70,120,.18)' : 'rgba(80,110,60,.20)';
      c.fillRect(x, y, 4, 4);
    }
    for (let k = 0; k < 90; k++) { // 풀 무더기
      const x = r() * F.w, y = F.horizon + 30 + r() * (F.wallY - F.horizon - 80); c.fillStyle = 'rgba(70,96,58,.45)';
      c.fillRect(x, y, 4, 8); c.fillRect(x + 6, y + 2, 4, 6); c.fillRect(x - 6, y + 3, 4, 5);
    }
    for (let k = 0; k < 26; k++) { // 바위
      const x = r() * F.w, y = F.horizon + 40 + r() * (F.wallY - F.horizon - 120), w = 12 + r() * 22;
      c.fillStyle = '#2C2438'; c.fillRect(x, y, w, w * 0.6); c.fillStyle = '#3E3450'; c.fillRect(x + 2, y, w - 6, 4); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(x, y + w * 0.6, w, 4);
    }
    // 부러진 검과 해골 (앞선 용사들의 흔적)
    for (let k = 0; k < 10; k++) {
      const x = r() * F.w, y = F.horizon + 250 + r() * (F.wallY - F.horizon - 330); c.fillStyle = '#7C7890'; c.fillRect(x, y, 3, 18); c.fillStyle = '#4E4660'; c.fillRect(x - 5, y + 14, 13, 3);
      if (r() < 0.6) { c.fillStyle = '#C9C1B0'; c.fillRect(x + 14, y + 10, 8, 6); c.fillStyle = '#1A1524'; c.fillRect(x + 15, y + 12, 2, 2); c.fillRect(x + 19, y + 12, 2, 2); }
    }
    // 성벽 앞 해자 그림자
    const sh = c.createLinearGradient(0, F.wallY - 70, 0, F.wallY); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.45)'); c.fillStyle = sh; c.fillRect(0, F.wallY - 70, F.w, 70);
    // ── 마왕성 성벽 ──
    const W = F.wallY;
    c.fillStyle = '#17121F'; c.fillRect(0, W + 26, F.w, F.h - W);
    // 앞면 석재
    for (let y = W; y < W + 70; y += 14) for (let x = ((y - W) / 14) % 2 ? -24 : 0; x < F.w; x += 48) {
      const sh2 = r(); c.fillStyle = sh2 < 0.3 ? '#2A2236' : sh2 < 0.7 ? '#30283E' : '#362D46'; c.fillRect(x + 1, y + 1, 46, 12);
      c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(x + 1, y + 1, 46, 2);
    }
    // 흉벽 (총안)
    for (let x = 0; x < F.w; x += 64) {
      c.fillStyle = '#3B3150'; c.fillRect(x + 4, W - 28, 40, 30); c.fillStyle = '#4A3F62'; c.fillRect(x + 4, W - 28, 40, 4);
      c.fillStyle = '#231C2E'; c.fillRect(x + 4, W - 2, 40, 4);
    }
    c.fillStyle = '#100C16'; c.fillRect(0, W + 68, F.w, 6);
    // 성벽 위 통로
    const walk = c.createLinearGradient(0, W + 74, 0, F.h); walk.addColorStop(0, '#221B2D'); walk.addColorStop(1, '#120E1A'); c.fillStyle = walk; c.fillRect(0, W + 74, F.w, F.h - W - 74);
    for (let y = W + 80; y < F.h; y += 20) for (let x = ((y / 20) | 0) % 2 ? -30 : 0; x < F.w; x += 60) { c.fillStyle = 'rgba(255,255,255,.025)'; c.fillRect(x + 2, y, 56, 18); }
    // 보라색 균열 (마왕의 힘이 스민 성벽)
    c.strokeStyle = 'rgba(123,77,255,.55)'; c.lineWidth = 2;
    for (let k = 0; k < 12; k++) { let x = r() * F.w, y = W + 8; c.beginPath(); c.moveTo(x, y); for (let s = 0; s < 4; s++) { x += (r() - 0.5) * 18; y += 8 + r() * 8; c.lineTo(x, y); } c.stroke(); }
    // 깃발 (마왕군 문장)
    for (const x of [0.1, 0.32, 0.64, 0.86].map((k) => Math.round(F.w * k))) {
      c.fillStyle = '#4E4660'; c.fillRect(x, W - 92, 4, 70);
      c.fillStyle = '#5A1A2E'; c.fillRect(x + 4, W - 90, 34, 44); c.beginPath(); c.moveTo(x + 4, W - 46); c.lineTo(x + 21, W - 34); c.lineTo(x + 38, W - 46); c.fill();
      c.fillStyle = '#7B4DFF'; c.fillRect(x + 17, W - 80, 8, 8); c.fillRect(x + 13, W - 72, 16, 4); c.fillStyle = '#B49CFF'; c.fillRect(x + 19, W - 78, 4, 4);
    }
    return cv;
  }

  // ───────── 효과 ─────────
  class FX {
    constructor() { this.list = []; this.nums = []; this.shake = 0; this.flash = 0; }
    add(o) { if (this.list.length < 600) this.list.push(o); }
  }

  class Renderer {
    constructor(canvas, A, opts) {
      this.cv = canvas; this.c = canvas.getContext('2d'); this.A = A; this.opts = opts || {};
      this.c.imageSmoothingEnabled = false; this.bgEra = 0; this.bg = null; this.fx = new FX(); this.time = 0; this.healN = 0;
    }
    setOptions(o) { Object.assign(this.opts, o); }
    // 피격 섬광용 흰 실루엣 (getImageData 없이 합성으로 만든다 → file:// 에서도 동작)
    white(img) {
      if (!this.whites) this.whites = new Map();
      let w = this.whites.get(img);
      if (!w && img && img.naturalWidth) {
        w = document.createElement('canvas'); w.width = img.naturalWidth; w.height = img.naturalHeight;
        const g = w.getContext('2d'); g.drawImage(img, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, w.width, w.height);
        this.whites.set(img, w);
      }
      return w;
    }
    // 시뮬레이션 사건 → 화면 효과
    handle(evs) {
      const fx = this.fx, rm = this.opts.reduceMotion;
      for (const e of evs) {
        switch (e.type) {
          case 'dmg': if (this.opts.dmgNumbers !== false && fx.nums.length < 90) fx.nums.push({ x: e.x + (Math.random() - 0.5) * 24, y: e.y, v: e.v, crit: e.crit, src: e.src, t: 0, ttl: e.crit ? 0.9 : 0.6 }); break;
          case 'miss': fx.nums.push({ x: e.x, y: e.y, txt: '회피', t: 0, ttl: 0.6, color: '#A79DB8' }); break;
          case 'block': fx.nums.push({ x: e.x, y: e.y, txt: '막힘', t: 0, ttl: 0.6, color: '#FFE07A' }); break;
          case 'death': {
            const en = e.e, big = en.isBoss, n = big ? 40 : en.tier === 'elite' ? 16 : 8;
            for (let k = 0; k < n; k++) { const a = Math.random() * Math.PI * 2, s = (big ? 220 : 120) * (0.4 + Math.random()); fx.add({ k: 'px', x: en.x, y: en.y - 16 * en.scale / 2, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, t: 0, ttl: 0.5 + Math.random() * 0.3, color: k % 3 ? '#B49CFF' : '#ECE6F5', size: big ? 6 : 4 }); }
            fx.add({ k: 'soul', x: en.x, y: en.y - 20, t: 0, ttl: 0.9 });
            if (big) { fx.add({ k: 'ring', x: en.x, y: en.y, r: 220, t: 0, ttl: 0.7, color: '#FF4D5E', w: 6 }); if (!rm) fx.shake = 0.5; fx.flash = 0.25; }
            break; }
          case 'boom': fx.add({ k: 'ring', x: e.x, y: e.y, r: e.r, t: 0, ttl: e.big ? 0.55 : 0.4, color: e.color, w: e.big ? 6 : 4, fill: true }); if (e.big && !rm) fx.shake = Math.max(fx.shake, 0.15); break;
          case 'line': fx.add({ k: 'line', ...e, t: 0, ttl: e.beam ? 0.25 : 0.16 }); break;
          case 'earrow': fx.add({ k: 'arrow', ...e, t: 0, ttl: 0.35 }); break;
          case 'slash': fx.add({ k: 'slash', x: e.x, y: e.y, color: e.color, t: 0, ttl: 0.22, a: Math.random() * 6 }); break;
          case 'heal': if (this.healN < 6) { this.healN++; fx.add({ k: 'ring', x: e.x, y: e.y, r: e.r * 0.6, t: 0, ttl: 0.5, color: 'rgba(123,227,62,.55)', w: 2, up: true, heal: true }); } break;
          case 'frost': fx.add({ k: 'ring', x: e.x, y: e.y - 16, r: 34, t: 0, ttl: 0.35, color: '#9CD0FF', w: 3 }); break;
          case 'execute': fx.add({ k: 'slash', x: e.x, y: e.y - 20, color: '#FF4D5E', t: 0, ttl: 0.4, a: 0.7, big: true }); fx.nums.push({ x: e.x, y: e.y - 60, txt: '처형', t: 0, ttl: 0.9, color: '#FF4D5E', big: true }); break;
          case 'blink': fx.add({ k: 'ring', x: e.x, y: e.y - 20, r: 30, t: 0, ttl: 0.25, color: '#7B4DFF', w: 3 }); break;
          case 'taunt': fx.add({ k: 'ring', x: e.x, y: e.y - 20, r: 120, t: 0, ttl: 0.5, color: '#FFB23F', w: 3 }); break;
          case 'overload': fx.add({ k: 'ring', x: e.x, y: e.y - 30, r: 60, t: 0, ttl: 0.5, color: '#36E2D2', w: 4 }); break;
          case 'mdeath': for (let k = 0; k < (e.small ? 5 : 12); k++) { const a = Math.random() * 6.28; fx.add({ k: 'px', x: e.x, y: e.y - 20, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90 - 40, t: 0, ttl: 0.5, color: '#C9C1B0', size: 4 }); } break;
          case 'mrevive': fx.add({ k: 'ring', x: e.x, y: e.y, r: 50, t: 0, ttl: 0.5, color: '#B49CFF', w: 3, up: true }); break;
          case 'down': fx.add({ k: 'ring', x: F.overlordX, y: F.overlordY - 40, r: 160, t: 0, ttl: 0.8, color: '#FF4D5E', w: 6 }); if (!rm) fx.shake = 0.4; break;
          case 'revive': case 'shield': case 'undying': fx.add({ k: 'ring', x: F.overlordX, y: F.overlordY - 40, r: 110, t: 0, ttl: 0.6, color: e.type === 'undying' ? '#FFE07A' : '#36E2D2', w: 4, up: true }); break;
          case 'ehit': if (Math.random() < 0.3) fx.add({ k: 'px', x: e.x, y: e.y, vx: (Math.random() - 0.5) * 80, vy: -60, t: 0, ttl: 0.3, color: '#FF4D5E', size: 3 }); break;
        }
      }
    }

    draw(b, realDt, simDt) {
      const c = this.c, A = this.A, fx = this.fx; this.time += realDt;
      if (this.bgEra !== b.st.era) { this.bg = drawBackground(b.st.era); this.bgEra = b.st.era; }
      c.save();
      if (fx.shake > 0) { fx.shake -= realDt; const s = 8 * fx.shake; c.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s); }
      c.drawImage(this.bg, 0, 0);
      this.drawAreas(b);
      // 깊이 정렬: 적·부하·해골병을 y로 정렬
      const objs = [];
      for (const e of b.enemies) if (!e.dead && e.y > -80) objs.push(e);
      objs.sort((a, b2) => a.y - b2.y);
      for (const e of objs) this.drawEnemy(e);
      for (const k of b.skeletons) this.drawSkeleton(k);
      this.drawCircle(b);
      for (const m of b.minions) this.drawMinion(m);
      this.drawOverlord(b);
      this.drawFams(b);
      this.drawNox(b);
      this.drawProj(b);
      this.drawFx(realDt, simDt);
      c.restore();
      const band = c.createLinearGradient(0, 0, 0, 230); band.addColorStop(0, 'rgba(10,8,16,.82)'); band.addColorStop(1, 'rgba(10,8,16,0)'); c.fillStyle = band; c.fillRect(0, 0, F.w, 230);
      if (fx.flash > 0) { fx.flash -= realDt; c.fillStyle = `rgba(255,255,255,${Math.max(0, fx.flash) * 0.8})`; c.fillRect(0, 0, F.w, F.h); }
      // 위험할 때 화면 가장자리 붉은 기운
      if (b.alive >= 900) { const a = 0.18 + 0.1 * Math.sin(this.time * 6); const g = c.createRadialGradient(F.w / 2, F.h / 2, 500, F.w / 2, F.h / 2, 1150); g.addColorStop(0, 'rgba(255,77,94,0)'); g.addColorStop(1, `rgba(255,77,94,${a})`); c.fillStyle = g; c.fillRect(0, 0, F.w, F.h); }
    }

    sheet(img, frames, fw, fh, i, x, y, s, flip) {
      if (!img || (img.tagName === 'IMG' && (!img.complete || !img.naturalWidth))) return;
      const c = this.c, w = fw * s, h = fh * s;
      if (flip) { c.save(); c.translate(x, y); c.scale(-1, 1); c.drawImage(img, (i % frames) * fw, 0, fw, fh, -w / 2, -h, w, h); c.restore(); }
      else c.drawImage(img, (i % frames) * fw, 0, fw, fh, Math.round(x - w / 2), Math.round(y - h), w, h);
    }

    drawEnemy(e) {
      const c = this.c, d = e.def, s = e.scale, size = d.size;
      const fps = e.isBoss ? 6 : 8, moving = e.y < e.stopY && !e.blocked && e.stunT <= 0;
      const fr = moving || d.motion === 'float' ? Math.floor(e.anim * fps) % 4 : Math.floor(e.anim * 2) % 2;
      const top = e.y - size * s;
      // 그림자
      c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(e.x, e.y - 2, size * s * 0.32, size * s * 0.1, 0, 0, 6.283); c.fill();
      if (e.isBoss) { // 붉은 고리
        c.strokeStyle = '#FF4D5E'; c.lineWidth = 3; c.globalAlpha = 0.6 + 0.3 * Math.sin(this.time * 4);
        c.beginPath(); c.ellipse(e.x, e.y - 2, size * s * 0.42, size * s * 0.14, 0, 0, 6.283); c.stroke(); c.globalAlpha = 1;
      }
      if (e.shieldOn && e.shieldT < 1) { c.fillStyle = 'rgba(255,224,122,.25)'; c.strokeStyle = '#FFE07A'; c.lineWidth = 2; c.beginPath(); c.arc(e.x, e.y - size * s * 0.5, size * s * 0.55, 0, 6.283); c.fill(); c.stroke(); }
      const stealth = e.stealth && e.y <= F.stealthY;
      if (stealth) c.globalAlpha = 0.35;
      this.sheet(this.A.enemy[d.id], 4, size, size, fr, e.x, e.y + 2 * s, s);
      if (e.flash > 0) { c.globalAlpha = 0.75; this.sheet(this.white(this.A.enemy[d.id]), 4, size, size, fr, e.x, e.y + 2 * s, s); c.globalAlpha = 1; }
      if (stealth) c.globalAlpha = 1;
      // 상태 표시 (발밑 점)
      let dx = -10;
      const dot = (col) => { c.fillStyle = col; c.fillRect(e.x + dx, e.y + 4, 6, 6); dx += 8; };
      if (e.burnT > 0) dot('#FF8A1F'); if (e.slowT > 0 && e.slowF) dot('#9CD0FF'); if (e.curseT > 0) dot('#7BE33E'); if (e.poisonT > 0) dot('#A3E635'); if (e.voidT > 0) dot('#7B4DFF');
      // 등급 표시
      if (e.tier === 'elite') { c.fillStyle = '#FFB23F'; c.beginPath(); c.moveTo(e.x, top - 14); c.lineTo(e.x + 8, top - 2); c.lineTo(e.x - 8, top - 2); c.fill(); }
      if (e.isBoss) { // 왕관
        const cy = top - 10; c.fillStyle = '#F2C85B';
        c.beginPath(); c.moveTo(e.x - 18, cy); c.lineTo(e.x - 18, cy - 14); c.lineTo(e.x - 9, cy - 6); c.lineTo(e.x, cy - 18); c.lineTo(e.x + 9, cy - 6); c.lineTo(e.x + 18, cy - 14); c.lineTo(e.x + 18, cy); c.fill();
        c.fillStyle = '#FF4D5E'; c.fillRect(e.x - 3, cy - 8, 6, 6);
      }
      // 체력 막대 (다친 적만)
      if (e.hp < e.maxHp && !e.isBoss) {
        const w = Math.max(28, size * s * 0.5), y = top - (e.tier === 'elite' ? 20 : 6);
        c.fillStyle = 'rgba(18,14,26,.85)'; c.fillRect(e.x - w / 2 - 1, y - 1, w + 2, 6);
        c.fillStyle = e.tier === 'elite' ? '#FFB23F' : '#FF4D5E'; c.fillRect(e.x - w / 2, y, w * Math.max(0, e.hp / e.maxHp), 4);
      }
    }
    drawSkeleton(k) {
      const fr = Math.floor(k.anim * 4) % 2; this.c.globalAlpha = Math.min(1, k.t);
      this.sheet(this.A.skeleton, 2, 24, 24, fr, k.x, k.y + 4, 2); this.c.globalAlpha = 1;
    }
    drawCircle(b) { // 마왕 발밑 마법진
      const c = this.c, x = b.ov.x, y = b.ov.y - 4, t = this.time;
      c.save(); c.translate(x, y); c.scale(1, 0.32);
      c.strokeStyle = b.ov.down > 0 ? 'rgba(255,77,94,.5)' : 'rgba(123,77,255,.7)'; c.lineWidth = 3;
      c.beginPath(); c.arc(0, 0, 120, 0, 6.283); c.stroke();
      c.rotate(t * 0.4); c.lineWidth = 2; c.setLineDash([10, 12]); c.beginPath(); c.arc(0, 0, 100, 0, 6.283); c.stroke(); c.setLineDash([]);
      c.beginPath(); for (let k = 0; k < 6; k++) { const a = k * 2.0944 * 2; c.lineTo(Math.cos(a) * 100, Math.sin(a) * 100); } c.closePath(); c.stroke();
      c.restore();
    }
    drawMinion(m) {
      const c = this.c;
      if (m.dead) { // 재등장 대기: 희미한 표식
        c.fillStyle = 'rgba(123,77,255,.25)'; c.beginPath(); c.ellipse(m.hx, m.hy, 26, 8, 0, 0, 6.283); c.fill();
        c.fillStyle = '#A79DB8'; c.font = '600 16px "Chakra Petch", sans-serif'; c.textAlign = 'center'; c.fillText(Math.ceil(m.respawnT) + 's', m.hx, m.hy - 12); return;
      }
      c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(m.x, m.y - 2, 22, 7, 0, 0, 6.283); c.fill();
      if (m.tauntT > 0) { c.strokeStyle = 'rgba(255,178,63,.6)'; c.lineWidth = 2; c.beginPath(); c.ellipse(m.x, m.y, 60, 20, 0, 0, 6.283); c.stroke(); }
      if (m.overT > 0) { c.fillStyle = 'rgba(54,226,210,.25)'; c.beginPath(); c.arc(m.x, m.y - 32, 36, 0, 6.283); c.fill(); }
      if (m.stopT > 0) c.globalAlpha = 0.6;
      this.sheet(this.A.minion[m.def.id], 4, 32, 32, Math.floor(m.anim * 6), m.x, m.y + 4, 2);
      if (m.flash > 0) { c.globalAlpha = 0.7; this.sheet(this.white(this.A.minion[m.def.id]), 4, 32, 32, Math.floor(m.anim * 6), m.x, m.y + 4, 2); }
      c.globalAlpha = 1;
      if (m.hp < m.maxHp) { c.fillStyle = 'rgba(18,14,26,.85)'; c.fillRect(m.x - 21, m.y - 72, 42, 6); c.fillStyle = '#8CFF3F'; c.fillRect(m.x - 20, m.y - 71, 40 * m.hp / m.maxHp, 4); }
    }
    drawOverlord(b) {
      const c = this.c, ov = b.ov, A = this.A, x = ov.x; let y = ov.y;
      const down = ov.down > 0;
      if (down) c.globalAlpha = 0.45 + 0.15 * Math.sin(this.time * 8);
      const mt = b.st.mount;
      if (mt) { // 탈것 위에 탄다 (탈것 앵커 28,14)
        const bob = Math.floor(this.time * 3) % 2;
        this.sheet(A.mount[mt.id], 2, 56, 40, bob, x, y + 14, 3);
        y = y + 14 - (40 - 14) * 3 + 4 + bob * 3;
      }
      const cast = ov.castT > 0 && !down;
      // 마왕 뒤 보랏빛 기운 (어두운 성벽 위에서도 잘 보이게)
      const gl = c.createRadialGradient(x, y - 70, 10, x, y - 70, 120); gl.addColorStop(0, 'rgba(123,77,255,.45)'); gl.addColorStop(1, 'rgba(123,77,255,0)');
      c.fillStyle = gl; c.fillRect(x - 130, y - 190, 260, 240);
      if (cast) this.sheet(A.ovCast, 4, 48, 48, Math.min(3, Math.floor((0.33 - ov.castT) / 0.33 * 4)), x, y + 6, 3);
      else this.sheet(A.ovIdle, 4, 48, 48, Math.floor(this.time * 6), x, y + 6, 3);
      c.globalAlpha = 1;
      // 체력 막대 (마왕 발밑)
      const w = 180, by = ov.y + 30;
      c.fillStyle = 'rgba(18,14,26,.9)'; c.fillRect(x - w / 2 - 2, by - 2, w + 4, 14);
      c.fillStyle = down ? '#6E6380' : ov.hp / ov.maxHp < 0.3 ? '#FF4D5E' : '#B49CFF'; c.fillRect(x - w / 2, by, w * (down ? 1 - ov.down / D.BAL.downTime : ov.hp / ov.maxHp), 10);
      if (ov.shield > 0) { c.fillStyle = 'rgba(54,226,210,.8)'; c.fillRect(x - w / 2, by, Math.min(w, w * ov.shield / ov.maxHp), 4); }
      if (down) { c.fillStyle = '#FF4D5E'; c.font = '700 22px "Noto Sans KR", sans-serif'; c.textAlign = 'center'; c.lineWidth = 4; c.strokeStyle = '#0E0B14'; c.strokeText(`재정비 ${ov.down.toFixed(1)}초`, x, by - 175); c.fillText(`재정비 ${ov.down.toFixed(1)}초`, x, by - 175); }
    }
    drawFams(b) {
      const c = this.c; let i = 0;
      for (const f of b.fams) {
        const fx = b.ov.x + Math.cos(f.ang) * 90, fy = b.ov.y - 70 + Math.sin(f.ang) * 24;
        this.sheet(this.A.fam[f.id], 2, 24, 24, Math.floor(this.time * 4 + i), fx, fy + Math.sin(this.time * 3 + i) * 3, 2); i++;
      }
      // 패시브 사역마도 마왕 곁에 보인다
      if (b.passiveFams) for (const id of b.passiveFams) { const a = this.time * 0.8 + i * 2.1; this.sheet(this.A.fam[id], 2, 24, 24, Math.floor(this.time * 4 + i), b.ov.x + Math.cos(a) * 110, b.ov.y - 40 + Math.sin(a) * 20, 2); i++; }
    }
    drawNox(b) {
      const n = b.nox, bob = Math.sin(this.time * 2.4) * 6;
      const c = this.c; c.fillStyle = 'rgba(54,226,210,.18)'; c.beginPath(); c.arc(n.x, n.y + bob - 24, 30, 0, 6.283); c.fill();
      this.sheet(this.A.nox, 2, 16, 16, Math.floor(this.time * 3), n.x, n.y + bob, 3);
    }
    drawProj(b) {
      const c = this.c;
      for (const p of b.proj) {
        if (p.delay > 0) continue;
        if (p.kind === 'fire') {
          c.save(); c.translate(p.x, p.y); c.rotate((p.ang || -1.57) + 1.57);
          const col = ['#FF8A1F', '#B49CFF', '#36E2D2', '#FFE07A', '#F4F1FF'][p.era - 1];
          c.fillStyle = col; c.globalAlpha = 0.35; c.fillRect(-5, 6, 10, 22); c.globalAlpha = 1;
          this.sheet(this.A.fireball, 2, 12, 12, Math.floor(this.time * 12), 0, 12, 2.5); c.restore();
        } else if (p.kind === 'arrow') { const a = p.ang || -1.57; c.strokeStyle = '#7BE33E'; c.lineWidth = 3; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - Math.cos(a) * 22, p.y - Math.sin(a) * 22); c.stroke(); }
        else if (p.kind === 'orb') { c.fillStyle = 'rgba(123,77,255,.35)'; c.beginPath(); c.arc(p.x, p.y, 18, 0, 6.283); c.fill(); c.fillStyle = '#B49CFF'; c.beginPath(); c.arc(p.x, p.y, 9, 0, 6.283); c.fill(); c.fillStyle = '#120E1A'; c.fillRect(p.x - 3, p.y - 3, 6, 6); }
        else if (p.kind === 'soul') { c.fillStyle = 'rgba(123,227,62,.4)'; c.beginPath(); c.arc(p.x, p.y, 10, 0, 6.283); c.fill(); c.fillStyle = '#C8F7A0'; c.fillRect(p.x - 3, p.y - 3, 6, 6); }
        else if (p.kind === 'fox') { c.fillStyle = 'rgba(255,138,31,.4)'; c.beginPath(); c.arc(p.x, p.y, 12, 0, 6.283); c.fill(); c.fillStyle = '#FFE07A'; c.fillRect(p.x - 4, p.y - 4, 8, 8); }
      }
    }
    drawAreas(b) {
      const c = this.c;
      for (const a of b.areas) {
        const al = Math.min(1, a.t) * (0.25 + 0.08 * Math.sin(this.time * 6));
        c.fillStyle = a.kind === 'poison' ? `rgba(163,230,53,${al})` : `rgba(123,77,255,${al})`;
        c.beginPath(); c.ellipse(a.x, a.y, a.r, a.r * 0.4, 0, 0, 6.283); c.fill();
      }
    }
    drawFx(dt, simDt) {
      const c = this.c, fx = this.fx;
      for (let i = fx.list.length - 1; i >= 0; i--) {
        const f = fx.list[i]; f.t += dt; const p = f.t / f.ttl;
        if (p >= 1) { if (f.heal) this.healN--; fx.list.splice(i, 1); continue; }
        if (f.k === 'px') { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 300 * dt; c.globalAlpha = 1 - p; c.fillStyle = f.color; c.fillRect(f.x, f.y, f.size, f.size); }
        else if (f.k === 'soul') { c.globalAlpha = 1 - p; c.fillStyle = '#B49CFF'; const y = f.y - p * 50; c.fillRect(f.x - 4, y - 4, 8, 8); c.fillStyle = '#ECE6F5'; c.fillRect(f.x - 2, y - 2, 4, 4); }
        else if (f.k === 'ring') {
          const r = f.r * (f.up ? 1 : 0.4 + 0.6 * p); c.globalAlpha = 1 - p; c.strokeStyle = f.color; c.lineWidth = f.w;
          c.beginPath(); c.ellipse(f.x, f.y - (f.up ? p * 20 : 0), r, r * 0.45, 0, 0, 6.283); c.stroke();
          if (f.fill) { c.globalAlpha = (1 - p) * 0.25; c.fillStyle = f.color; c.fill(); }
        } else if (f.k === 'line') {
          c.globalAlpha = 1 - p; c.strokeStyle = f.color; c.lineWidth = f.w * (f.beam ? 1 - p * 0.5 : 1);
          c.beginPath(); c.moveTo(f.x1, f.y1);
          if (f.beam || f.nox) c.lineTo(f.x2, f.y2);
          else { const n = 5; for (let k = 1; k < n; k++) c.lineTo(f.x1 + (f.x2 - f.x1) * k / n + (Math.random() - 0.5) * 16, f.y1 + (f.y2 - f.y1) * k / n + (Math.random() - 0.5) * 16); c.lineTo(f.x2, f.y2); }
          c.stroke();
          if (f.beam) { c.strokeStyle = '#F4F1FF'; c.lineWidth = 2; c.stroke(); }
        } else if (f.k === 'arrow') {
          const x = f.x1 + (f.x2 - f.x1) * p, y = f.y1 + (f.y2 - f.y1) * p, a = Math.atan2(f.y2 - f.y1, f.x2 - f.x1);
          c.globalAlpha = 1; c.strokeStyle = '#D2D6E2'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y); c.lineTo(x - Math.cos(a) * 16, y - Math.sin(a) * 16); c.stroke();
        } else if (f.k === 'slash') {
          c.globalAlpha = 1 - p; c.strokeStyle = f.color; c.lineWidth = f.big ? 8 : 5; const r = f.big ? 50 : 30;
          c.beginPath(); c.arc(f.x, f.y, r, f.a, f.a + 1.8 * Math.min(1, p * 3)); c.stroke();
        }
      }
      c.globalAlpha = 1;
      // 피해 숫자
      c.textAlign = 'center'; c.lineJoin = 'round';
      for (let i = fx.nums.length - 1; i >= 0; i--) {
        const n = fx.nums[i]; n.t += dt; const p = n.t / n.ttl;
        if (p >= 1) { fx.nums.splice(i, 1); continue; }
        const y = n.y - 30 * p - (n.crit ? 10 : 0), size = n.big ? 30 : n.crit ? 28 : n.src === 'ov' ? 20 : 16;
        c.globalAlpha = p > 0.7 ? (1 - p) / 0.3 : 1;
        c.font = `700 ${size}px "Chakra Petch", "Noto Sans KR", sans-serif`;
        const txt = n.txt || (n.crit ? fmt(n.v) + '!' : fmt(n.v));
        c.lineWidth = 4; c.strokeStyle = '#0E0B14'; c.strokeText(txt, n.x, y);
        c.fillStyle = n.color || (n.crit ? '#FFB23F' : n.src === 'nox' ? '#36E2D2' : n.src === 'minion' ? '#C9B8FF' : '#ECE6F5'); c.fillText(txt, n.x, y);
      }
      c.globalAlpha = 1;
    }
  }

  T.Render = { loadAssets, Renderer, fmt, kfmt, drawBackground };
})(typeof window !== 'undefined' ? (window.TLO = window.TLO || {}) : (global.TLO = global.TLO || {}));
