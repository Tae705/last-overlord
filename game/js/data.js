// THE LAST OVERLORD — 게임 데이터 (기획서 docs/wave_defense_rpg_design.md v2.2 기준)
// 모든 밸런스 수치는 이 파일 한 곳에서 조정한다.
(function (T) {
  'use strict';

  // ───────── 기본 밸런스 ─────────
  const BAL = {
    maxWave: 30000, aliveLimit: 1000,                // 3.0: 9,999 → 30,000
    waveTime: 30, spawnFrac: 0.8,                   // 2.4: 기본 45초에서 플레이 테스트로 30초로 조정 (앞 80% = 24초 동안 출현)
    nLinear: 20, nQuad: 40000,                       // 2.3: N(w) = 3 + floor(w/20) + floor(w²/40000)
    eliteBase: 0.02, eliteW: 50000, eliteCap: 0.2,   // 3.4: 엘리트 수
    hpGrow: 0.035, atkGrow: 0.025,                   // 3.7: 난이도 성장
    enemy: { hp: 12, atk: 1.0, speed: 72, aspd: 0.8 },        // 세로 화면: 이동 거리가 길어 속도를 올림
    tiers: {
      normal: { name: '일반', hp: 1, atk: 1, reward: 1 },
      elite: { name: '엘리트', hp: 6, atk: 2, reward: 5 },
      gate: { name: '수문장', hp: 60, atk: 3, reward: 50 },
      mid: { name: '중보스', hp: 60, atk: 4, reward: 50 },
      big: { name: '대보스', hp: 400, atk: 6, reward: 200 },
      legend: { name: '전설 보스', hp: 3000, atk: 10, reward: 1000 },
    },
    overlord: { atk: 10, aspd: 1.0, crit: 0.05, critDmg: 1.5, hp: 200, regen: 0.02, projSpeed: 950 },
    eraAtk: [1, 1.6, 2.6, 4.2, 7],                   // 시대별 마왕 기본 화력 배율
    downTime: 5,                                     // 마왕 체력 0 → 5초 동안 공격 불가 (마왕성 재정비)
    minionRespawn: 10,
    field: { w: 1080, h: 1920, horizon: 210, wallY: 1480, meleeStop: [1380, 1438], rangedStop: [1170, 1270], bossStop: 1300, stealthY: 820, overlordX: 540, overlordY: 1600 },   // 세로형 1080×1920
    fixedDt: 1 / 60, maxStepsPerFrame: 8,
    startGems: 1000,                                 // 새 마왕 지원금 (5.2 초반 가챠 여유)
  };
  // ───────── 스테이지 (2.4 개정): 웨이브 파밍 + 보스 도전 ─────────
  // 지금 웨이브의 적이 끝없이 반복해서 온다(파밍). 「보스 도전」으로 그 웨이브의 수문장을 제한 시간 안에
  // 쓰러뜨리면 다음 웨이브로 넘어간다. 실패하면 지금 웨이브에서 계속 파밍한다.
  const STAGE = {
    bossTime: 60,                                   // 보스 제한 시간 (초)
    bossBase: 30, bossPerN: 4,                      // 보스 체력 = 일반 적 체력 × (30 + 4 × 그 웨이브 적 수) × 등급 배율
    bossMul: { gate: 1, mid: 2, big: 2.5, legend: 4 },
    bossHard: (w) => (1 + 24 * (1 - Math.exp(-w / 150))) * Math.exp(Math.min(w, 10000) / 7200),   // 3.0: W10,000 이후로는 더 오르지 않음  // 초반 1배 → W400 약 25배 → W9999 약 100배 (모든 성장을 끝낸 마왕이 W9999 보스를 1분 안에 겨우 잡도록)
    autoDelay: 1,                                   // 자동 도전: 도전 조건이 차면 1초 뒤 도전
    killsToBoss: 50,                                // 2.6: 그 웨이브에서 적을 이만큼 쓰러뜨려야 보스 도전 가능
    farmMin: 12,                                    // 2.6: 파밍 한 바퀴(30초)에 나오는 적 최소 수 (초반 W1에도 12명)
  };
  // 파밍 한 바퀴의 적 수: 초반에도 넉넉하게, 후반은 웨이브 공식 그대로
  const farmCount = (w) => Math.min(3000, Math.max(STAGE.farmMin + Math.floor(w / 50), waveCount(w)));   // 3.0: 한 바퀴 최대 3,000명 (보상은 한 바퀴 기준이라 그대로)
  // 실시간 보상: 적을 쓰러뜨리는 순간 지갑에 들어온다
  const REWARD = {
    // 적 1명 보상 = 웨이브 기준값 × 8 / (그 웨이브 적 수 + 5) → 웨이브가 오를수록 분당 수입이 고르게(직선으로) 는다
    gold: (w) => ((3 + w * 0.1) * 10 * goldX(w)) / (farmCount(w) + 5),
    gems: (w) => ((0.04 + w * 0.0004) * 10) / (farmCount(w) + 5),   // 소수는 쌓였다가 1개씩
    tierMul: { normal: 1, elite: 5 },
    bossGold: (w, mul) => (3 + w * 0.1) * 15 * mul * goldX(w),  // 보스 첫 돌파
    bossGems: (w, mul) => Math.round((6 + w * 0.008) * mul),
  };
  const waveCount = (w) => 3 + Math.floor(w / BAL.nLinear) + Math.floor((w * w) / BAL.nQuad);
  function eliteCount(w) {
    const n = waveCount(w);
    let e = Math.floor(n * Math.min(BAL.eliteCap, BAL.eliteBase + w / BAL.eliteW));
    if (w >= 5 && w % 5 === 0) e = Math.max(e, 1);
    return Math.min(e, n);
  }
  const bossTier = (w) => (w % 1000 === 0 ? 'legend' : w % 100 === 0 ? 'big' : w % 10 === 0 ? 'mid' : null);
  // 2.7: 적은 웨이브마다 곱으로 강해진다 (W9999 약 150억 배). 마왕은 「심연 각성」 연구(레벨마다 ×1.05)로 따라간다.
  const GROW = { enemy: 0.0026, gold: 0.0024, knee: 10000, late: 0.0026, goldLate: 0.0024 };   // 골드는 적보다 조금 느리게 오른다 → 갈수록 벽이 생기고 시간을 들여 넘는다
  // 3.0: W10,000부터는 조금 완만하게 (골드 성장을 아주 조금 앞선다 → 벽은 있지만 꾸준히 넘어간다)
  const powX = (w) => { w = Math.max(1, w); return Math.exp(GROW.enemy * (Math.min(w, GROW.knee) - 1) + GROW.late * Math.max(0, w - GROW.knee)); };   // 적 체력·공격력 배율
  const goldX = (w) => { w = Math.max(1, w); return Math.exp(GROW.gold * (Math.min(w, GROW.knee) - 1) + GROW.goldLate * Math.max(0, w - GROW.knee)); };      // 골드 보상 배율 (보석은 오르지 않음)
  const hpScale = (w) => (1 + BAL.hpGrow * (w - 1)) * powX(w);
  const atkScale = (w) => (1 + BAL.atkGrow * (w - 1)) * powX(w);
  // 용사의 탑 층 보스 체력 · 추천 전투력 (TOWER는 아래에 정의, 호출 시점에 읽는다)
  const towerHp = (f) => { const w = TOWER.wave(f); return BAL.enemy.hp * hpScale(w) * (STAGE.bossBase + STAGE.bossPerN * waveCount(w)) * STAGE.bossHard(w) * TOWER.hpMul; };
  const towerRec = (f) => { const v = Math.pow(towerHp(f) / 40 / TOWER.dpsA, 1 / TOWER.dpsB); const k = Math.pow(10, Math.max(0, Math.floor(Math.log10(v)) - 1)); return Math.ceil(v / k) * k; };

  // ───────── 적: 종족 (3.5) ─────────
  // ranged: 멀리서 멈춰 쏜다 · fly: 부하에게 막히지 않음 · armor: 받는 피해 감소 · evade: 회피 · heal: 주변 회복
  const RACES = {
    human: { name: '인간', first: 1, hp: 1, atk: 1, spd: 1 },
    elf: { name: '엘프', first: 15, hp: 0.8, atk: 1.2, spd: 1, ranged: true },
    dwarf: { name: '드워프', first: 30, hp: 1.6, atk: 1, spd: 0.75, armor: 0.3 },
    beast: { name: '수인', first: 50, hp: 0.9, atk: 1.1, spd: 1.6 },
    halfling: { name: '하플링', first: 80, hp: 0.6, atk: 0.9, spd: 1.2, evade: 0.2, ranged: true },
    clergy: { name: '성직자단', first: 120, hp: 0.9, atk: 0.8, spd: 0.9, heal: true },
    dragonkin: { name: '용인족', first: 300, hp: 1.5, atk: 1.3, spd: 0.9, burnRes: true },
    giant: { name: '거인족', first: 700, hp: 3, atk: 2, spd: 0.6 },
    mech: { name: '기계 왕국', first: 2000, hp: 1.4, atk: 1.4, spd: 0.8, ranged: true, armor: 0.2 },
    celestial: { name: '천상족', first: 5000, hp: 1.2, atk: 1.5, spd: 1, fly: true },
  };
  // 그림 정보 (art/sprites/enemies/enemies.json 과 같다)
  const E = (id, race, tier, size, extra = {}) => ({ id, race, tier, size, motion: 'walk', ...extra });
  const ENEMIES = [
    E('human_novice_hero', 'human', 'normal', 32), E('human_royal_knight', 'human', 'elite', 40, { aura: true }), E('human_boss_leonhart', 'human', 'boss', 64, { name: '용사 레온하르트' }),
    E('elf_forest_archer', 'elf', 'normal', 32), E('elf_wind_ranger', 'elf', 'elite', 40), E('elf_boss_elessia', 'elf', 'boss', 64, { motion: 'float', name: '대현자 엘레시아', heal: true }),
    E('dwarf_shield_warrior', 'dwarf', 'normal', 32), E('dwarf_rune_guard', 'dwarf', 'elite', 40), E('dwarf_boss_brodin', 'dwarf', 'boss', 64, { name: '철벽왕 브로딘' }),
    E('beast_wolf_scout', 'beast', 'normal', 32), E('beast_berserker', 'beast', 'elite', 40, { rage: true }), E('beast_boss_garm', 'beast', 'boss', 64, { name: '은빛 늑대왕 가름' }),
    E('halfling_slinger', 'halfling', 'normal', 32), E('halfling_shadow_captain', 'halfling', 'elite', 40, { stealth: true, ranged: false }), E('halfling_boss_pippin', 'halfling', 'boss', 64, { name: '행운의 영웅 피핀', ranged: false }),
    E('clergy_acolyte', 'clergy', 'normal', 32), E('clergy_inquisitor', 'clergy', 'elite', 40, { heal: false, ranged: true }), E('clergy_boss_seraphinus', 'clergy', 'boss', 64, { motion: 'float', name: '대주교 세라피누스' }),
    E('dragonkin_warrior', 'dragonkin', 'normal', 32), E('dragonkin_scale_knight', 'dragonkin', 'elite', 40, { fly: true }), E('dragonkin_boss_drakan', 'dragonkin', 'boss', 64, { name: '용기사 드라칸', fly: true }),
    E('giant_hill', 'giant', 'normal', 40), E('giant_rune', 'giant', 'elite', 48), E('giant_boss_jotun', 'giant', 'boss', 80, { name: '산맥의 왕 요툰' }),
    E('mech_steam_trooper', 'mech', 'normal', 32), E('mech_holy_golem', 'mech', 'elite', 48, { ranged: false, armor: 0.45 }), E('mech_boss_heidel', 'mech', 'boss', 64, { name: '비공정 제독 하이델' }),
    E('celestial_lesser_angel', 'celestial', 'normal', 32, { motion: 'float' }), E('celestial_archangel', 'celestial', 'elite', 40, { motion: 'float', shield: true }), E('celestial_boss_astraea', 'celestial', 'boss', 64, { motion: 'float', name: '여신의 대리자 아스트레아' }),
    // 성수: 일반 적 중 일부를 대신한다
    E('holybeast_war_hound', 'holy', 'normal', 32, { first: 25, spd: 2.0, hp: 0.5, holy: true }),
    E('holybeast_griffon', 'holy', 'normal', 32, { first: 150, spd: 1.6, hp: 1, fly: true, holy: true }),
    E('holybeast_unicorn', 'holy', 'normal', 32, { first: 150, spd: 1.2, hp: 1, heal: true, holy: true }),
    E('holybeast_pegasus', 'holy', 'normal', 32, { first: 400, spd: 1.4, hp: 1.2, fly: true, holy: true }),
  ];
  const ENEMY = Object.fromEntries(ENEMIES.map((e) => [e.id, e]));

  // ───────── 마왕군 부하 (3.2) ─────────
  const MINIONS = [
    { id: 'minion_bone_knight', name: '흑검 해골기사', ep: 'BONE REAVER · 꺼지지 않는 맹세', role: '근접 · 전열', tags: ['근접', '전열', '불사'],
      lore: '마왕에게 패한 옛 용사의 뼈에 흑검의 맹세를 새겼다. 쓰러져도 다시 일어나 전열을 지킨다.',
      atk: 0.40, hp: 0.60, aspd: 1.0, range: '근접', melee: true, node: 'm1',
      skills: [['검은 참격', '6초', '주변의 적을 크게 베고 0.5초 기절시킨다.'], ['불사의 맹세', '패시브', '쓰러지면 8초 뒤 체력 50%로 되살아난다.', 1]],
      nox: '전열이 비었습니다. 해골기사가 시간을 벌어 줄 것입니다.' },
    { id: 'minion_cursed_archer', name: '저주 사수', ep: 'HEX STRINGER · 녹색 화살의 망령', role: '원거리 · 단일', tags: ['원거리', '단일', '약화'],
      lore: '숲에서 길을 잃은 사냥꾼의 망령. 화살에 맞은 용사는 저주로 더 큰 피해를 받는다.',
      atk: 0.55, hp: 0.20, aspd: 1.4, range: '긴 사거리', node: 'm2',
      skills: [['저주 화살', '패시브', '맞은 적은 5초 동안 받는 피해가 15% 늘어난다.', 1], ['망령 연사', '10초', '가장 강한 적에게 화살 6발을 빠르게 쏜다.']],
      nox: '엘리트가 늘고 있습니다. 저주 화살의 약화 효과가 효율적입니다.' },
    { id: 'minion_abyss_witch', name: '심연 마녀', ep: 'VOID WITCH · 구슬 속의 밤', role: '광역 마법', tags: ['원거리', '광역', '마법'],
      lore: '심연과 계약한 마녀. 손에 든 구슬 안에는 빛이 들어가면 나오지 못하는 밤이 있다.',
      atk: 0.50, hp: 0.25, aspd: 0.8, range: '중간 사거리', node: 'm3',
      skills: [['심연 구체', '공격', '적이 가장 많은 곳에 구슬을 던져 원형으로 폭발시킨다.'], ['공허 낙인', '14초', '범위 안의 적을 3초 동안 느리게 하고 받는 피해를 늘린다.']],
      nox: '대군입니다. 심연 마녀의 광역 피해를 추천합니다.' },
    { id: 'minion_shadow_executioner', name: '그림자 처형자', ep: 'SHADE EXECUTIONER · 마지막 일격', role: '처형 · 엘리트 사냥', tags: ['근접', '처형', '은신'],
      lore: '이름도 얼굴도 남기지 않는 처형자. 약해진 용사를 골라 그림자에서 끝을 낸다.',
      atk: 0.70, hp: 0.25, aspd: 1.6, range: '근접', melee: true, node: 'm4',
      skills: [['처형', '12초', '체력 15% 이하의 엘리트를 즉시 쓰러뜨린다. 보스에게는 3배 피해.'], ['그림자 도약', '공격', '가장 약한 적 곁으로 순간 이동해 벤다.']],
      nox: '보스전에서 처형자의 효율이 높습니다.' },
    { id: 'minion_fallen_knight', name: '타락 기사', ep: 'FALLEN PALADIN · 부서진 후광', role: '방어 · 도발', tags: ['근접', '방어', '도발'],
      lore: '한때 성기사단의 방패였다. 금이 간 태양 문장 위로 이제는 보랏빛 균열이 번진다.',
      atk: 0.25, hp: 1.00, aspd: 0.7, range: '근접', melee: true, node: 'm5',
      skills: [['도발', '10초', '주변 적을 4초 동안 자신에게 끌어온다.'], ['타락의 방벽', '패시브', '마왕이 받는 피해의 20%를 대신 받는다.', 1]],
      nox: '마왕성 피해가 커지고 있습니다. 타락 기사를 편성하십시오.' },
    { id: 'minion_necromancer', name: '사령술사', ep: 'BONE CALLER · 망자를 부르는 자', role: '소환', tags: ['원거리', '소환', '지원'],
      lore: '쓰러진 용사의 영혼을 거두어 다시 일으킨다. 전투가 길어질수록 마왕군이 늘어난다.',
      atk: 0.35, hp: 0.30, aspd: 1.0, range: '중간 사거리', node: 'm6',
      skills: [['망자 일으키기', '패시브', '쓰러진 적의 10%가 해골병으로 일어나 10초 동안 싸운다.', 1], ['영혼 수확', '16초', '해골병을 모두 터뜨려 주변에 큰 피해를 준다.']],
      nox: '전투가 길어집니다. 사령술사의 해골병이 전열을 두껍게 만듭니다.' },
    { id: 'minion_magitech_golem', name: '마도 기공병', ep: 'ARCANE ENGINE · 마도공학 자율 병기', role: '관통 포격', tags: ['원거리', '관통', '마도공학'],
      lore: 'NOX가 설계한 자율 병기. 가슴의 마력로가 포신에 보랏빛 광선을 불어넣는다.',
      atk: 0.60, hp: 0.70, aspd: 0.6, range: '직선 관통', node: 't5',
      skills: [['마도 포격', '공격', '화면 끝까지 닿는 광선으로 한 줄의 적을 모두 관통한다.'], ['과부하', '30초', '5초 동안 공격 속도가 두 배가 되고, 끝나면 3초 멈춘다.']],
      nox: '설계도는 준비되어 있습니다. 관통 광선은 밀집한 대열에 효과적입니다.' },
  ];
  const MINION = Object.fromEntries(MINIONS.map((m) => [m.id, m]));

  // ───────── NOX 연구 트리 (6장) ─────────
  // type: normal 다이아몬드 · enhance 굵은 다이아몬드 · choice 갈라진 다이아몬드 · core 원 · final 별 · era 육각형
  // eff: 레벨당 효과. cost: 1레벨 비용, grow: 레벨당 비용 배율. req: 최고 도달 웨이브 조건
  const BR = {
    atk: { name: '공격', angle: -90, color: '#FF7A59' },
    crit: { name: '치명', angle: -54, color: '#FFB23F' },
    econ: { name: '마왕성 경영', angle: -18, color: '#E8C26A' },
    elem: { name: '속성', angle: 18, color: '#36C2FF' },
    surv: { name: '생존', angle: 54, color: '#7BE33E' },
    abyss: { name: '심연 각성', angle: 90, color: '#E0457B' },
    loot: { name: '처치 보상', angle: 126, color: '#F2C85B' },
    chal: { name: '도전', angle: 162, color: '#FF5E7E' },
    legion: { name: '소환·군단', angle: 198, color: '#B49CFF' },
    tech: { name: '마도 공학', angle: 234, color: '#36E2D2' },
  };
  const N = (id, br, i, lat, type, name, desc, o) => ({ id, br, i, lat, type, name, desc, max: 1, cost: 100, grow: RESEARCH_GROW, eff: {}, ...o });
  const RESEARCH_GROW = 1.4;                         // 2.4: 실시간 수급에 맞춰 레벨당 비용 증가율 1.2 → 1.4
  const RESEARCH = [
    N('core', null, 0, 0, 'core', 'NOX 코어', 'NOX의 중심 연산 장치. 모든 연구는 여기서 시작한다.', { cost: 0, parent: null }),
    // 공격
    N('a1', 'atk', 1, 0, 'normal', '날카로운 무기', '공격력 +5%', { max: 30, cost: 60, eff: { atkPct: 0.05 }, parent: 'core' }),
    N('a2', 'atk', 2, 0, 'normal', '전투 숙련', '공격 속도 +3%', { max: 25, cost: 120, eff: { aspdPct: 0.03 }, parent: 'a1' }),
    N('a3', 'atk', 3, -1, 'enhance', '용사 분석', '보스에게 주는 피해 +8%', { max: 15, cost: 500, eff: { bossDmg: 0.08 }, parent: 'a2' }),
    N('a4', 'atk', 3, 1, 'core', '무한 연격', '공격할 때 4% 확률로 한 번 더 공격', { max: 10, cost: 1500, eff: { doubleShot: 0.04 }, parent: 'a2' }),
    N('a5a', 'atk', 4, -1, 'choice', '마력탄 분열', '마력탄을 1발 더 쏜다 (다른 대상). [선택: 폭발 마력탄과 둘 중 하나]', { cost: 4000, eff: { multishot: 1 }, parent: 'a3', excl: 'a5b' }),
    N('a5b', 'atk', 4, 1, 'choice', '폭발 마력탄', '마력탄이 터지며 반경 70 안의 적에게 60% 피해. [선택]', { cost: 4000, eff: { splash: 70 }, parent: 'a4', excl: 'a5a' }),
    N('a6', 'atk', 5, 0, 'final', '절대 파괴', '전체 공격력 +40%', { cost: 25000, eff: { finalAtk: 0.4 }, parents: ['a5a', 'a5b'] }),
    // 치명
    N('c1', 'crit', 1, 0, 'normal', '정밀 조준', '치명타 확률 +1.5%', { max: 20, cost: 80, eff: { crit: 0.015 }, parent: 'core' }),
    N('c2', 'crit', 2, 0, 'normal', '치명적인 일격', '치명타 피해 +10%', { max: 30, cost: 120, eff: { critDmg: 0.1 }, parent: 'c1' }),
    N('c3', 'crit', 3, -1, 'enhance', '약점 분석', '엘리트·보스에게 치명타 피해 +15%', { max: 10, cost: 600, eff: { eliteCrit: 0.15 }, parent: 'c2' }),
    N('c4', 'crit', 3, 1, 'core', '연속 처형', '적을 쓰러뜨리면 5% 확률로 3초 동안 공격 속도 +40%', { max: 10, cost: 1500, eff: { frenzy: 0.05 }, parent: 'c2' }),
    N('c5', 'crit', 4, 0, 'final', '필살', '치명타 피해 +100%', { cost: 25000, eff: { critDmg: 1.0 }, parents: ['c3', 'c4'] }),
    // 속성
    N('e1', 'elem', 1, 0, 'normal', '화염 친화', '마력탄이 3초 동안 피해의 10%씩 태운다', { max: 15, cost: 150, eff: { burn: 0.1 }, parent: 'core' }),
    N('e2', 'elem', 2, -1, 'normal', '냉기 친화', '5% 확률로 적을 2초 동안 40% 느리게', { max: 10, cost: 300, eff: { slowChance: 0.05 }, parent: 'e1' }),
    N('e3', 'elem', 2, 1, 'normal', '번개 친화', '5% 확률로 주변 3명에게 50% 연쇄 번개', { max: 10, cost: 300, eff: { chainChance: 0.05 }, parent: 'e1' }),
    N('e4', 'elem', 3, 0, 'enhance', '부식 친화', '독과 화상 피해 +20%', { max: 10, cost: 1200, eff: { dotPct: 0.2 }, parents: ['e2', 'e3'] }),
    N('e5', 'elem', 4, 0, 'final', '원소 폭주', '속성 효과가 터질 때 15% 확률로 반경 80 폭발 (100%)', { cost: 25000, eff: { elemBurst: 0.15 }, parent: 'e4' }),
    // 생존
    N('s1', 'surv', 1, 0, 'normal', '마왕성 보강', '최대 체력 +10%', { max: 30, cost: 60, eff: { hpPct: 0.1 }, parent: 'core' }),
    N('s2', 'surv', 2, -1, 'normal', '철벽 방어', '받는 피해 -3%', { max: 15, cost: 200, eff: { dr: 0.03 }, parent: 's1' }),
    N('s3', 'surv', 2, 1, 'normal', '생명 흡수', '입힌 피해의 0.5%를 체력으로 회복', { max: 10, cost: 250, eff: { lifesteal: 0.005 }, parent: 's1' }),
    N('s4', 'surv', 3, 0, 'core', '긴급 결계', '20초마다 최대 체력 10%의 보호막', { max: 10, cost: 1500, eff: { shield: 0.1 }, parents: ['s2', 's3'] }),
    N('s5', 'surv', 4, 0, 'final', '불멸의 군주', '60초에 한 번, 쓰러질 피해를 버틴다', { cost: 25000, eff: { undying: 1 }, parent: 's4' }),
    // 처치 보상
    N('l1', 'loot', 1, 0, 'normal', '약탈 본능', '골드 획득 +5%', { max: 30, cost: 100, eff: { goldPct: 0.05 }, parent: 'core' }),
    N('l2', 'loot', 2, 0, 'normal', '성물 감정', '보석 획득 +5%', { max: 30, cost: 150, eff: { gemPct: 0.05 }, parent: 'l1' }),
    N('l3', 'loot', 3, -1, 'enhance', '사냥꾼의 전리품', '엘리트 처치 보상 +20%', { max: 10, cost: 800, eff: { eliteReward: 0.2 }, parent: 'l2' }),
    N('l4', 'loot', 3, 1, 'enhance', '영웅 사냥', '보스 처치 보상 +20%', { max: 10, cost: 800, eff: { bossReward: 0.2 }, parent: 'l2' }),
    N('l5', 'loot', 4, 0, 'final', '마왕의 재정', '골드·보석 획득 +30%', { cost: 25000, eff: { settleBonus: 0.3 }, parents: ['l3', 'l4'] }),
    // 소환·군단 (부하)
    N('m1', 'legion', 1, 0, 'enhance', '흑검 계약', '부하 「흑검 해골기사」 해금', { cost: 150, req: 10, eff: { minion: 'minion_bone_knight' }, parent: 'core' }),
    N('m2', 'legion', 2, -1, 'enhance', '저주의 활', '부하 「저주 사수」 해금', { cost: 600, req: 30, eff: { minion: 'minion_cursed_archer' }, parent: 'm1' }),
    N('m3', 'legion', 2, 1, 'enhance', '심연 서약', '부하 「심연 마녀」 해금', { cost: 1500, req: 60, eff: { minion: 'minion_abyss_witch' }, parent: 'm1' }),
    N('m4', 'legion', 3, -1, 'enhance', '그림자 계약', '부하 「그림자 처형자」 해금', { cost: 4000, req: 100, eff: { minion: 'minion_shadow_executioner' }, parent: 'm2' }),
    N('m5', 'legion', 3, 1, 'enhance', '타락의 성배', '부하 「타락 기사」 해금', { cost: 8000, req: 150, eff: { minion: 'minion_fallen_knight' }, parent: 'm3' }),
    N('m6', 'legion', 4, 1.4, 'enhance', '사령 금서', '부하 「사령술사」 해금', { cost: 20000, req: 250, eff: { minion: 'minion_necromancer' }, parent: 'm5' }),
    N('m7', 'legion', 4, -1.4, 'core', '군단 확장 I', '편성 슬롯 4칸', { cost: 15000, req: 200, eff: { minionSlots: 1 }, parent: 'm4' }),
    N('m8', 'legion', 5, 0, 'core', '군단 확장 II', '편성 슬롯 5칸', { cost: 1500000, req: 800, eff: { minionSlots: 1 }, parents: ['m6', 'm7'] }),
    N('m9', 'legion', 4, 0, 'normal', '군단의 지배', '모든 부하의 능력치 비율 +2%p', { max: 15, cost: 400, eff: { minionRatio: 0.02 }, parents: ['m4', 'm5'] }),
    N('m10', 'legion', 2, 0, 'normal', '계약 강화', '사역마 효과 +6%', { max: 20, cost: 200, eff: { famPct: 0.06 }, parent: 'm1' }),
    N('m11', 'legion', 3, 0, 'core', '이중 계약', '사역마 장착 슬롯 +1', { cost: 6000, req: 80, eff: { famSlots: 1 }, parent: 'm10' }),
    N('m12', 'legion', 6, 0, 'final', '군단의 주인', '부하 재등장 시간 절반, 부하 비율 +10%p', { cost: 8000000, eff: { minionRatio: 0.1, respawnHalf: 1 }, parent: 'm8' }),
    // 마도 공학
    N('t1', 'tech', 1, 0, 'enhance', '고속 연산', '배속 ×3 해금', { cost: 300, eff: { speed: 3 }, parent: 'core' }),
    N('t9', 'tech', 2, 1.3, 'normal', 'NOX 출력 강화', 'NOX 공격 피해 +15%', { max: 20, cost: 120, eff: { noxDmg: 0.15 }, parent: 't1' }),
    N('t2', 'tech', 2, 0, 'era', '룬 각인 기술', '시대 2 「고대 마법 연구」 해금', { cost: 10000, req: 100, eff: { era: 2 }, parent: 't1' }),
    N('t4', 'tech', 2, -1.3, 'enhance', '병렬 사고', '배속 ×5 해금', { cost: 3000, req: 50, eff: { speed: 5 }, parent: 't1' }),
    N('t3', 'tech', 3, 0, 'era', '마력 엔진', '시대 3 「마법 공학」 해금 · 탈것 슬롯', { cost: 300000, req: 500, eff: { era: 3, mountSlot: 1 }, parent: 't2' }),
    N('t5', 'tech', 4, -1, 'enhance', '자율 기병 설계', '부하 「마도 기공병」 해금', { cost: 800000, req: 500, eff: { minion: 'minion_magitech_golem' }, parent: 't3' }),
    N('t6', 'tech', 4, 1, 'era', '기계 병기 설계도', '시대 4 「기계 병기」 해금', { cost: 5000000, req: 2000, eff: { era: 4 }, parent: 't3' }),
    N('t7', 'tech', 5, 0, 'era', '특이점 코어', '시대 5 「첨단 마도 기술」 해금', { cost: 60000000, req: 5000, eff: { era: 5 }, parents: ['t5', 't6'] }),
    // 심연 각성 (2.7): 레벨마다 곱으로 오른다. 전투력이 경·해 단위까지 커지는 원천
    N('x1', 'abyss', 1, 0, 'core', '심연의 힘', '공격력 ×1.05 (레벨마다 곱으로)', { max: 5000, cost: 1500, grow: 1.06, capW: 40, capBase: 10, eff: { mulAtk: 0.05 }, parent: 'core' }),
    N('x2', 'abyss', 2, 0, 'core', '심연의 피', '최대 체력 ×1.05 (레벨마다 곱으로)', { max: 5000, cost: 1500, grow: 1.06, capW: 40, capBase: 10, eff: { mulHp: 0.05 }, parent: 'x1' }),
    N('x3', 'abyss', 3, -0.8, 'normal', '심연의 눈', '치명타 피해 +5%', { max: 200, cost: 5000, grow: 1.12, eff: { critDmg: 0.05 }, parent: 'x2' }),
    N('x4', 'abyss', 3, 0.8, 'normal', '심연의 탐욕', '골드 획득 +5%', { max: 200, cost: 5000, grow: 1.12, eff: { goldPct: 0.05 }, parent: 'x2' }),
    N('x5', 'abyss', 4, 0, 'final', '심연 동화', '공격력·체력 ×1.03 (레벨마다 곱으로)', { max: 2000, cost: 1e6, grow: 1.1, req: 500, capW: 40, eff: { mulAtk: 0.03, mulHp: 0.03 }, parents: ['x3', 'x4'] }),
    // 마왕성 경영 (2.7): 광산·상점·탑·보석
    N('k1', 'econ', 1, 0, 'normal', '광맥 탐지', '광산 채굴량 +10%', { max: 30, cost: 3000, req: 50, eff: { mineBonus: 0.1 }, parent: 'core' }),
    N('k2', 'econ', 2, 0, 'normal', '장기 채굴', '자리 비움 채굴 최대 시간 +1시간', { max: 12, cost: 6000, req: 50, eff: { offlineH: 1 }, parent: 'k1' }),
    N('k3', 'econ', 3, -0.9, 'normal', '상인 길드', '상점 보석 가격 -2%', { max: 20, cost: 4000, eff: { shopDisc: 0.02 }, parent: 'k2' }),
    N('k4', 'econ', 3, 0.9, 'normal', '보물 감정', '보석 획득 +3%', { max: 30, cost: 3000, eff: { gemPct: 0.03 }, parent: 'k2' }),
    N('k5', 'econ', 4, 0, 'enhance', '탑의 보물고', '용사의 탑 보상 +10%', { max: 20, cost: 20000, eff: { towerReward: 0.1 }, parents: ['k3', 'k4'] }),
    // 도전 (2.7): 보스 도전·용사의 탑
    N('h1', 'chal', 1, 0, 'normal', '수문장 연구', '보스에게 주는 피해 +5%', { max: 30, cost: 300, eff: { bossDmg: 0.05 }, parent: 'core' }),
    N('h2', 'chal', 2, -0.9, 'normal', '시간 왜곡', '보스 도전 제한 시간 +2초', { max: 15, cost: 1500, eff: { bossTime: 2 }, parent: 'h1' }),
    N('h3', 'chal', 2, 0.9, 'normal', '도발', '보스 도전에 필요한 처치 -2명', { max: 10, cost: 800, eff: { killsReq: 2 }, parent: 'h1' }),
    N('h4', 'chal', 3, 0, 'enhance', '탑 공략', '용사의 탑 수문장에게 주는 피해 +10%', { max: 20, cost: 5000, eff: { towerDmg: 0.1 }, parents: ['h2', 'h3'] }),
    N('h5', 'chal', 4, 0, 'normal', '불굴', '초당 체력 회복 +0.5%', { max: 10, cost: 10000, eff: { regenPct: 0.005 }, parent: 'h4' }),
    N('t8', 'tech', 6, 0, 'final', 'NOX 완전 각성', '모든 장비 효과 +15%', { cost: 300000000, eff: { equipPct: 0.15 }, parent: 't7' }),
    // ───── 3.0 확장 연구 ─────
    N('t10', 'tech', 3, -1.4, 'enhance', '초고속 연산', '배속 ×10 해금', { cost: 30000, req: 200, eff: { speed: 10 }, parent: 't4' }),
    N('t11', 'tech', 7, -0.8, 'normal', 'NOX 과부하', 'NOX 공격 피해 +20%', { max: 50, cost: 1e9, grow: 1.15, req: 5000, eff: { noxDmg: 0.2 }, parent: 't8' }),
    N('t12', 'tech', 7, 0.8, 'normal', '장비 공명', '모든 장비 효과 +2%', { max: 30, cost: 1e9, grow: 1.2, req: 5000, eff: { equipPct: 0.02 }, parent: 't8' }),
    N('a7', 'atk', 6, -0.8, 'normal', '마왕의 분노', '공격력 +10%', { max: 50, cost: 5e6, grow: 1.15, req: 1000, eff: { atkPct: 0.1 }, parent: 'a6' }),
    N('a8', 'atk', 6, 0.8, 'normal', '광속 연사', '공격 속도 +2%', { max: 30, cost: 5e6, grow: 1.18, req: 1000, eff: { aspdPct: 0.02 }, parent: 'a6' }),
    N('a9', 'atk', 7, 0, 'final', '종말의 일격', '전체 공격력 +10%', { max: 20, cost: 1e9, grow: 1.3, req: 5000, eff: { finalAtk: 0.1 }, parents: ['a7', 'a8'] }),
    N('c6', 'crit', 5, -0.8, 'normal', '급소 간파', '치명타 확률 +0.5%', { max: 20, cost: 2e6, grow: 1.2, req: 800, eff: { crit: 0.005 }, parent: 'c5' }),
    N('c7', 'crit', 5, 0.8, 'normal', '처형인의 눈', '엘리트·보스에게 치명타 피해 +10%', { max: 30, cost: 2e6, grow: 1.15, req: 800, eff: { eliteCrit: 0.1 }, parent: 'c5' }),
    N('c8', 'crit', 6, 0, 'final', '절명', '치명타 피해 +25%', { max: 40, cost: 5e8, grow: 1.2, req: 4000, eff: { critDmg: 0.25 }, parents: ['c6', 'c7'] }),
    N('k6', 'econ', 5, -0.8, 'normal', '금광 확장', '광산 채굴량 +15%', { max: 30, cost: 1e6, grow: 1.2, req: 1000, eff: { mineBonus: 0.15 }, parent: 'k5' }),
    N('k7', 'econ', 5, 0.8, 'normal', '전리품 창고', '골드·보석 획득 +5%', { max: 20, cost: 1e6, grow: 1.2, req: 1000, eff: { settleBonus: 0.05 }, parent: 'k5' }),
    N('k8', 'econ', 6, 0, 'final', '마왕성 금고', '골드 획득 +10%', { max: 50, cost: 1e8, grow: 1.15, req: 3000, eff: { goldPct: 0.1 }, parents: ['k6', 'k7'] }),
    N('e6', 'elem', 5, -0.8, 'normal', '지옥불', '화상 피해 +5%p', { max: 20, cost: 2e6, grow: 1.2, req: 800, eff: { burn: 0.05 }, parent: 'e5' }),
    N('e7', 'elem', 5, 0.8, 'normal', '맹독 연구', '독과 화상 피해 +10%', { max: 30, cost: 2e6, grow: 1.15, req: 800, eff: { dotPct: 0.1 }, parent: 'e5' }),
    N('e8', 'elem', 6, 0, 'final', '폭풍 친화', '연쇄 번개 확률 +1%', { max: 20, cost: 3e8, grow: 1.25, req: 4000, eff: { chainChance: 0.01 }, parents: ['e6', 'e7'] }),
    N('s6', 'surv', 5, -0.8, 'normal', '흑요석 성벽', '최대 체력 +20%', { max: 50, cost: 1e6, grow: 1.15, req: 800, eff: { hpPct: 0.2 }, parent: 's5' }),
    N('s7', 'surv', 5, 0.8, 'normal', '피의 계약', '입힌 피해의 0.2%를 체력으로 회복', { max: 20, cost: 1e6, grow: 1.2, req: 800, eff: { lifesteal: 0.002 }, parent: 's5' }),
    N('s8', 'surv', 6, 0, 'final', '재생 결계', '초당 체력 회복 +0.3%', { max: 20, cost: 2e8, grow: 1.25, req: 4000, eff: { regenPct: 0.003 }, parents: ['s6', 's7'] }),
    N('x6', 'abyss', 5, 0, 'core', '심연의 왕관', '공격력·체력 ×1.02 (레벨마다 곱으로)', { max: 5000, cost: 1e10, grow: 1.08, req: 3000, capW: 40, eff: { mulAtk: 0.02, mulHp: 0.02 }, parent: 'x5' }),
    N('x7', 'abyss', 6, -0.8, 'normal', '공허의 칼날', '보스에게 주는 피해 +10%', { max: 100, cost: 1e12, grow: 1.12, req: 8000, eff: { bossDmg: 0.1 }, parent: 'x6' }),
    N('x8', 'abyss', 6, 0.8, 'normal', '공허의 장막', '최대 체력 +50%', { max: 100, cost: 1e12, grow: 1.12, req: 8000, eff: { hpPct: 0.5 }, parent: 'x6' }),
    N('l6', 'loot', 5, -0.8, 'normal', '보석 세공', '보석 획득 +5%', { max: 30, cost: 1e6, grow: 1.2, req: 800, eff: { gemPct: 0.05 }, parent: 'l5' }),
    N('l7', 'loot', 5, 0.8, 'normal', '현상금 사냥', '엘리트·보스 처치 보상 +20%', { max: 20, cost: 1e6, grow: 1.2, req: 800, eff: { bossReward: 0.2, eliteReward: 0.2 }, parent: 'l5' }),
    N('l8', 'loot', 6, 0, 'final', '황금 시대', '골드 획득 +15%', { max: 50, cost: 5e8, grow: 1.15, req: 4000, eff: { goldPct: 0.15 }, parents: ['l6', 'l7'] }),
    N('h6', 'chal', 5, -0.8, 'normal', '정복자의 길', '용사의 탑 수문장에게 주는 피해 +15%', { max: 30, cost: 2e6, grow: 1.2, req: 1000, eff: { towerDmg: 0.15 }, parent: 'h5' }),
    N('h7', 'chal', 5, 0.8, 'normal', '시간 정지', '보스 도전 제한 시간 +1초', { max: 15, cost: 2e6, grow: 1.25, req: 1000, eff: { bossTime: 1 }, parent: 'h5' }),
    N('h8', 'chal', 6, 0, 'final', '패왕', '보스에게 주는 피해 +15%', { max: 40, cost: 5e8, grow: 1.2, req: 5000, eff: { bossDmg: 0.15 }, parents: ['h6', 'h7'] }),
    N('m13', 'legion', 7, -0.8, 'normal', '군단 증원', '모든 부하의 능력치 비율 +1%p', { max: 30, cost: 5e8, grow: 1.2, req: 3000, eff: { minionRatio: 0.01 }, parent: 'm12' }),
    N('m14', 'legion', 7, 0.8, 'normal', '계약의 각인', '사역마 효과 +5%', { max: 40, cost: 5e8, grow: 1.18, req: 3000, eff: { famPct: 0.05 }, parent: 'm12' }),
  ];
  for (const n of RESEARCH) n.parents = n.parents || (n.parent ? [n.parent] : []);
  const RNODE = Object.fromEntries(RESEARCH.map((n) => [n.id, n]));
  const nodeCost = (n, lv) => Math.round(n.cost * Math.pow(n.grow, lv));

  // ───────── 시대 (7장) ─────────
  const ERAS = [
    { n: 1, name: '암흑 중세', nox: '부유하는 보라색 수정' },
    { n: 2, name: '고대 마법 연구', nox: '룬이 새겨진 고리형 코어' },
    { n: 3, name: '마법 공학', nox: '마도 기계 몸체' },
    { n: 4, name: '기계 병기', nox: '골렘 병기의 지휘 코어' },
    { n: 5, name: '첨단 마도 기술', nox: '마도 타이탄의 조종 코어' },
  ];

  // ───────── 등급 (8.2) ─────────
  const GRADES = [
    { id: 'normal', name: '노멀', color: '#9AA0A6', pips: 0 },
    { id: 'rare', name: '레어', color: '#4C8DFF', pips: 1 },
    { id: 'epic', name: '에픽', color: '#A35CFF', pips: 2 },
    { id: 'unique', name: '유니크', color: '#2EC4B6', pips: 3 },
    { id: 'legendary', name: '전설', color: '#FF8A1F', double: true },
    { id: 'mythic', name: '신화', color: '#FF3B4E', double: true, horn: true },
    { id: 'transcendent', name: '초월', color: '#F4F1FF', double: true, horn: true, halo: true },
  ];
  // 8.4 권장 확률표 (가챠 레벨 1~10, 단위 %)
  const RATES = [
    [99.9, 0.1, 0, 0, 0, 0, 0], [99, 0.9, 0.1, 0, 0, 0, 0], [97.5, 2, 0.5, 0, 0, 0, 0], [94, 4.5, 1.5, 0, 0, 0, 0],
    [90, 7, 2.5, 0.5, 0, 0, 0], [85, 10, 4, 0.9, 0.1, 0, 0], [78, 14, 6, 1.7, 0.3, 0, 0], [70, 18, 8, 3.5, 0.5, 0, 0],
    [60, 22, 12, 5, 0.9, 0.1, 0], [50, 25, 15, 7.5, 2, 0.45, 0.05],
  ];
  const GACHA = { cost1: 100, cost10: 1000, cost100: 10000, autoEvery: 0.4, need: (lv) => 50 * lv, maxLevel: 10 };   // 2.5: Lv n → n+1에 50×n회 (Lv10까지 누적 2,250회)

  // ───────── 장비 (9장) ─────────
  // flat: 등급·시대로 크게 성장 · pct: 완만하게 성장
  const SLOTS = [
    { id: 'weapon', name: '무기', stats: [['atk', 'flat', 4], ['aspdPct', 'pct', 0.03]], names: ['흑염의 대검', '룬 각인 마검', '마력 체인소드', '마도 개틀링', '궤도 마법 캐논'] },
    { id: 'helm', name: '투구', stats: [['hp', 'flat', 40], ['dr', 'pct', 0.01]], names: ['뿔 달린 해골 투구', '룬 방벽 투구', '마도 강철 투구', '골렘 지휘 투구', '중력장 왕관'] },
    { id: 'armor', name: '갑옷', stats: [['hp', 'flat', 70], ['dr', 'pct', 0.015]], names: ['해골 갑주', '룬 방벽 갑옷', '마도 강철 갑주', '골렘 장갑판', '중력장 갑주'] },
    { id: 'gloves', name: '장갑', stats: [['aspdPct', 'pct', 0.04], ['crit', 'pct', 0.006]], names: ['흑철 건틀릿', '룬 새김 장갑', '마력 증폭 장갑', '충격 해머 팔', '공허 장갑'] },
    { id: 'boots', name: '장화', stats: [['hpPct', 'pct', 0.03], ['dodge', 'pct', 0.008]], names: ['망자의 장화', '서리 발걸음', '마도 부츠', '강철 보행기', '중력 부츠'] },
    { id: 'necklace', name: '목걸이', stats: [['dotPct', 'pct', 0.06], ['minionRatio', 'pct', 0.006]], names: ['저주의 목걸이', '마력 증폭 목걸이', '연산 펜던트', '자동 수리 코어', '특이점 목걸이'] },
    { id: 'ring', name: '반지', stats: [['critDmg', 'pct', 0.06], ['goldPct', 'pct', 0.03]], names: ['탐욕의 반지', '룬 서약 반지', '마도 회로 반지', '강철 인장', '공허의 반지'] },
    { id: 'module', name: 'NOX 모듈', era: 2, stats: [['noxDmg', 'pct', 0.08], ['gemPct', 'pct', 0.025]], names: ['-', '룬 연산 모듈', '연산 가속 모듈', '전술 지휘 모듈', '특이점 모듈'] },
  ];
  const SLOT = Object.fromEntries(SLOTS.map((s) => [s.id, s]));
  const GRADE_FLAT = [1, 2.2, 5, 11, 25, 60, 150];
  const ERA_FLAT = [1, 2.5, 6, 15, 40];
  const gradePct = (g) => 1 + g * 0.6;
  const eraPct = (e) => 1 + (e - 1) * 0.25;
  const DUP_SHARDS = [1, 3, 10, 30, 100, 300, 1000];
  const enhanceCost = (it) => (it.lv + 1) * (it.g + 1) * 4;
  const ENHANCE_MAX = 100;                          // 3.0: 20 → 100
  // 장비 합성: 같은 등급 여분 몇 개로 한 등급 위를 만드나 (노멀→레어, 레어→에픽, 에픽→유니크, 유니크→전설, 전설→신화)
  const SYNTH = { need: [10, 8, 8, 8, 8] };

  // ───────── 사역마 (10장) ─────────
  const FAMILIARS = [
    { id: 'hellfox', name: '지옥 여우', era: 1, role: '공격형', desc: '1.5초마다 화염탄 (마왕 공격력 40%, 화상)', cd: 1.5, v: 0.4 },
    { id: 'frostbat', name: '서리 박쥐', era: 1, role: '제어형', desc: '마왕 공격에 둔화 확률 +8%', v: 0.08 },
    { id: 'stormcrow', name: '뇌전 까마귀', era: 1, role: '연쇄 공격형', desc: '2초마다 적 4명에게 연쇄 번개 (30%)', cd: 2, v: 0.3 },
    { id: 'corrosion', name: '부식 정령', era: 1, role: '지속 피해형', desc: '4초마다 독 장판 (초당 15%, 4초)', cd: 4, v: 0.15 },
    { id: 'mimic', name: '황금 미믹', era: 1, role: '재화형', desc: '골드 획득 +10%', v: 0.1 },
    { id: 'gemcat', name: '보석 고양이', era: 1, role: '재화형', desc: '보석 획득 +8%', v: 0.08 },
    { id: 'shadowwolf', name: '그림자 늑대', era: 1, role: '치명형', desc: '치명타 확률 +3%', v: 0.03 },
    { id: 'skullturtle', name: '해골 거북', era: 1, role: '방어형', desc: '받는 피해 -5%', v: 0.05 },
    { id: 'clockimp', name: '태엽 임프', era: 3, role: '설치형', desc: '부하 공격 속도 +10%', v: 0.1 },
    { id: 'pip', name: "마도 드론 '핍'", era: 3, role: '보조형', desc: '공격력 +6% (연구 보조)', v: 0.06 },
    { id: 'steelwyvern', name: '강철 와이번', era: 5, role: '공중 광역형', desc: '5초마다 폭격 (반경 120, 200%)', cd: 5, v: 2.0 },
  ];
  const FAMILIAR = Object.fromEntries(FAMILIARS.map((f) => [f.id, f]));
  const FAM_GRADE = [1, 1.5, 2.2, 3.2, 4.6, 6.5, 9];
  const famMaxLv = (g) => 5 + g * 5;
  const famExpNeed = (lv) => 10 * lv;
  const DUP_FAM_EXP = [5, 15, 50, 150, 500, 1500, 5000];
  const famPower = (f) => FAM_GRADE[f.g] * (1 + 0.06 * (f.lv - 1));

  // ───────── 탈것 (7.2) ─────────
  const MOUNTS = [
    { id: 'warhorse', name: '마도 군마', era: 3, role: '균형', desc: (l) => `공격 속도 +${(10 + l * 0.5).toFixed(1)}%`, eff: (l) => ({ aspdPct: 0.1 + l * 0.005 }) },
    { id: 'steelwolf', name: '강철 늑대', era: 3, role: '돌격', desc: (l) => `치명타 확률 +${(5 + l * 0.2).toFixed(1)}%`, eff: (l) => ({ crit: 0.05 + l * 0.002 }) },
    { id: 'bike', name: '마도 바이크', era: 4, role: '기동 사격', desc: (l) => `공격력 +${15 + l}%`, eff: (l) => ({ atkPct: 0.15 + l * 0.01 }) },
    { id: 'spider', name: '거미 보행 병기', era: 4, role: '설치·제어', desc: (l) => `부하 비율 +${(5 + l * 0.2).toFixed(1)}%p · 둔화 확률 +5%`, eff: (l) => ({ minionRatio: 0.05 + l * 0.002, slowChance: 0.05 }) },
    { id: 'mechdrake', name: '기계 비룡', era: 5, role: '공중 광역', desc: (l) => `4초마다 화염 폭격 (${300 + l * 10}%)`, eff: (l) => ({ bomb: 3 + l * 0.1 }) },
    { id: 'airship', name: '마도 비행정', era: 5, role: '함대 지원', desc: (l) => `공격력 +${30 + l * 1.5}% · 마력탄 폭발 +40`, eff: (l) => ({ atkPct: 0.3 + l * 0.015, splash: 40 }) },
  ];
  const MOUNT = Object.fromEntries(MOUNTS.map((m) => [m.id, m]));
  const mountUnlockCost = (m) => 20000 * Math.pow(6, m.era - 3);
  const mountLvCost = (m, lv) => Math.round(2000 * Math.pow(4, m.era - 3) * Math.pow(1.18, lv));
  const MOUNT_MAX = 50;

  // ───────── NOX 대사 ─────────
  // ───────── 광산 (W50 해금) ─────────
  // 실시간으로 골드·보석을 캔다. 게임을 꺼 둔 동안에도 최대 12시간까지 쌓인다.
  const MINE = {
    unlockWave: 50, offlineCap: 12 * 3600,
    gold: { name: '금광', rate: (lv, bw) => (lv ? lv * 3 * (1 + bw / 100) * goldX(bw) : 0), cost: (lv) => Math.round(3000 * Math.pow(1.22, lv)) },
    gem: { name: '보석 광맥', rate: (lv) => (lv ? 0.02 * lv * Math.pow(1.04, lv) : 0), cost: (lv) => Math.round(8000 * Math.pow(1.3, lv)) },
    max: 100,
  };
  // ───────── 업적 ─────────
  // [목표, 보석]. 받은 단계는 profile.ach[id] 에 기록
  const ACH = [
    { id: 'wave', name: '웨이브 돌파', unit: '웨이브', steps: [[10, 300], [25, 500], [50, 1000], [100, 2000], [150, 2500], [200, 3000], [300, 4000], [400, 5000], [500, 6000], [750, 8000], [1000, 12000], [1500, 15000], [2000, 20000], [3000, 30000], [4000, 40000], [5000, 50000], [7500, 75000], [9999, 100000]] },
    { id: 'kills', name: '용사 처치', unit: '명', steps: [[100, 200], [1000, 500], [5000, 1000], [20000, 2000], [100000, 4000], [500000, 8000], [2e6, 15000], [1e7, 30000], [5e7, 60000]] },
    { id: 'elite', name: '엘리트 사냥', unit: '명', steps: [[10, 200], [100, 500], [1000, 1500], [10000, 4000], [100000, 10000], [1e6, 25000]] },
    { id: 'boss', name: '보스 격파', unit: '회', steps: [[5, 300], [25, 800], [100, 2000], [300, 4000], [1000, 8000], [3000, 15000], [9999, 40000]] },
    { id: 'research', name: 'NOX 연구', unit: '레벨', steps: [[5, 200], [20, 500], [50, 1000], [100, 2000], [200, 4000], [400, 8000], [700, 15000], [1000, 25000]] },
    { id: 'era', name: '시대 발전', unit: '시대', steps: [[2, 2000], [3, 5000], [4, 12000], [5, 30000]] },
    { id: 'minions', name: '마왕군 결성', unit: '부하', steps: [[1, 300], [3, 1000], [5, 3000], [7, 8000]] },
    { id: 'pulls', name: '소환술사', unit: '회', steps: [[10, 200], [100, 800], [500, 2000], [2000, 5000], [10000, 15000], [50000, 40000]] },
    { id: 'grade', name: '전설의 무구', unit: '등급', steps: [[1, 300], [2, 800], [3, 2000], [4, 5000], [5, 15000], [6, 40000]], fmt: 'grade' },
    { id: 'synth', name: '연금술사', unit: '회', steps: [[1, 300], [10, 800], [50, 2000], [200, 5000], [1000, 12000]] },
    { id: 'famDex', name: '사역마 도감', unit: '종', steps: [[1, 200], [3, 600], [6, 1500], [9, 3000], [11, 6000]] },
    { id: 'dex', name: '수집가', unit: '종', steps: [[5, 300], [20, 1000], [50, 3000], [100, 8000], [200, 20000], [300, 50000], [350, 100000]] },
    { id: 'tower', name: '용사의 탑', unit: '층', steps: [[5, 500], [20, 1500], [50, 4000], [100, 10000], [150, 20000], [200, 50000]] },
    { id: 'mine', name: '광산 개발', unit: '레벨', steps: [[1, 500], [10, 1000], [30, 3000], [60, 6000], [100, 12000], [200, 30000]] },
    { id: 'gold', name: '마왕의 금고', unit: '골드', steps: [[1e4, 200], [1e5, 500], [1e6, 1000], [1e7, 2000], [1e8, 4000], [1e9, 8000], [1e10, 15000], [1e11, 30000], [1e12, 60000]] },
    { id: 'cp', name: '압도적 전투력', unit: '', steps: [[1e3, 300], [1e4, 800], [1e5, 2000], [1e6, 4000], [1e7, 8000], [1e8, 15000], [1e9, 30000], [1e10, 60000]] },
  ];
  // ───────── 도감 (2.7) ─────────
  // 장비·사역마를 처음 얻으면 도감에 오르고 보석을 받는다. 가지고만 있어도 보유 효과가 붙는다.
  const DEX = {
    equipGems: [20, 40, 100, 250, 600, 1500, 4000],               // 등급별 첫 획득 보석
    famGems: [30, 60, 150, 400, 1000, 2500, 6000],
    equipPos: [0.005, 0.01, 0.02, 0.04, 0.08, 0.15, 0.3],          // 장비 1종 보유: 공격력·체력 +% (시대가 높을수록 ×1.5씩)
    eraPos: (e) => 1 + 0.5 * (e - 1),
    famPos: { hellfox: ['atkPct', 0.02], frostbat: ['hpPct', 0.03], stormcrow: ['aspdPct', 0.01], corrosion: ['dotPct', 0.03], mimic: ['goldPct', 0.03],
      gemcat: ['gemPct', 0.02], shadowwolf: ['critDmg', 0.03], skullturtle: ['hpPct', 0.03], clockimp: ['minionAspd', 0.01], pip: ['atkPct', 0.03], steelwyvern: ['atkPct', 0.05] },
  };
  // ───────── 용사의 탑 (2.6) ─────────
  // 층마다 수문장 하나. 60초 안에 쓰러뜨리면 다음 층이 열리고 처음 깬 층은 골드·보석을 많이 준다.
  const TOWER = {
    floors: 300, time: 60,                                          // 3.0: 200 → 300층 (300층 ≈ W18,300)
    wave: (f) => Math.max(1, Math.round(Math.pow(f, 1.72))),        // 이 층의 적 강함 = 몇 웨이브 수준인가 (200층 ≈ W9070)
    hpMul: 1.5, atkMul: 1.5,                                         // 같은 웨이브 보스보다 단단하다 (200층 ≈ 모든 성장을 끝낸 마왕이 겨우)
    // 3.0: 내 최고 웨이브에서 ×1로 약 30분 사냥한 골드 × (1 + 층/100). 10층마다 3배.
    //      탑 층 수준이 아니라 내 진행도에 묶어 둔다 → 탑 골드로 심연 연구를 사서 탑을 또 오르는 폭주가 생기지 않는다
    gold: (f, bw = 1) => { bw = Math.max(1, bw); return Math.round(600 * (3 + 0.1 * bw) * goldX(bw) * (1 + f / 100) * (f % 10 === 0 ? 3 : 1)); },
    gems: (f) => Math.round((100 + 10 * f) * (f % 10 === 0 ? 3 : 1)),
    // 추천 전투력: 실제 전투 측정으로 맞춘 "전투력 → 보스에게 주는 초당 피해" 관계로, 40초 안에 잡는 전투력
    dpsA: 0.035, dpsB: 0.965,                                        // tools/sim_idle.js CAL=1 측정값으로 맞춤
  };
  // ───────── 상점 (2.6): 골드 ↔ 보석 ─────────
  const SHOP = {
    pack: 100,                                                       // 한 번에 바꾸는 보석 수
    buyBase: (bw) => Math.round(2000 * (1 + bw / 40) * goldX(bw)),               // 보석 100개 값 (골드). 오늘 산 횟수만큼 15%씩 오른다
    buyGrow: 1.15, buyMax: 20,                                       // 하루 최대 20번
    sell: (bw) => Math.round(800 * (1 + bw / 40) * goldX(bw)),                   // 보석 100개를 팔면 받는 골드
  };
  const NOX_STAGE = {
    clear: ['수문장 격파. 다음 웨이브로 전진합니다.', '돌파했습니다, 마왕님. 전선을 밀어 올립니다.', '보스 제거 완료. 더 강한 용사가 옵니다.'],
    fail: ['시간 초과. 이 웨이브에서 더 강해진 뒤 다시 도전하십시오.', '수문장이 버텼습니다. 파밍을 계속합니다.'],
    challenge: ['수문장 출현. 1분 안에 쓰러뜨리십시오.', '보스 도전 개시. 화력을 집중합니다.'],
    defeat: ['마왕님이 쓰러지셨습니다. 이전 웨이브로 물러나 전열을 정비합니다.', '방어선 붕괴. 한 웨이브 물러나 다시 사냥합니다.'],
    ready: ['수문장의 기척이 느껴집니다. 보스에 도전할 수 있습니다.'],
    tower: ['용사의 탑에 들어섰습니다. 60초 안에 돌파하십시오.'],
  };
  const NOX = {
    start: ['연산 개시. 용사단 접근을 감지했습니다.', '마왕님, 오늘도 정의가 몰려옵니다.', '전장 분석 완료. 출격합니다.'],
    boss: ['고위험 개체 접근. {name}입니다.', '{name} 확인. 화력을 집중하십시오.'],
    caution: ['생존 적 700 돌파. 대열이 두꺼워집니다.'],
    danger: ['경고. 생존 적 900. 방어선이 무너지기 직전입니다.'],
    down: ['마왕님의 체력이 바닥났습니다. 5초간 재정비합니다.', '결계 붕괴. 재구축 중입니다.'],
    newRace: ['새로운 종족 「{name}」 합류를 감지했습니다.'],
    era: ['시대 진화 완료. 새로운 기술을 사용할 수 있습니다.'],
    over: ['마왕성 함락. 회수한 재화로 다시 강해지겠습니다.'],
  };

  Object.assign(NOX, NOX_STAGE);
  T.DATA = { BAL, STAGE, REWARD, MINE, ACH, TOWER, SHOP, DEX, GROW, powX, goldX, farmCount, towerHp, towerRec, NOX_STAGE, waveCount, eliteCount, bossTier, hpScale, atkScale, RACES, ENEMIES, ENEMY, MINIONS, MINION, BR, RESEARCH, RNODE, nodeCost,
    ERAS, GRADES, RATES, GACHA, SLOTS, SLOT, GRADE_FLAT, ERA_FLAT, gradePct, eraPct, DUP_SHARDS, enhanceCost, ENHANCE_MAX, SYNTH,
    FAMILIARS, FAMILIAR, FAM_GRADE, famMaxLv, famExpNeed, DUP_FAM_EXP, famPower, MOUNTS, MOUNT, mountUnlockCost, mountLvCost, MOUNT_MAX, NOX };
})(typeof window !== 'undefined' ? (window.TLO = window.TLO || {}) : (global.TLO = global.TLO || {}));
