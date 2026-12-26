'use strict';
// 규칙 계산: 화면과 무관하게 시트 값만으로 수정치와 보너스를 구한다
TRPG.rules = (() => {
  const ABILITIES = [
    { key: 'str', name: '근력', skills: [['athletics', '운동']] },
    { key: 'dex', name: '민첩', skills: [['acrobatics', '곡예'], ['sleight', '손재주'], ['stealth', '은신']] },
    { key: 'con', name: '건강', skills: [] },
    { key: 'int', name: '지능', skills: [['arcana', '비전'], ['history', '역사'], ['investigation', '조사'], ['nature', '자연'], ['religion', '종교']] },
    { key: 'wis', name: '지혜', skills: [['animal', '동물 조련'], ['insight', '통찰'], ['medicine', '의학'], ['perception', '감지'], ['survival', '생존']] },
    { key: 'cha', name: '매력', skills: [['deception', '기만'], ['intimidation', '위협'], ['performance', '공연'], ['persuasion', '설득']] },
  ];
  // 정수로 읽을 수 있는 글자만 숫자로 바꾼다
  const toNumber = value => /^\s*[+-]?\d+\s*$/.test(value ?? '') ? Number(value) : null;

  // 자동 계산 값(auto)과, 직접 적은 값을 우선한 최종 값(final)을 돌려준다
  function derive(data) {
    const auto = {}, final = {}, set = (key, value) => { auto[key] = value; return final[key] = toNumber(data[key]) ?? value; };
    const level = toNumber(data.level), proficiency = set('prof', level >= 1 && level <= 20 ? 2 + Math.floor((level - 1) / 4) : null);
    for (const ability of ABILITIES) {
      const score = toNumber(data[ability.key]), modifier = set(ability.key + 'Mod', score === null ? null : Math.floor((score - 10) / 2));
      for (const [key] of [[ability.key + 'Save'], ...ability.skills]) {
        const trained = data[key + 'Prof'] === true;
        set(key, modifier === null || (trained && proficiency === null) ? null : modifier + (trained ? proficiency : 0));
      }
    }
    set('initiative', final.dexMod); set('passive', final.perception === null ? null : 10 + final.perception);
    const spellMod = set('spellMod', final[data.spellAbility + 'Mod'] ?? null), ready = spellMod !== null && proficiency !== null;
    set('spellDc', ready ? 8 + proficiency + spellMod : null); set('spellAttack', ready ? proficiency + spellMod : null);
    return { auto, final };
  }

  // 소진 단계에 따른 d20 판정 벌점을 돌려준다
  const penalty = data => -2 * Math.max(0, Math.min(6, toNumber(data?.exhaustion) ?? 0));
  // 피해량에 따른 집중 유지 DC를 구한다
  const concentrationDc = damage => Math.min(30, Math.max(10, Math.floor(damage / 2)));
  // 캐릭터의 죽음 내성에 성공이나 실패를 더한다
  function markDeath(data, kind, times = 1) {
    const patch = {}; let left = times;
    for (let index = 0; index < 3 && left > 0; index++) if (data[`death${kind}${index}`] !== true) { patch[`death${kind}${index}`] = true; left -= 1; }
    return patch;
  }
  const deathCount = (data, kind) => [0, 1, 2].filter(index => data[`death${kind}${index}`] === true).length;
  const clearDeath = () => Object.fromEntries([0, 1, 2].flatMap(index => [['deathOk' + index, false], ['deathBad' + index, false]]));
  // 긴 휴식으로 바뀌는 항목을 모은다
  function longRest(data) {
    const patch = { hpTemp: '0', hdSpent: '0', concentration: false, featureUses: {}, ...clearDeath() }, tired = toNumber(data.exhaustion) ?? 0;
    if (toNumber(data.hpMax) !== null) patch.hp = String(toNumber(data.hpMax));
    if (tired > 0) patch.exhaustion = String(tired - 1);
    for (const key in data) if (/^slot\dused\d$/.test(key) && data[key] === true) patch[key] = false;
    return patch;
  }

  // 피해(-1)나 회복(1)을 적용한 HP를 돌려준다. 피해는 임시 HP부터 줄고 회복은 최대 HP를 넘지 않는다
  function changeHp({ hp, hpMax, hpTemp }, direction, amount) {
    const current = toNumber(hp) ?? 0, most = toNumber(hpMax), shield = Math.max(0, toNumber(hpTemp) ?? 0);
    if (direction > 0) return { hp: String(most === null ? current + amount : Math.max(current, Math.min(most, current + amount))) };
    const absorbed = Math.min(shield, amount), result = { hp: String(Math.max(0, current - (amount - absorbed))) };
    if (absorbed) result.hpTemp = String(shield - absorbed);
    return result;
  }
  const COINS_PER_POUND = 50, CARRY_PER_STRENGTH = 15, SIZE_FACTORS = [[/초소형|Tiny/i, 0.5], [/초대형|Gargantuan/i, 8], [/거대형|Huge/i, 4], [/대형|Large/i, 2]];
  const itemsOf = data => Array.isArray(data?.items) ? data.items : [];
  const coinCount = (data, coin) => Math.max(0, Number(String(data?.[coin] ?? '').replace(/[\s,]/g, '')) || 0);
  // 가진 돈을 동화 단위로 합친다
  const wealth = data => TRPG.util.COINS.reduce((sum, [coin, , worth]) => sum + coinCount(data, coin) * worth, 0);
  // 값을 치른 뒤 남는 동전을 미리 구한다. 서버의 private.settle_coins와 같은 순서로 계산한다
  function payCoins(data, price) {
    const coins = TRPG.util.COINS.map(([coin, , worth]) => ({ coin, worth, count: coinCount(data, coin) })); let due = price, change = 0;
    for (const item of coins) { const used = Math.min(item.count, Math.floor(due / item.worth)); item.count -= used; due -= used * item.worth; }
    if (due > 0) { const broken = [...coins].reverse().find(item => item.count > 0 && item.worth > due); if (!broken) return null; broken.count -= 1; change = broken.worth - due; }
    const add = (coin, count) => { coins.find(item => item.coin === coin).count += count; }; add('gp', Math.floor(change / 100)); add('sp', Math.floor(change % 100 / 10)); add('cp', change % 10);
    return Object.fromEntries(coins.map(({ coin, count }) => [coin, count]));
  }
  // 물품과 동전의 무게, 운반 한도(근력 x 15, 크기에 따라 달라짐)를 구한다. 근력이 없으면 한도는 null
  function carry(data) {
    const items = itemsOf(data).reduce((sum, item) => sum + (Number(item.weight) || 0) * (Number(item.quantity) || 0), 0), coins = TRPG.util.COINS.reduce((sum, [coin]) => sum + coinCount(data, coin), 0);
    const strength = toNumber(data?.str), factor = SIZE_FACTORS.find(([pattern]) => pattern.test(data?.size || ''))?.[1] ?? 1, limit = strength === null ? null : strength * CARRY_PER_STRENGTH * factor, total = items + coins / COINS_PER_POUND;
    return { items, coins, coinWeight: coins / COINS_PER_POUND, total, limit, over: limit !== null && total > limit };
  }

  // HP 비율을 막대 표시용 백분율과 상태 이름으로 바꾼다
  function hpShare(hp, hpMax) { const most = toNumber(hpMax), share = most > 0 ? Math.max(0, Math.min(100, (toNumber(hp) ?? 0) / most * 100)) : 0; return { share, state: share <= 25 ? 'low' : share <= 50 ? 'half' : '' }; }

  // 정확한 HP를 모르는 사람에게 보여 줄 겉모습. 데이터베이스의 private.vitality와 같은 기준이다
  function vitality(hp, hpMax) { const now = toNumber(hp), most = toNumber(hpMax); return now === null || !most ? '' : now <= 0 ? '쓰러짐' : now * 2 <= most ? '피투성이' : now < most ? '다침' : '멀쩡함'; }

  return { coinCount, payCoins, itemsOf, wealth, carry, ABILITIES, toNumber, derive, changeHp, hpShare, vitality, penalty, concentrationDc, markDeath, deathCount, clearDeath, longRest };
})();
