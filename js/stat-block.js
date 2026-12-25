'use strict';
// 몬스터와 NPC의 능력치표: 한 장으로 보여 주고, 숙련 기술과 행동을 원하는 만큼 더한다
TRPG.statBlock = (() => {
  const { make, fillSelect, signed, toast } = TRPG.util, { rules } = TRPG;
  const DATA_PATH = 'js/data/stat-blocks.js', SKILL_LIMIT = 30, ACTION_LIMIT = 40;
  const KINDS = { trait: '특성', action: '행동', bonus: '추가 행동', reaction: '반응행동', legendary: '전설적 행동' };
  // 표 위쪽에 글로 적는 항목: [열쇠, 이름, 입력 예시]
  const LINES = [['type', '종류', '예: 중형 인간형, 중립'], ['speed', '이동 속도', '예: 30피트, 비행 60피트'], ['gear', '장비', '예: 가죽 갑옷, 롱보우'], ['senses', '감각', '예: 암시야 60피트, 상시 감지 12'], ['languages', '언어', '예: 공용어'], ['resist', '저항', '예: 냉기, 화염'], ['vulnerable', '취약', '예: 광휘'], ['immune', '면역', '예: 독, 중독']];
  const SKILL_NAMES = rules.ABILITIES.flatMap(ability => ability.skills.map(([, name]) => name));
  const modifierOf = score => Math.floor((score - 10) / 2);
  const hasContent = block => !!block && (LINES.some(([key]) => block[key]) || !!block.skills?.length || !!block.actions?.length || !!Object.keys(block.abilities || {}).length);

  // 도감 자료를 불러온다. 키퍼가 전투나 인물 화면을 쓸 때만 필요하다
  const load = () => TRPG.util.loadScript(DATA_PATH);
  // 도감의 영문 이름으로 능력치표를 찾는다
  const find = english => TRPG.statBlocks?.[english] ?? null;

  // 굴림 버튼을 만든다. onRoll이 없으면 글자로만 보여 준다
  function rollButton(text, options, onRoll, title = '굴리기') { return onRoll && options ? make('button', { type: 'button', className: 'plain statRoll', textContent: text, title, onclick: () => onRoll(options) }) : make('b', { textContent: text }); }
  // 피해 글자를 굴림 버튼으로 바꾼다. 주사위 식이 아니면 글자로 둔다
  function damageButton(label, name, damage, onRoll) { const dice = TRPG.diceTray?.find(damage); return rollButton(`${label} ${damage}`, dice && { ...dice, label: `${name} ${label}` }, onRoll); }

  // 능력치표를 그린다. penalty는 소진으로 d20에 붙는 벌점이다
  function render(block, { onRoll = null, penalty = 0 } = {}) {
    const check = (label, bonus) => ({ sides: 20, modifier: bonus + penalty, label });
    const abilities = rules.ABILITIES.filter(({ key }) => block.abilities?.[key]).map(({ key, name }) => {
      const [score, modifier, save] = block.abilities[key];
      return make('tr', {}, make('th', { textContent: name }), make('td', { textContent: score }), make('td', {}, rollButton(signed(modifier), check(name + ' 판정', modifier), onRoll)), make('td', {}, rollButton(signed(save), check(name + ' 내성', save), onRoll)));
    });
    const table = rows => make('table', {}, make('thead', {}, make('tr', {}, ...['능력', '점수', '수정치', '내성'].map(text => make('th', { textContent: text })))), make('tbody', {}, ...rows));
    const line = ([key, name]) => block[key] && make('p', {}, make('b', { textContent: name }), ' ' + block[key]);
    const actionRow = action => make('div', { className: 'statAction' }, make('b', { textContent: action.name + (action.limit ? ` (${action.limit})` : '') }), action.save && make('span', { className: 'statSave', textContent: action.save }),
      Number.isInteger(action.hit) && rollButton('명중 ' + signed(action.hit), check(action.name + ' 명중', action.hit), onRoll), action.damage && damageButton('피해', action.name, action.damage, onRoll), action.extra && damageButton('추가 피해', action.name, action.extra, onRoll), action.text && make('p', { textContent: action.text }));
    return make('div', { className: 'statBlock' }, ...LINES.slice(0, 2).map(line), abilities.length > 0 && make('div', { className: 'statTables' }, table(abilities.slice(0, 3)), abilities.length > 3 && table(abilities.slice(3))),
      block.skills?.length > 0 && make('p', { className: 'statSkills' }, make('b', { textContent: '숙련 기술' }), ...block.skills.map(([name, bonus]) => rollButton(`${name} ${signed(bonus)}`, check(name, bonus), onRoll))), ...LINES.slice(2).map(line),
      ...Object.entries(KINDS).flatMap(([kind, title]) => { const list = (block.actions || []).filter(action => action.kind === kind); return list.length ? [make('h4', { textContent: title }), ...list.map(actionRow)] : []; }));
  }

  // 줄을 더하고 빼는 입력 목록을 만든다. makeRow는 { node, read }를 돌려준다
  function rowList(limit, onChange) {
    const box = make('div', { className: 'statRows' }), rows = new Map();
    function add(row) {
      if (rows.size >= limit) { toast(`${limit}개까지 적을 수 있습니다`); return; }
      const line = make('div', { className: 'statRow' }, row.node, make('button', { type: 'button', className: 'plain danger', textContent: '삭제', onclick: () => { rows.delete(line); line.remove(); onChange?.(); } }));
      rows.set(line, row); box.append(line); return row;
    }
    return { box, add, read: () => [...rows.values()].map(row => row.read()) };
  }
  // 기술 한 줄. 목록에 없는 기술은 직접 적을 수 있다
  function skillRow([name = '', bonus = ''] = []) {
    const title = make('input', { value: name, maxLength: 20, placeholder: '기술', ariaLabel: '기술 이름', autocomplete: 'off' }), value = make('input', { value: bonus === '' ? '' : signed(bonus), inputMode: 'numeric', maxLength: 4, placeholder: '+4', ariaLabel: '기술 보너스', autocomplete: 'off' });
    title.setAttribute('list', 'statSkillNames');
    return { node: make('div', { className: 'statSkill' }, title, value), focus: () => title.focus(), read: () => title.value.trim() && [title.value.trim(), rules.toNumber(value.value) ?? 0] };
  }
  // 특성이나 행동 한 줄. 명중, 피해, 내성, 횟수는 필요할 때만 적는다
  function actionRow(action = { kind: 'action' }) {
    const input = (key, label, placeholder, maxLength, value = action[key] ?? '') => make('input', { value, maxLength, placeholder, ariaLabel: label, title: label, autocomplete: 'off' });
    const kind = make('select', { ariaLabel: '종류' }), name = input('name', '이름', '이름 (예: 다중 공격)', 60), hit = input('hit', '명중 보너스', '명중 +4', 4, Number.isInteger(action.hit) ? signed(action.hit) : ''), damage = input('damage', '피해', '피해 1d6+2 관통', 40), extra = input('extra', '추가 피해', '추가 피해 2d6 독', 40), save = input('save', '내성', '내성 (민첩 DC 13)', 30), limit = input('limit', '횟수', '횟수 (재충전 5~6)', 40);
    const text = make('textarea', { value: action.text || '', maxLength: 1500, rows: 2, placeholder: '설명 (사거리, 효과)', ariaLabel: '설명' });
    fillSelect(kind, Object.entries(KINDS), action.kind);
    return { node: make('div', { className: 'statActionForm' }, kind, name, hit, damage, extra, save, limit, text), focus: () => name.focus(), read: () => {
      if (!name.value.trim() && !text.value.trim()) return null;
      const result = { kind: kind.value, name: name.value.trim() || KINDS[kind.value] }, bonus = rules.toNumber(hit.value); if (bonus !== null) result.hit = bonus;
      for (const [key, control] of Object.entries({ damage, extra, save, limit, text })) if (control.value.trim()) result[key] = control.value.trim();
      return result;
    } };
  }

  // 능력치표를 고치는 입력칸을 만든다. read()는 저장할 값을, fill()은 다른 표로 바꿔 채운다
  function editor(initial) {
    const box = make('div', { className: 'statEditor' }); let parts = null;
    function fill(block = {}) {
      const lines = Object.fromEntries(LINES.map(([key, name, placeholder]) => [key, make('input', { value: block[key] || '', maxLength: 200, placeholder, autocomplete: 'off', ariaLabel: name })]));
      const abilities = Object.fromEntries(rules.ABILITIES.map(({ key, name }) => {
        const [score = '', , save = ''] = block.abilities?.[key] || [], scoreInput = make('input', { value: score, inputMode: 'numeric', maxLength: 2, placeholder: '10', ariaLabel: name + ' 점수', autocomplete: 'off' }), saveInput = make('input', { value: save === '' ? '' : signed(save), inputMode: 'numeric', maxLength: 3, ariaLabel: name + ' 내성 보너스', autocomplete: 'off' });
        const hint = () => { const value = rules.toNumber(scoreInput.value); saveInput.placeholder = value === null ? '내성' : signed(modifierOf(value)); }; scoreInput.addEventListener('input', hint); hint();
        return [key, { score: scoreInput, save: saveInput }];
      }));
      const skills = rowList(SKILL_LIMIT), actions = rowList(ACTION_LIMIT), add = (list, row) => list.add(row)?.focus();
      (block.skills || []).forEach(skill => skills.add(skillRow(skill))); (block.actions || []).forEach(action => actions.add(actionRow(action)));
      parts = { lines, abilities, skills, actions };
      box.replaceChildren(make('datalist', { id: 'statSkillNames' }, ...SKILL_NAMES.map(value => make('option', { value }))),
        make('div', { className: 'statLines' }, ...LINES.map(([key, name]) => make('label', {}, make('span', { textContent: name }), lines[key]))),
        make('h4', { textContent: '능력치 점수와 내성 (내성을 비우면 수정치로 계산)' }), make('div', { className: 'statAbilities' }, ...rules.ABILITIES.map(({ key, name }) => make('div', {}, make('span', { textContent: name }), abilities[key].score, abilities[key].save))),
        make('h4', { textContent: '숙련 기술' }), skills.box, make('button', { type: 'button', className: 'plain', textContent: '기술 추가', onclick: () => add(skills, skillRow()) }),
        make('h4', { textContent: '특성과 행동' }), actions.box, make('div', { className: 'statAdd' }, ...Object.entries(KINDS).map(([kind, title]) => make('button', { type: 'button', className: 'plain', textContent: title + ' 추가', onclick: () => add(actions, actionRow({ kind })) }))));
    }
    // 입력한 값을 저장할 형태로 모은다
    function read() {
      const block = { skills: parts.skills.read().filter(Boolean), actions: parts.actions.read().filter(Boolean), abilities: {} };
      for (const [key, control] of Object.entries(parts.lines)) if (control.value.trim()) block[key] = control.value.trim();
      for (const [key, { score, save }] of Object.entries(parts.abilities)) { const value = rules.toNumber(score.value); if (value !== null) block.abilities[key] = [value, modifierOf(value), rules.toNumber(save.value) ?? modifierOf(value)]; }
      return block;
    }
    fill(initial || {}); return { node: box, read, fill };
  }

  // 능력치표만 따로 고치는 창을 연다
  function openEditor(title, block, onSave) {
    const form = editor(block);
    TRPG.dialogs.open(make('form', { id: 'statForm', onsubmit: event => { event.preventDefault(); TRPG.util.byId('dialog').close(); onSave(form.read()); } }, make('h2', { textContent: title }), form.node, make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', textContent: '취소', onclick: () => TRPG.util.byId('dialog').close() }), make('button', { textContent: '저장' }))));
    TRPG.util.byId('dialog').classList.add('wide');
  }
  // 명중이나 피해가 있는 행동만 [이름, 명중, 피해] 목록으로 바꾼다
  const attacksOf = block => (block?.actions || []).filter(action => Number.isInteger(action.hit) || (action.damage && !action.save)).map(action => [action.name, action.hit ?? 0, action.damage || '']);

  return { KINDS, load, find, render, editor, openEditor, attacksOf, hasContent };
})();
