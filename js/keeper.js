'use strict';
// 키퍼 전용 진행 화면: 파티 현황과 상태, 전투와 몬스터 도감, 단체 판정, 즉석 피해, 비공개 메모
TRPG.keeper = (() => {
  const { byId, make, fillSelect, segments, remember, report, toast, signed, hpMeter, lookBadge } = TRPG.util;
  const { store, api, rules, rulebook, monsters, combatLog } = TRPG;
  const NOTE_DELAY_MS = 900, NAME_LIMIT = 60, HP_VIEWS = [['exact', '숫자로 공개'], ['look', '겉모습만'], ['none', '숨김']], MONSTER_LIMIT = 8, FALL_LIMIT_FT = 200;
  // 함정 피해: [레벨대 이름, 가벼움, 치명적, 가벼움 DC, 치명적 DC]
  const TRAPS = [['1~4레벨', '1d10', '2d10', 10, 13], ['5~10레벨', '2d10', '4d10', 12, 15], ['11~16레벨', '4d10', '10d10', 14, 17], ['17~20레벨', '10d10', '18d10', 16, 19]];
  let combat = { active: false, round: 1, turnId: null, entries: [] }, loaded = false, noteTimer = 0, noteDirty = false, saving = Promise.resolve();
  const characterOf = entry => entry.characterId ? store.state.characters.get(entry.characterId) : null;
  const nameOf = entry => entry.characterId ? store.characterName(entry.characterId) : entry.name;

  // 진행 화면의 틀을 한 번만 만든다
  function build() {
    const checks = [['', '판정 고르기'], ...rules.ABILITIES.flatMap(ability => [[ability.name + ' 내성', ability.name + ' 내성'], ...ability.skills.map(([, name]) => [name, name])])];
    const field = (label, control) => make('label', {}, make('span', { textContent: label }), control);
    const foeForm = make('form', { id: 'foeForm', onsubmit: addFoe }, field('적 이름', make('input', { id: 'foeName', maxLength: NAME_LIMIT, required: true, placeholder: '예: 고블린', autocomplete: 'off' })),
      field('수', make('input', { id: 'foeCount', inputMode: 'numeric', maxLength: 2, value: '1' })), field('HP', make('input', { id: 'foeHp', inputMode: 'numeric', maxLength: 4, placeholder: '7' })),
      field('우선권 보너스', make('input', { id: 'foeBonus', inputMode: 'numeric', maxLength: 3, placeholder: '+2' })), field('방어도', make('input', { id: 'foeAc', inputMode: 'numeric', maxLength: 2, placeholder: '13' })), field('경험치', make('input', { id: 'foeXp', inputMode: 'numeric', maxLength: 6, placeholder: '50' })),
      field('공격 이름', make('input', { id: 'foeAttack', maxLength: 40, placeholder: '예: 단검', autocomplete: 'off' })), field('명중', make('input', { id: 'foeHit', inputMode: 'numeric', maxLength: 3, placeholder: '+4' })), field('피해', make('input', { id: 'foeDamage', maxLength: 12, placeholder: '1d6+2', autocomplete: 'off' })),
      make('label', { className: 'tick' }, make('input', { type: 'checkbox', id: 'foeHidden' }), make('span', { textContent: '숨기기' })), make('button', { textContent: '적 추가' }));
    const section = (name, ...children) => make('section', { className: 'homeBlock', dataset: { section: name } }, ...children);
    byId('keeperView').append(
      make('div', { id: 'keeperTabs', className: 'segments', role: 'group', ariaLabel: '진행 화면 나누기' }),
      section('party', make('div', { className: 'bar' }, make('h2', { textContent: '파티 현황' }), make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', textContent: '짧은 휴식', onclick: shortRest }), make('button', { type: 'button', className: 'plain', textContent: '긴 휴식', onclick: longRest }), make('button', { type: 'button', className: 'plain', id: 'addHero', textContent: '플레이어 캐릭터 추가', onclick: event => TRPG.app.addCharacter(event) }))), make('div', { id: 'partyBoard' })),
      section('combat', make('div', { className: 'bar' }, make('h2', { textContent: '전투' }), make('div', { className: 'actions', id: 'combatActions' })), make('label', { className: 'tick' }, make('input', { type: 'checkbox', id: 'combatLogOn', checked: combatLog.isOn(), onchange: event => combatLog.setOn(event.target.checked) }), make('span', { textContent: '진행 상황을 채팅에 자동으로 올리기 (숨긴 적은 나오지 않음)' })), make('label', { className: 'hpViewAll' }, make('span', { textContent: '적과 NPC의 HP 공개' }), make('select', { id: 'hpViewAll', onchange: event => { combat.hpView = event.target.value; event.target.blur(); saveCombat(); } })), make('p', { id: 'difficulty' }), make('div', { id: 'combatList' }),
        make('h3', { textContent: '몬스터 도감에서 추가' }), make('div', { className: 'finder' }, make('input', { type: 'search', id: 'monsterSearch', placeholder: '이름으로 찾기 (예: 고블린, 늑대)', ariaLabel: '몬스터 찾기', oninput: paintMonsters }), make('label', { className: 'tick' }, make('input', { type: 'checkbox', id: 'monsterHidden' }), make('span', { textContent: '숨겨서 추가' }))), make('div', { id: 'monsterList' }),
        make('details', {}, make('summary', { textContent: '직접 적어서 추가' }), foeForm)),
      section('scenes', make('div', { id: 'sceneBoard' })),
      section('tools', make('h2', { textContent: '진행 도구' }), make('p', { className: 'cap', id: 'postPlace' }),
          make('form', { id: 'sceneForm', onsubmit: sendScene }, make('textarea', { id: 'sceneText', maxLength: 2000, rows: 3, ariaLabel: '장면 묘사', placeholder: '장면 묘사를 입력하세요' }), make('button', { textContent: '지문 보내기' })),
          make('form', { id: 'checkForm', onsubmit: requestCheck }, field('누구에게', make('select', { id: 'checkTarget' })), field('판정', make('select', { id: 'checkSkill', required: true })), make('button', { textContent: '판정 요청' })),
          make('h3', { textContent: '비밀 단체 판정' }), make('p', { className: 'cap', textContent: '모두 대신 몰래 굴립니다. 결과는 여기에만 나오고 기록에 남지 않습니다.' }), make('form', { id: 'groupForm', onsubmit: groupCheck }, field('판정', make('select', { id: 'groupSkill', required: true })), field('DC', make('input', { id: 'groupDc', inputMode: 'numeric', maxLength: 2, value: '15' })), make('button', { textContent: '몰래 굴리기' })), make('div', { id: 'groupResult', role: 'status' }),
          make('h3', { textContent: '즉석 피해' }), make('form', { id: 'fallForm', onsubmit: rollFall }, field('낙하 높이 (피트)', make('input', { id: 'fallHeight', inputMode: 'numeric', maxLength: 4, value: '10' })), make('button', { textContent: '낙하 피해 굴리기' })),
          make('form', { id: 'trapForm', onsubmit: rollTrap }, field('함정 수준', make('select', { id: 'trapLevel' })), field('위험도', make('select', { id: 'trapKind' })), make('button', { textContent: '함정 피해 굴리기' }))),
      section('notes', make('h2', { textContent: '키퍼 메모' }), make('p', { className: 'cap', id: 'noteStatus', textContent: '키퍼에게만 보입니다. 자동으로 저장됩니다.' }), make('textarea', { id: 'keeperNotes', maxLength: 50000, ariaLabel: '키퍼 메모', disabled: true, placeholder: '비밀, 함정, NPC의 속마음, 다음 장면', oninput: () => { noteDirty = true; clearTimeout(noteTimer); noteTimer = setTimeout(saveNotes, NOTE_DELAY_MS); } })));
    segments(byId('keeperTabs'), [['party', '파티'], ['combat', '전투'], ['scenes', '개인·단체'], ['tools', '진행 도구'], ['notes', '메모']], remember.get('keeperTab', 'party'), showSection); showSection(byId('keeperTabs').dataset.value);
    fillSelect(byId('checkSkill'), checks); fillSelect(byId('groupSkill'), [['perception', '감지'], ...rules.ABILITIES.flatMap(ability => [[ability.key + 'Save', ability.name + ' 내성'], ...ability.skills]).filter(([key]) => key !== 'perception')]);
    fillSelect(byId('trapLevel'), TRAPS.map(([name], index) => [String(index), name])); fillSelect(byId('trapKind'), [['1', '가벼움'], ['2', '치명적']]); paintMonsters();
  }

  // 진행 화면에서 고른 부분만 보여 준다
  function showSection(name) { remember.set('keeperTab', name); for (const section of byId('keeperView').querySelectorAll('[data-section]')) section.hidden = section.dataset.section !== name; byId('dock').scrollTop = 0; }

  // 진행 화면을 열고 원하는 부분으로 옮긴다
  function openSection(name) { if (store.state.dock !== 'keeper') TRPG.app.openDock('keeper'); byId('keeperTabs').querySelector(`[data-value=${name}]`).click(); }

  // 비공개 자료를 서버에서 읽는다
  async function load() {
    if (!store.isAdmin()) { loaded = false; return; }
    try {
      const room = await api.loadKeeperRoom();
      combat = { active: false, round: 1, turnId: null, entries: [], ...room.combat };
      if (!noteDirty) byId('keeperNotes').value = room.notes;
      byId('keeperNotes').disabled = false; loaded = true; paint();
    } catch (error) { report('Keeper', error); }
  }
  // 로그아웃하면 비공개 자료를 화면에서 지운다
  function reset() { clearTimeout(noteTimer); loaded = noteDirty = false; combat = { active: false, round: 1, turnId: null, entries: [] }; byId('keeperNotes').value = ''; byId('keeperNotes').disabled = true; byId('combatList').replaceChildren(); byId('partyBoard').replaceChildren(); byId('groupResult').replaceChildren(); byId('difficulty').hidden = true; }
  // 메모를 저장한다
  async function saveNotes() {
    clearTimeout(noteTimer); if (!noteDirty || !loaded) return;
    const text = byId('keeperNotes').value; noteDirty = false; byId('noteStatus').textContent = '저장 중';
    try { await api.saveNotes(text); byId('noteStatus').textContent = '저장됨. 키퍼에게만 보입니다.'; } catch (error) { noteDirty = true; byId('noteStatus').textContent = '저장하지 못했습니다. 내용을 다시 고치면 재시도합니다.'; report('Keeper', error); }
  }

  // 화면을 다시 그린다. 입력 중인 줄이 있으면 그 영역은 그대로 둔다
  function paint() {
    if (!store.isAdmin() || store.state.dock !== 'keeper') return;
    byId('postPlace').textContent = `올라가는 곳: ${store.channelName(store.state.channelId)} (왼쪽에서 고른 이야기)`;
    const characters = store.heroes(), typing = box => box.contains(document.activeElement) && (document.activeElement.tagName === 'SELECT' || (document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox'));
    if (!typing(byId('partyBoard'))) byId('partyBoard').replaceChildren(...(characters.length ? characters.map(partyRow) : [make('p', { textContent: '아직 캐릭터가 없습니다.' })]));
    fillSelect(byId('checkTarget'), [['', '모두'], ...characters.filter(character => !character.is_hidden).map(character => [character.id, store.characterName(character.id)])]);
    if (!typing(byId('combatList'))) paintCombat();
  }
  // HP 막대와 피해, 회복 입력을 만든다
  function hpControl(values, name, apply, isFoe = false) {
    const amount = make('input', { inputMode: 'numeric', maxLength: 3, value: '1', ariaLabel: name + ' HP 변경량' });
    const button = (text, direction) => make('button', { type: 'button', className: direction < 0 ? 'hurt' : 'heal', textContent: text, ariaLabel: `${name} ${text}`, onclick: () => { const number = rules.toNumber(amount.value); if (!number || number < 0) { toast('변경할 HP를 숫자로 입력해 주세요'); return; } const before = { ...values }; apply(hpPatch(values, direction, number, isFoe), { direction, amount: number }); afterDamage(before, name, direction, number, isFoe); } });
    return make('div', { className: 'hpControl' }, hpMeter(values), button('피해', -1), amount, button('회복', 1));
  }
  // 피해나 회복으로 바뀌는 항목을 구한다. 캐릭터가 0에서 피해를 받으면 죽음 내성 실패가 더해진다
  function hpPatch(values, direction, amount, isFoe = false) {
    const before = rules.toNumber(values.hp), patch = rules.changeHp(values, direction, amount); if (isFoe) return patch;
    const absorbed = Math.min(Math.max(0, rules.toNumber(values.hpTemp) ?? 0), amount);
    if (direction < 0 && before === 0 && amount > absorbed) Object.assign(patch, rules.markDeath(values, 'Bad'));
    if (direction > 0 && before === 0 && Number(patch.hp) > 0) Object.assign(patch, rules.clearDeath());
    if (Number(patch.hp) === 0 && values.concentration) patch.concentration = false;
    return patch;
  }
  // 피해 뒤에 키퍼가 챙겨야 할 룰을 알려 준다
  function afterDamage(values, name, direction, amount, isFoe) {
    if (direction > 0) return;
    const before = rules.toNumber(values.hp) ?? 0, most = rules.toNumber(values.hpMax) ?? 0, left = before + Math.max(0, rules.toNumber(values.hpTemp) ?? 0) - amount;
    if (!isFoe && most > 0 && left <= -most) toast(`${name}: 남은 피해가 최대 HP 이상입니다. 즉사 규칙을 확인해 주세요`);
    else if (!isFoe && before === 0) toast(`${name}: HP 0에서 피해를 받아 죽음 내성 실패 1번을 더했습니다`);
    else if (left <= 0) toast(isFoe ? `${name}: 쓰러졌습니다` : `${name}: 의식을 잃었습니다. 차례마다 죽음 내성을 굴립니다`);
    else if (values.concentration) toast(`${name}: 집중 유지 건강 내성 DC ${rules.concentrationDc(amount)}`);
  }
  const conditionsOf = values => Array.isArray(values.conditions) ? values.conditions : [];
  // 상태 이상, 소진, 집중을 한 줄 글로 만든다
  const conditionText = values => [...conditionsOf(values), rules.toNumber(values.exhaustion) > 0 && `소진 ${values.exhaustion}단계`, values.concentration === true && '집중 중'].filter(Boolean).join(', ');
  // 상태 이상을 붙이고 떼는 줄을 만든다. 이름에 마우스를 올리면 효과가 보인다
  function conditionRow(values, name, apply, extra = null) {
    const now = conditionsOf(values), tired = rules.toNumber(values.exhaustion) ?? 0, effect = title => rulebook.CONDITIONS.find(([key]) => key === title)?.[2] || '';
    const add = make('select', { ariaLabel: name + ' 상태 추가', onchange: () => { if (add.value === 'exhaustion') apply({ exhaustion: String(Math.min(6, tired + 1)) }); else if (add.value === 'concentration') apply({ concentration: true }); else if (add.value) apply({ conditions: [...now, add.value] }); } });
    fillSelect(add, [['', '상태 추가'], ...rulebook.CONDITIONS.filter(([key]) => !now.includes(key)).map(([key]) => [key, key]), ...(tired < 6 ? [['exhaustion', '소진 +1']] : []), ...(values.concentration ? [] : [['concentration', '집중']])]);
    const chip = (text, title, patch) => make('button', { type: 'button', className: 'chipState', textContent: text + ' ×', title, ariaLabel: `${name} ${text} 없애기`, onclick: () => apply(patch) });
    return make('div', { className: 'states' }, ...now.map(key => chip(key, effect(key), { conditions: now.filter(item => item !== key) })), tired > 0 && chip(`소진 ${tired}`, `d20 판정 ${-2 * tired}, 이동 속도 -${5 * tired}피트`, { exhaustion: String(tired - 1) }), values.concentration === true && chip('집중', '피해를 받으면 건강 내성', { concentration: false }), add, extra);
  }
  // HP가 0인 캐릭터의 죽음 내성을 기록하는 줄을 만든다
  function deathRow(data, id) {
    if (rules.toNumber(data.hp) !== 0) return null;
    const ok = rules.deathCount(data, 'Ok'), bad = rules.deathCount(data, 'Bad'), button = (text, patch) => make('button', { type: 'button', className: 'plain', textContent: text, onclick: () => patchHp(id, patch) });
    return make('div', { className: 'states death' }, make('b', { textContent: bad >= 3 ? '사망' : ok >= 3 ? '안정됨' : `죽음 내성 성공 ${ok} · 실패 ${bad}` }), bad < 3 && ok < 3 && button('성공 +1', rules.markDeath(data, 'Ok')), bad < 3 && button('실패 +1', rules.markDeath(data, 'Bad')), button('자연 20', { hp: '1', ...rules.clearDeath() }), button('초기화', rules.clearDeath()));
  }

  // 숨긴 참가자는 기록에 남기지 않는다
  const isSecret = entry => entry.hidden || !!characterOf(entry)?.is_hidden;
  // 전투 중에 일어난 일을 채팅에 남긴다. 전투를 시작한 이야기에 올라간다
  function log(...lines) { if (combat.active) combatLog.add(combat.channelId ?? null, ...lines); }
  // 지금 차례를 알리는 줄을 만든다. 숨긴 참가자의 차례면 알리지 않는다
  function turnLine() { const entry = combat.entries.find(item => item.id === combat.turnId); return entry && !isSecret(entry) ? `▶ ${nameOf(entry)}의 차례` : ''; }
  // 이 참가자의 HP를 어디까지 보여 줄지 정한다. 플레이어 캐릭터는 시트가 공개되어 있으므로 늘 숫자로 보인다
  const viewOf = entry => entry.characterId && !store.isNpc(entry.characterId) ? 'exact' : entry.hpView || combat.hpView || 'look';
  // 적의 값을 바꾸고 기록한다
  function patchFoe(entry, patch, change) { if (!entry.hidden) log(...combatLog.changes(entry.name, entry, patch, change, viewOf(entry), false)); Object.assign(entry, patch); saveCombat(); }

  // 캐릭터의 HP를 저장한다
  async function patchHp(id, patch, change) {
    try {
      const old = { ...store.state.characters.get(id)?.data }, entry = combat.entries.find(item => item.characterId === id);
      const savedAt = await api.patchCharacter(id, patch), character = store.state.characters.get(id);
      if (character) { character.data = { ...character.data, ...patch }; character.updated_at = savedAt; }
      if (entry && !isSecret(entry)) log(...combatLog.changes(nameOf(entry), old, patch, change, viewOf(entry), !store.isNpc(id)));
      if (entry && store.isNpc(id)) saveCombat();
      document.activeElement?.blur(); paint();
    } catch (error) { report('Keeper', error); }
  }
  // 캐릭터 한 명의 현황 줄을 만든다
  function partyRow(character) {
    const { data, id } = character, { final } = rules.derive(data), name = store.characterName(id), stat = (label, value) => make('div', { className: 'stat' }, make('span', { textContent: label }), make('b', { textContent: value === null || value === undefined || value === '' ? '-' : value }));
    return make('article', { className: 'partyRow' + (character.is_hidden ? ' hiddenNpc' : '') }, make('button', { type: 'button', className: 'who', title: '시트 열기', onclick: () => TRPG.app.openSheet(id) }, store.avatar(id), make('span', {}, make('b', { textContent: name }), make('small', { textContent: character.owner_id ? store.memberName(character.owner_id) : character.is_hidden ? '담당 없음 · 숨김' : '담당 없음' }))),
      hpControl(data, name, (patch, change) => patchHp(id, patch, change)), make('div', { className: 'statLine' }, stat('방어도', data.ac), stat('상시 감지', final.passive), stat('통찰', final.insight === null ? null : signed(final.insight)), stat('조사', final.investigation === null ? null : signed(final.investigation)), stat('이동', data.speed), stat('주문 DC', final.spellDc)),
      make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', textContent: '시트 보기', onclick: () => TRPG.app.openSheet(id) }), !character.owner_id && make('button', { type: 'button', className: 'plain', textContent: character.is_hidden ? '공개' : '숨기기', onclick: () => toggleHidden(id) })),
      deathRow(data, id), conditionRow(data, name, patch => patchHp(id, patch)),
      make('label', { className: 'tick inspire' }, make('input', { type: 'checkbox', checked: data.inspiration === true, onchange: event => patchHp(id, { inspiration: event.target.checked }) }), make('span', { textContent: '영웅적 고양감' })));
  }

  // 전투 내용을 순서대로 저장한다. 숨긴 적과 HP는 서버가 걸러서 공개한다
  function saveCombat() {
    paintCombat(); const state = structuredClone(combat);
    state.entries.forEach(entry => { entry.name = nameOf(entry); const character = characterOf(entry); if (character?.is_hidden) entry.hidden = true; if (character && store.isNpc(character.id)) Object.assign(entry, { hp: character.data.hp, hpMax: character.data.hpMax }); });
    saving = saving.then(() => api.saveCombat(state)).catch(error => { report('Keeper', error); });
  }
  const order = () => combat.entries.sort((a, b) => b.initiative - a.initiative);
  // 전투 순서와 버튼을 그린다
  function paintCombat() {
    combat.entries = combat.entries.filter(entry => !entry.characterId || store.state.characters.has(entry.characterId));
    const button = (text, onclick, className = '') => make('button', { type: 'button', textContent: text, onclick, className });
    byId('combatActions').replaceChildren(...(combat.active ? [make('b', { textContent: combat.round + '라운드' }), button('다음 차례', nextTurn, 'gold'), button('전투 끝내기', endCombat, 'plain danger')] : [button('우선권 굴리고 전투 시작', startCombat, 'gold')]));
    fillSelect(byId('hpViewAll'), HP_VIEWS, combat.hpView || 'look'); paintDifficulty();
    byId('combatList').replaceChildren(...(combat.entries.length ? combat.entries.map(entry => {
      const character = characterOf(entry), name = nameOf(entry), hidden = entry.hidden || character?.is_hidden, now = combat.active && combat.turnId === entry.id;
      const initiative = make('input', { inputMode: 'numeric', maxLength: 3, value: entry.initiative ?? '', ariaLabel: name + ' 우선권', onchange: event => { entry.initiative = rules.toNumber(event.target.value) ?? 0; event.target.blur(); order(); saveCombat(); } });
      // 이 참가자만 다르게 공개하고 싶을 때 쓰는 선택 칸
      const view = viewOf(entry) && !(character && !store.isNpc(character.id)) && make('select', { className: 'hpView', ariaLabel: name + ' HP 공개', title: 'HP 공개', onchange: event => { entry.hpView = event.target.value || undefined; event.target.blur(); saveCombat(); } });
      if (view) fillSelect(view, [['', 'HP 공개: 전체 설정'], ...HP_VIEWS.map(([key, text]) => [key, 'HP: ' + text])], entry.hpView || '');
      return make('article', { className: 'combatRow' + (now ? ' now' : '') + (hidden ? ' hiddenNpc' : '') }, initiative, make('div', {}, make('b', { textContent: name }), make('small', { textContent: [now && '지금 차례', character ? '' : '적', !character && entry.hp === '0' && '쓰러짐', entry.ac && `방어도 ${entry.ac}`, character && character.data.ac && `방어도 ${character.data.ac}`, hidden && '숨김'].filter(Boolean).join(' · ') })),
        hpControl(character ? character.data : entry, name, (patch, change) => { if (character) patchHp(character.id, patch, change); else patchFoe(entry, patch, change); }, !character),
        make('div', { className: 'actions' }, !character && button(entry.hidden ? '공개' : '숨기기', () => { entry.hidden = !entry.hidden; if (!entry.hidden) log(`${entry.name}: 모습을 드러냄`, combat.turnId === entry.id && turnLine()); saveCombat(); }, 'plain'), button('빼기', () => { const wasTurn = combat.turnId === entry.id; if (!isSecret(entry)) log(`${name}: 전투에서 빠짐`); const round = combat.round; if (wasTurn) moveTurn(); combat.entries = combat.entries.filter(item => item !== entry); if (wasTurn && combat.entries.length) log(round !== combat.round && `■ ${combat.round}라운드`, turnLine()); if (!combat.entries.length) { log('■ 전투 종료'); combat.active = false; } saveCombat(); }, 'plain')),
        attackRow(entry, name), conditionRow(character ? character.data : entry, name, patch => { if (character) patchHp(character.id, patch); else patchFoe(entry, patch); }, view));
    }) : [make('p', { textContent: '적을 추가하거나 바로 전투를 시작할 수 있습니다. 담당 플레이어가 있는 캐릭터는 자동으로 참가합니다.' })]));
  }
  // 등장인물의 시트에 적힌 공격을 [이름, 명중, 피해] 목록으로 바꾼다
  const sheetAttacks = data => Array.from({ length: 6 }, (_, row) => ['name', 'attack', 'damage'].map(part => String(data[`weapon${row}${part}`] ?? '').trim())).filter(([title, hit, damage]) => title || hit || damage).map(([title, hit, damage]) => [title || '공격', rules.toNumber(hit) ?? 0, damage]);
  // 몬스터와 등장인물의 공격 버튼을 만든다
  function attackRow(entry, name) {
    const npc = store.isNpc(entry.characterId) ? characterOf(entry) : null, attacks = npc ? sheetAttacks(npc.data) : entry.attacks; if (!attacks?.length) return null;
    const secret = () => entry.hidden || !!npc?.is_hidden || byId('dice-secret').checked, roll = options => TRPG.diceTray.roll({ ...options, characterId: npc?.id ?? null, secret: secret() });
    return make('div', { className: 'states attacks' }, ...attacks.flatMap(([title, bonus, damage]) => { const dice = TRPG.diceTray.find(damage); return [make('button', { type: 'button', className: 'plain', textContent: `${title} ${signed(bonus)}`, title: '명중 굴리기', onclick: () => roll({ sides: 20, modifier: bonus + rules.penalty(npc ? npc.data : entry), label: `${name} ${title} 명중` }) }), dice && make('button', { type: 'button', className: 'plain', textContent: `피해 ${damage}`, onclick: () => roll({ ...dice, label: `${name} ${title} 피해` }) })]; }));
  }
  // 파티 레벨과 적의 경험치로 전투 난이도를 보여 준다
  function paintDifficulty() {
    const party = [...store.state.characters.values()].filter(character => character.owner_id), total = combat.entries.reduce((sum, entry) => sum + (entry.xp || 0), 0), box = byId('difficulty');
    box.hidden = !party.length || !total; if (box.hidden) return;
    const budget = [0, 1, 2].map(kind => party.reduce((sum, character) => sum + rulebook.BUDGET[Math.max(1, Math.min(20, rules.toNumber(character.data.level) ?? 1)) - 1][kind], 0));
    const level = total > budget[2] ? '높음을 넘음 (매우 위험)' : total > budget[1] ? '높음' : total > budget[0] ? '보통' : '낮음', each = Math.floor(total / party.length);
    box.replaceChildren(make('b', { textContent: `난이도 ${level}` }), make('span', { textContent: `적 경험치 ${total.toLocaleString('ko-KR')} · 예산 낮음 ${budget[0].toLocaleString('ko-KR')} / 보통 ${budget[1].toLocaleString('ko-KR')} / 높음 ${budget[2].toLocaleString('ko-KR')}` }), make('button', { type: 'button', className: 'plain', textContent: `1인당 경험치 ${each.toLocaleString('ko-KR')} 지급`, onclick: () => awardXp(party, each) }));
  }
  // 확인한 뒤 플레이어 캐릭터들에게 경험치를 나눠 준다
  async function awardXp(party, each) {
    if (!await TRPG.dialogs.confirm(`${party.map(character => store.characterName(character.id)).join(', ')}에게 경험치를 ${each}씩 줄까요?`, '경험치 지급', false)) return;
    for (const { id, data } of party) await patchHp(id, { xp: String((rules.toNumber(String(data.xp ?? '').replace(/,/g, '')) ?? 0) + each) });
    try { await post(`모두 경험치 ${each}점을 얻었습니다.`); } catch (error) { report('Keeper', error); }
  }
  // 도감에서 찾은 몬스터를 보여 준다
  function paintMonsters() {
    const words = byId('monsterSearch').value.trim().toLowerCase(), found = words ? monsters.filter(monster => monster.name.includes(words) || monster.english.toLowerCase().includes(words)).sort((left, right) => right.name.startsWith(words) - left.name.startsWith(words)) : [];
    byId('monsterList').replaceChildren(...(words && !found.length ? [make('p', { textContent: '도감에 없습니다. 아래의 "직접 적어서 추가"를 써 주세요.' })] : found.slice(0, MONSTER_LIMIT).map(monster => {
      const count = make('input', { inputMode: 'numeric', maxLength: 2, value: '1', ariaLabel: monster.name + ' 수' }), rating = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' }[monster.challenge] ?? monster.challenge;
      return make('article', { className: 'monster' }, make('div', {}, make('b', { textContent: monster.name }), make('small', { textContent: `${monster.english} · 도전 ${rating} · 경험치 ${monster.xp.toLocaleString('ko-KR')} · 방어도 ${monster.ac} · HP ${monster.hp} · 상시 감지 ${monster.passive}` })), count, make('button', { type: 'button', textContent: '추가', onclick: () => addMonsters(monster, count.value) }));
    })));
  }
  function addMonsters({ name, hp, initiative, ac, xp, attacks }, count) { return pushFoes({ name, count, hp: String(hp), bonus: initiative, hidden: byId('monsterHidden').checked, extra: { ac, xp, attacks } }); }

  // 적을 추가한다. 전투 중이면 우선권도 바로 굴린다
  async function addFoe(event) {
    event.preventDefault(); const name = byId('foeName').value.trim(); if (!name) return;
    const damage = byId('foeDamage').value.trim(), attack = byId('foeAttack').value.trim(), hit = rules.toNumber(byId('foeHit').value); if (damage && !TRPG.diceTray.find(damage)) { toast('피해는 1d6+2 처럼 적어 주세요'); return; }
    const extra = { ac: Math.max(0, rules.toNumber(byId('foeAc').value) ?? 0) || undefined, xp: Math.max(0, rules.toNumber(byId('foeXp').value) ?? 0) || undefined, attacks: attack || hit !== null || damage ? [[attack || '공격', hit ?? 0, damage]] : undefined };
    const added = await pushFoes({ extra, name, count: byId('foeCount').value, hp: String(Math.max(0, rules.toNumber(byId('foeHp').value) ?? 0)), bonus: rules.toNumber(byId('foeBonus').value) ?? 0, hidden: byId('foeHidden').checked });
    if (added) { byId('foeForm').reset(); byId('foeCount').value = '1'; byId('foeName').focus(); }
  }
  // 같은 적을 여럿 넣는다. 이미 같은 이름이 있으면 번호를 이어 붙인다
  async function pushFoes({ name, count, hp, bonus, hidden, extra = {} }) {
    if (!loaded) return false;
    const amount = Math.max(1, Math.min(20, rules.toNumber(count) ?? 1)), same = combat.entries.filter(entry => !entry.characterId && entry.name.replace(/ \d+$/, '') === name).length;
    if (combat.entries.length + amount > 50) { toast('전투에는 50명까지 넣을 수 있습니다'); return false; }
    try {
      const rolls = combat.active ? await api.rollInitiatives(amount) : Array(amount).fill(0);
      const added = rolls.map((roll, index) => ({ id: crypto.randomUUID(), name: amount + same > 1 ? `${name} ${same + index + 1}` : name, characterId: null, bonus, initiative: combat.active ? roll + bonus : 0, hp, hpMax: hp, hidden, ...extra })); combat.entries.push(...added);
      if (!hidden) log(`${added.map(entry => entry.name).join(', ')}: 전투에 나타남`);
      if (combat.active) order(); saveCombat(); return true;
    } catch (error) { report('Keeper', error); return false; }
  }
  // 플레이어 캐릭터와 적의 우선권을 굴려 전투를 시작한다
  async function startCombat(event) {
    if (!loaded) return; event.target.disabled = true;
    const present = new Set(combat.entries.map(entry => entry.characterId));
    for (const character of store.state.characters.values()) if (character.owner_id && !present.has(character.id)) combat.entries.push({ id: crypto.randomUUID(), characterId: character.id, name: '', initiative: 0 });
    if (!combat.entries.length) { toast('전투에 참가할 캐릭터나 적이 없습니다'); event.target.disabled = false; return; }
    try {
      const rolls = await api.rollInitiatives(combat.entries.length);
      combat.entries.forEach((entry, index) => { const character = characterOf(entry); entry.initiative = rolls[index] + (character ? rules.derive(character.data).final.initiative ?? 0 : entry.bonus ?? 0); });
      order(); Object.assign(combat, { active: true, round: 1, turnId: combat.entries[0].id, channelId: store.state.channelId }); saveCombat();
      log('■ 전투 시작', '순서: ' + combat.entries.filter(entry => !isSecret(entry)).map(entry => `${nameOf(entry)} ${entry.initiative}`).join(' > '), '■ 1라운드', turnLine());
    } catch (error) { event.target.disabled = false; report('Keeper', error); }
  }
  // 다음 사람에게 차례를 넘긴다. 마지막 다음은 새 라운드가 된다
  function moveTurn() { const index = combat.entries.findIndex(entry => entry.id === combat.turnId), next = (index + 1) % combat.entries.length; if (next === 0) combat.round += 1; combat.turnId = combat.entries[next].id; }
  function nextTurn() { const round = combat.round; moveTurn(); log(round !== combat.round && `■ ${combat.round}라운드`, turnLine()); saveCombat(); }
  // 확인한 뒤 전투를 끝내고 목록을 비운다
  async function endCombat() { if (!await TRPG.dialogs.confirm('전투를 끝내고 순서 목록을 비울까요? 캐릭터의 HP는 그대로 남습니다.', '전투 끝내기')) return; log('■ 전투 종료'); combatLog.flush(); combat = { active: false, round: 1, turnId: null, entries: [], hpView: combat.hpView }; saveCombat(); }

  // 모두의 판정을 기록 없이 굴려 키퍼에게만 보여 준다
  async function groupCheck(event) {
    event.preventDefault(); const key = byId('groupSkill').value, dc = rules.toNumber(byId('groupDc').value) ?? 15, party = [...store.state.characters.values()].filter(character => character.owner_id);
    if (!party.length) { toast('담당 플레이어가 있는 캐릭터가 없습니다'); return; }
    try {
      const rolls = await api.rollInitiatives(party.length);
      byId('groupResult').replaceChildren(...party.map((character, index) => { const bonus = (rules.derive(character.data).final[key] ?? 0) + rules.penalty(character.data), total = rolls[index] + bonus, passed = total >= dc; return make('p', { className: passed ? 'passed' : 'failed' }, make('b', { textContent: store.characterName(character.id) }), ` ${total} (${rolls[index]}${signed(bonus)}) ${passed ? '성공' : '실패'}`); }));
    } catch (error) { report('Keeper', error); }
  }
  // 낙하 피해를 굴린다. 10피트마다 1d6, 최대 20d6
  function rollFall(event) { event.preventDefault(); const height = Math.min(FALL_LIMIT_FT, rules.toNumber(byId('fallHeight').value) ?? 0), count = Math.floor(height / 10); if (count < 1) { toast('10피트 미만의 낙하는 피해가 없습니다'); return; } TRPG.diceTray.roll({ sides: 6, count, label: `낙하 피해 (${count * 10}피트)`, characterId: null }); }
  // 함정 피해를 굴리고 권장 DC를 이름에 적는다
  function rollTrap(event) { event.preventDefault(); const trap = TRAPS[Number(byId('trapLevel').value)], kind = Number(byId('trapKind').value); TRPG.diceTray.roll({ ...TRPG.diceTray.find(trap[kind]), label: `함정 피해 (내성 DC ${trap[kind + 2]})`, characterId: null }); }
  // 짧은 휴식을 알린다. 히트 다이스는 플레이어가 직접 굴린다
  async function shortRest() { try { await post('1시간 동안 짧은 휴식을 합니다. 히트 다이스를 굴려 HP를 회복할 수 있습니다.'); toast('짧은 휴식을 알렸습니다'); } catch (error) { report('Keeper', error); } }
  // 확인한 뒤 플레이어 캐릭터 모두에게 긴 휴식을 적용한다
  async function longRest() {
    const party = [...store.state.characters.values()].filter(character => character.owner_id), resting = party.filter(character => (rules.toNumber(character.data.hp) ?? 1) > 0), out = party.filter(character => !resting.includes(character));
    if (!resting.length) { toast('긴 휴식을 할 수 있는 플레이어 캐릭터가 없습니다'); return; }
    if (!await TRPG.dialogs.confirm(`${resting.map(character => store.characterName(character.id)).join(', ')}의 HP, 히트 다이스, 주문 슬롯을 모두 회복하고 임시 HP를 없애고 소진을 1단계 줄일까요?${out.length ? ` HP가 0인 ${out.map(character => store.characterName(character.id)).join(', ')}은(는) 제외됩니다.` : ''}`, '긴 휴식', false)) return;
    for (const { id, data } of resting) await patchHp(id, rules.longRest(data));
    try { await post('8시간의 긴 휴식을 마쳤습니다.'); } catch (error) { report('Keeper', error); }
  }

  // 지문을 올린다. 채널을 정하지 않으면 전체 이야기에 올라간다
  async function post(body, channelId = null) { TRPG.chat.addEntry('message', await api.sendMessage({ ...store.placeOf(channelId), character_id: null, kind: 'narration', body })); }
  async function sendScene(event) { event.preventDefault(); const text = byId('sceneText').value.trim(); if (!text) return; try { await post(text, store.state.channelId); byId('sceneText').value = ''; toast('지문을 보냈습니다'); } catch (error) { report('Keeper', error); } }
  // 선택한 사람에게 판정을 요청하는 글을 올린다
  async function requestCheck(event) { event.preventDefault(); const skill = byId('checkSkill').value; if (!skill) return; try { await post(`${byId('checkTarget').value ? store.characterName(byId('checkTarget').value) : '모두'}, ${skill} 판정을 해 주세요.`, store.state.channelId); toast('판정을 요청했습니다'); } catch (error) { report('Keeper', error); } }

  // 캐릭터를 플레이어에게 숨기거나 공개한다
  async function toggleHidden(id) {
    const character = store.state.characters.get(id), hidden = !character.is_hidden;
    try { await api.setHidden(id, hidden); character.is_hidden = hidden; toast(hidden ? '플레이어에게 숨겼습니다' : '모두에게 공개했습니다'); if (combat.entries.some(entry => entry.characterId === id)) { if (!hidden) log(`${store.characterName(id)}: 모습을 드러냄`); saveCombat(); } TRPG.app.paint(); } catch (error) { report('Keeper', error); }
  }
  // 등장인물을 전투 목록에 넣는다
  async function addToCombat(id) {
    if (!loaded) await load(); if (!loaded) return;
    if (combat.entries.some(entry => entry.characterId === id)) { toast('이미 전투 목록에 있습니다'); return; }
    try {
      const bonus = rules.derive(store.state.characters.get(id).data).final.initiative ?? 0, [face] = combat.active ? await api.rollInitiatives(1) : [0];
      combat.entries.push({ id: crypto.randomUUID(), characterId: id, name: '', initiative: combat.active ? face + bonus : 0 }); if (combat.active) order(); if (!store.state.characters.get(id).is_hidden) log(`${store.characterName(id)}: 전투에 나타남`); saveCombat(); toast('전투 목록에 넣었습니다');
    } catch (error) { report('Keeper', error); }
  }

  // 전투 막대의 이름 아래에 붙일 상태. 플레이어 캐릭터는 HP를, 나머지는 겉모습만 보여 준다
  function bannerStatus(entry) {
    const character = entry.characterId ? store.state.characters.get(entry.characterId) : null, data = character?.data, exact = character && !store.isNpc(character.id) && rules.toNumber(data.hpMax);
    const ill = character ? conditionText(data) : (entry.conditions || []).join(', ');
    return [exact ? hpMeter(data) : entry.hpMax ? hpMeter(entry) : entry.look && lookBadge(entry.look), ill && make('small', { className: 'ill', textContent: ill })].filter(Boolean);
  }
  // 모든 사람에게 보이는 전투 안내 막대를 그린다
  function paintBanner() {
    const { encounter } = store.state, bar = byId('turnBar'), entries = encounter?.active ? encounter.entries : [];
    bar.hidden = !encounter?.active; if (bar.hidden) return;
    const label = entry => entry.characterId && store.state.characters.has(entry.characterId) ? store.characterName(entry.characterId) : entry.name, mine = entries.find(entry => entry.id === encounter.turn_id && entry.characterId && store.state.characters.get(entry.characterId)?.owner_id === store.state.userId && store.state.userId);
    bar.classList.toggle('mine', !!mine);
    bar.replaceChildren(make('b', { textContent: `전투 ${encounter.round}라운드` }), ...(mine ? [make('strong', { textContent: '내 차례입니다' })] : !encounter.turn_id ? [make('strong', { textContent: '누군가의 차례' })] : []), make('ol', {}, ...entries.map(entry => { const item = make('li', {}, make('span', { textContent: label(entry) }), ...bannerStatus(entry)); if (entry.id === encounter.turn_id) item.setAttribute('aria-current', 'true'); return item; })));
  }

  return { build, openSection, load, reset, paint, paintBanner, saveNotes, toggleHidden, addToCombat, post, hpPatch, conditionText, hasUnsaved: () => noteDirty };
})();
