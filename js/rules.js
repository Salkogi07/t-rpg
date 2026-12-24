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
    const patch = { hpTemp: '0', hdSpent: '0', concentration: false, ...clearDeath() }, tired = toNumber(data.exhaustion) ?? 0;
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
  // HP 비율을 막대 표시용 백분율과 상태 이름으로 바꾼다
  function hpShare(hp, hpMax) { const most = toNumber(hpMax), share = most > 0 ? Math.max(0, Math.min(100, (toNumber(hp) ?? 0) / most * 100)) : 0; return { share, state: share <= 25 ? 'low' : share <= 50 ? 'half' : '' }; }

  // 정확한 HP를 모르는 사람에게 보여 줄 겉모습. 데이터베이스의 private.vitality와 같은 기준이다
  function vitality(hp, hpMax) { const now = toNumber(hp), most = toNumber(hpMax); return now === null || !most ? '' : now <= 0 ? '쓰러짐' : now * 2 <= most ? '피투성이' : now < most ? '다침' : '멀쩡함'; }

  return { ABILITIES, toNumber, derive, changeHp, hpShare, vitality, penalty, concentrationDc, markDeath, deathCount, clearDeath, longRest };
})();
