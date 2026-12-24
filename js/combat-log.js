'use strict';
// 전투 기록: 키퍼가 전투 화면에서 한 일을 글로 바꿔 채팅에 자동으로 올린다
TRPG.combatLog = (() => {
  const { report, remember } = TRPG.util, { rules } = TRPG;
  const PREFIX = '[전투] ', JOIN_DELAY_MS = 900, BODY_LIMIT = 1900;
  let lines = [], channelId = null, timer = 0, sending = Promise.resolve();
  const isOn = () => remember.get('combatLog', true), setOn = on => remember.set('combatLog', on);

  // 짧은 시간에 일어난 일은 글 하나로 묶어 올린다
  function add(channel, ...texts) {
    const next = texts.filter(Boolean); if (!isOn() || !next.length) return;
    if (lines.length && channel !== channelId) flush();
    channelId = channel; lines.push(...next); clearTimeout(timer); timer = setTimeout(flush, JOIN_DELAY_MS);
  }
  // 모아 둔 줄을 순서대로 올린다
  function flush() {
    clearTimeout(timer); if (!lines.length) return;
    const body = PREFIX + lines.join('\n').slice(0, BODY_LIMIT), target = channelId; lines = [];
    sending = sending.then(() => TRPG.keeper.post(body, target)).catch(error => report('CombatLog', error));
  }
  // 로그아웃하면 아직 올리지 않은 내용을 버린다
  function reset() { clearTimeout(timer); lines = []; }

  // 바뀐 HP, 상태, 죽음 내성을 줄 목록으로 만든다. view는 HP 공개 범위로, exact 숫자, look 겉모습, none 숨김
  function changes(name, before, patch, change, view, isHero) {
    const after = { ...before, ...patch }, list = [], has = key => Object.hasOwn(patch, key), look = view === 'exact' ? `HP ${after.hp || 0}/${after.hpMax || '-'}` : view === 'look' ? rules.vitality(after.hp, after.hpMax) : '';
    if (change && view === 'none') list.push(`${name}: ${change.direction < 0 ? '피해를 받음' : '회복함'}`);
    else if (change) list.push(`${name}: ${change.direction < 0 ? '피해' : '회복'} ${change.amount}${look ? ` (${look})` : ''}`);
    else if (look && has('hp') && String(before.hp ?? '') !== String(after.hp)) list.push(`${name}: ${look}`);
    if (has('hp') && rules.toNumber(before.hp) > 0 && rules.toNumber(after.hp) === 0) list.push(`${name}: ${isHero ? '의식을 잃음' : '쓰러짐'}`);
    if (has('hp') && rules.toNumber(before.hp) === 0 && rules.toNumber(after.hp) > 0) list.push(`${name}: 다시 일어남`);
    if (has('conditions')) {
      const old = Array.isArray(before.conditions) ? before.conditions : [];
      patch.conditions.filter(item => !old.includes(item)).forEach(item => list.push(`${name}: ${item} 상태가 됨`)); old.filter(item => !patch.conditions.includes(item)).forEach(item => list.push(`${name}: ${item} 상태가 풀림`));
    }
    if (has('exhaustion')) list.push(`${name}: 소진 ${after.exhaustion}단계`);
    if (has('concentration') && !!before.concentration !== !!after.concentration) list.push(`${name}: 집중 ${after.concentration ? '시작' : '끝남'}`);
    if (rules.toNumber(after.hp) === 0 && Object.keys(patch).some(key => /^death(Ok|Bad)\d$/.test(key))) { const ok = rules.deathCount(after, 'Ok'), bad = rules.deathCount(after, 'Bad'); list.push(`${name}: ${bad >= 3 ? '사망' : ok >= 3 ? '안정됨' : `죽음 내성 성공 ${ok}, 실패 ${bad}`}`); }
    return list;
  }

  return { PREFIX, add, flush, reset, changes, isOn, setOn };
})();
