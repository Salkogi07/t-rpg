'use strict';
// 레벨 올리기: HP, 히트 다이스, 주문 슬롯, 새 특성, 항상 준비되는 주문을 한 번에 시트에 적고, 되돌릴 수 있게 기억한다
TRPG.levelUp = (() => {
  const { byId, make, segments, fillSelect, report, toast, signed } = TRPG.util, { store, rules, classFeatures: logic, ruleText, spellPicker } = TRPG;
  const SCORE_LIMIT = 20, AREA_LIMIT = 12000, LINE_AREAS = ['features', 'features2', 'feats'];
  const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className }), close = () => byId('dialog').close();
  const number = (data, key) => rules.toNumber(data[key]), modifierOf = score => Math.floor((score - 10) / 2);

  // ---------- 계산 ----------
  // 고정값으로 오르는 HP. 히트 다이스 절반 + 1이다
  const fixedGain = info => info.die / 2 + 1;
  // 종족이나 서브클래스가 레벨마다 더해 주는 HP
  function bonusHp(data, info, next, subclass) { const draconic = info.english === 'Sorcerer' && logic.isFreeSubclass(info, subclass); return (/드워프|dwarf/i.test(data.species ?? '') ? 1 : 0) + (draconic ? next === logic.SUBCLASS_LEVEL ? 3 : next > logic.SUBCLASS_LEVEL ? 1 : 0 : 0); }
  // 표의 값과 시트의 값이 같을 때만 바꾼다. 직접 다르게 적은 칸은 건드리지 않는다
  function slotPatch(data, info, level, next) {
    const before = logic.slotsOf(info, level), after = logic.slotsOf(info, next); if (!after) return {};
    return Object.fromEntries(after.map((count, index) => [`slot${index + 1}`, count, before[index]]).filter(([key, count, old]) => count !== old || (count && !String(data[key] ?? '').trim())).filter(([key, , old]) => { const written = String(data[key] ?? '').trim(); return !written || Number(written) === old; }).map(([key, count]) => [key, count ? String(count) : '']));
  }
  // 새로 얻는 특성. 서브클래스를 늦게 고르면(catchUp) 지난 레벨의 서브클래스 특성도 함께 들어간다
  const gained = (info, next, withSubclass, catchUp) => logic.classList(info, next, withSubclass).filter(({ level, source }) => level === next || (catchUp && source === 'subclass'));
  // 무료 룰에 없는 서브클래스의 특성을 적을 빈칸을 만든다. 이 레벨에 얻는 특성이 없으면 null
  function blankFeature(info, next, subclass, catchUp) {
    if (!subclass || logic.isFreeSubclass(info, subclass)) return null; const levels = logic.subclassLevels(info), level = catchUp ? levels.filter(from => from <= next).at(-1) : levels.find(from => from === next);
    return level ? { id: crypto.randomUUID(), name: `${subclass.slice(0, 40)} ${level}레벨 특성`, level: String(level), text: '', max: 0, recover: 'long' } : null;
  }
  // 표에서 바뀌는 숫자를 [이름, 전, 후]로 모은다
  function changesOf(data, info, level, next) {
    const prof = value => 2 + Math.floor((value - 1) / 4), list = [['숙련 보너스', signed(prof(level)), signed(prof(next))], ...Object.keys(info.growth).map(name => [name, info.growth[name][level - 1], info.growth[name][next - 1]])], before = logic.slotsOf(info, level), after = logic.slotsOf(info, next);
    if (after && info.english !== 'Warlock') after.forEach((count, index) => list.push([`${index + 1}레벨 슬롯`, before[index], count])); return list.filter(([, from, to]) => String(from) !== String(to)).map(([name, from, to]) => [name, from === '-' ? 0 : from, to]);
  }

  // ---------- 창 ----------
  // 레벨 올리기 창을 연다
  async function open() {
    const id = store.state.characterId; if (!store.canEdit(id)) return; try { await logic.load(); } catch (error) { report('LevelUp', error); return; }
    const data = TRPG.sheet.valuesOf(id), info = logic.classOf(data), level = logic.levelOf(data);
    if (!info) { toast('시트의 "클래스" 칸에 클래스 이름 하나(예: 클레릭)를 적어 주세요. 멀티클래스는 직접 올려야 합니다'); return; } if (!level) { toast('시트의 "레벨" 칸에 지금 레벨을 적어 주세요'); return; } if (level >= logic.LAST_LEVEL) { toast('이미 가장 높은 레벨입니다'); return; }
    const next = level + 1, die = info.die, hpMode = make('div', { className: 'segments', role: 'group', ariaLabel: 'HP 정하기' }), gains = make('div', { className: 'gainList' }), hpText = make('b'), needXp = TRPG.levelXp[next - 1], haveXp = rules.toNumber(String(data.xp ?? '').replace(/,/g, '')), submit = make('button', { textContent: `${next}레벨로 올리기` });
    const tile = (name, ...value) => make('div', {}, make('small', { textContent: name }), ...value), arrow = (from, to) => make('b', {}, make('span', { textContent: `${from} → ` }), String(to));

    // 3레벨에 고르는 서브클래스. 이미 적혀 있으면 묻지 않는다
    const askSubclass = next >= logic.SUBCLASS_LEVEL && !String(data.subclass ?? '').trim(), choices = logic.subclassesOf(info), subclassPick = make('div', { className: 'chips', role: 'group', ariaLabel: '서브클래스 고르기' }), subclassHint = make('p', { className: 'cap' }), subclassName = make('input', { maxLength: 60, hidden: true, placeholder: '서브클래스 이름', ariaLabel: '서브클래스 이름', oninput: paint });
    const subclassNow = () => !askSubclass ? String(data.subclass ?? '') : picked === 'own' ? subclassName.value.trim() : choices[picked]?.name ?? '';
    // 서브클래스 버튼을 그린다. 고르면 새 특성 목록도 바뀐다
    let picked = next === logic.SUBCLASS_LEVEL ? 0 : 'later';
    function paintChoices() { subclassPick.replaceChildren(...[...choices.map(({ name }, index) => [index, name]), ['own', '직접 적기'], ['later', '나중에']].map(([value, name]) => { const chip = button(name, () => { picked = value; paintChoices(); paint(); }, 'chipPick'); chip.setAttribute('aria-pressed', value === picked); return chip; })); }
    // 능력치 향상 레벨이면 능력치나 재주를 고른다
    const improves = info.improvements.includes(next), epic = next === logic.EPIC_LEVEL, scored = rules.ABILITIES.filter(({ key }) => number(data, key) !== null), pickMode = make('div', { className: 'segments', role: 'group', ariaLabel: '능력치와 재주' }), firstScore = make('select', { ariaLabel: '올릴 능력치 1', onchange: paint }), secondScore = make('select', { ariaLabel: '올릴 능력치 2', onchange: paint }), featName = make('input', { maxLength: 60, placeholder: '재주 이름', ariaLabel: '재주 이름', autocomplete: 'off' });
    const scoreRow = make('div', { className: 'makeGrid' }, firstScore, secondScore), featRow = make('div', {}, featName, make('datalist', { id: 'featNames' }, ...TRPG.characterRules.filter(chapter => chapter.id === (epic ? 'feats-epic' : 'feats-general') || chapter.id === 'feats-origin').flatMap(({ items }) => items).filter(([title]) => title !== '능력치 향상').map(([title]) => make('option', { value: title })))); featName.setAttribute('list', 'featNames');
    for (const select of [firstScore, secondScore]) fillSelect(select, [['', '능력치 고르기 (+1)'], ...scored.map(({ key, name }) => [key, `${name} ${number(data, key)} (+1)`])], '');
    const boosts = () => { const patch = {}; if (improves && pickMode.dataset.value === 'score') for (const { value } of [firstScore, secondScore]) if (value) patch[value] = Math.min(Math.max(SCORE_LIMIT, number(data, value)), (patch[value] ?? number(data, value)) + 1); return patch; };
    // 건강이 오르면 지난 레벨의 HP도 함께 오른다
    const hpParts = () => { const before = modifierOf(number(data, 'con') ?? 10), after = modifierOf(boosts().con ?? number(data, 'con') ?? 10); return { modifier: after, past: (after - before) * level, extra: bonusHp(data, info, next, subclassNow()) }; };
    const gainFrom = face => { const { modifier, past, extra } = hpParts(); return Math.max(1, face + modifier) + past + extra; };

    // 새 특성 목록과 HP 안내를 다시 그린다. 이미 끈 항목은 기억한다
    const skipped = new Set();
    function paint() {
      const most = number(data, 'hpMax'), fixed = hpMode.dataset.value === 'fixed', withSubclass = logic.isFreeSubclass(info, subclassNow()), features = gained(info, next, withSubclass, askSubclass), before = new Set(logic.grantedSpells(info, level, logic.hasSubclass(data, info)).map(([name]) => name)), spells = logic.grantedSpells(info, next, withSubclass).map(([name]) => name).filter(name => !before.has(name));
      hpText.replaceChildren(make('span', { textContent: `${most ?? '-'} → ` }), fixed ? String((most ?? 0) + gainFrom(fixedGain(info))) : `${most ?? 0} + 굴림`);
      const pick = (key, title, note, detail) => { const box = make('input', { type: 'checkbox', checked: !skipped.has(key), ariaLabel: title + ' 넣기', onchange: () => box.checked ? skipped.delete(key) : skipped.add(key) }), view = detail && ruleText.detailToggle(detail); return make('div', { className: 'gainRow' }, box, make('div', {}, make('b', { textContent: title }), make('p', { textContent: note })), view && view.button, view && view.place); };
      // 무료 룰에 없는 서브클래스는 설명을 넣을 수 없으므로, 책을 보고 적을 빈칸을 만들어 준다
      const blank = blankFeature(info, next, subclassNow(), askSubclass); subclassHint.hidden = picked === 'later'; subclassHint.textContent = withSubclass ? '무료 룰에 있는 서브클래스라서 특성 설명이 저절로 들어갑니다.' : '무료 룰에는 특성 설명이 없는 서브클래스입니다. 이름을 적고, 책을 보고 채울 특성 칸을 만들어 둡니다.';
      gains.replaceChildren(...(blank ? [pick('blank', blank.name, '설명은 비어 있습니다. 올린 뒤 "특성" 화면에서 "고치기"를 눌러 책의 내용을 적어 주세요.')] : []), ...features.map(({ key, title, text, detail }) => pick(key, title, text, detail)), ...(spells.length ? [pick('spells', '항상 준비되는 주문', `${spells.join(', ')}. 시트의 주문 칸에도 적습니다.`)] : []), ...(features.length || spells.length || blank ? [] : [make('p', { textContent: improves || epic ? '이 레벨에는 아래에서 고르는 것이 전부입니다.' : '이 레벨에는 새 특성이 없습니다. HP와 표의 숫자가 오릅니다.' })]));
      scoreRow.hidden = pickMode.dataset.value !== 'score'; featRow.hidden = pickMode.dataset.value !== 'feat'; subclassName.hidden = picked !== 'own';
    }
    segments(hpMode, [['fixed', `고정값 (${fixedGain(info)} ${signed(modifierOf(number(data, 'con') ?? 10))})`], ['roll', `d${die} 굴리기`]], 'fixed', paint); paintChoices();
    segments(pickMode, [...(improves && scored.length ? [['score', '능력치 올리기']] : []), ['feat', '재주 얻기'], ['later', '나중에']], improves && scored.length ? 'score' : 'feat', paint);

    TRPG.dialogs.open(make('form', { className: 'levelUp', onsubmit: async event => {
      event.preventDefault(); submit.disabled = true;
      try {
        let face = fixedGain(info);
        if (hpMode.dataset.value === 'roll') { const result = await TRPG.diceTray.roll({ sides: die, label: `${next}레벨 HP`, characterId: id, secret: false }); if (!result) { submit.disabled = false; return; } face = result.total; }
        const fresh = TRPG.sheet.valuesOf(id); if (logic.levelOf(fresh) !== level) { close(); toast('그사이 레벨이 바뀌었습니다. 다시 열어 주세요'); return; }
        await commit(id, fresh, { info, level, next, hpGain: gainFrom(face), subclass: askSubclass ? subclassNow() : null, scores: boosts(), feat: (improves || epic) && pickMode.dataset.value === 'feat' ? featName.value.trim() : '', skipped, subclassNow: subclassNow() }); finish(info, level, next);
      } catch (error) { report('LevelUp', error); submit.disabled = false; }
    } }, make('h2', { textContent: `레벨 올리기 · ${info.name}` }), make('p', { className: 'levelMove' }, make('span', { textContent: level + '레벨 → ' }), make('b', { textContent: next + '레벨' })),
      haveXp !== null && haveXp < needXp && make('p', { className: 'cap', textContent: `경험치 ${haveXp.toLocaleString('ko-KR')} / ${needXp.toLocaleString('ko-KR')}. 경험치가 모자라도 키퍼가 허락했다면 올릴 수 있습니다.` }),
      make('div', { className: 'tiles' }, tile('최대 HP', hpText), ...changesOf(data, info, level, next).map(([name, from, to]) => tile(name, arrow(from, to)))), hpMode, askSubclass && make('div', { className: 'gainPick' }, make('h3', { textContent: '서브클래스' }), subclassPick, subclassName, subclassHint),
      make('h3', { textContent: '새로 얻는 특성' }), gains, (improves || epic) && make('div', { className: 'gainPick' }, make('h3', { textContent: epic ? '에픽 은혜 재주' : '능력치 향상' }), pickMode, scoreRow, featRow), make('p', { className: 'cap', textContent: '시트에 직접 적은 내용은 지우지 않습니다. 올린 뒤 "특성" 화면에서 되돌릴 수 있습니다.' }), make('div', { className: 'actions' }, button('취소', close), submit)));
    byId('dialog').classList.add('wide'); paint();
  }

  // ---------- 저장 ----------
  // 고른 내용을 시트에 적고, 되돌릴 때 쓸 이전 값을 함께 저장한다
  async function commit(id, data, { info, level, next, hpGain, subclass, scores, feat, skipped, subclassNow }) {
    const values = { level: String(next), ...slotPatch(data, info, level, next), ...Object.fromEntries(Object.entries(scores).map(([key, score]) => [key, String(score)])) }, most = number(data, 'hpMax'), hp = number(data, 'hp');
    values.hpMax = String((most ?? 0) + hpGain); if (hp !== null) values.hp = String(hp + hpGain);
    if (!String(data.hdMax ?? '').trim() || new RegExp(`^${level}d${info.die}$`, 'i').test(String(data.hdMax).trim())) values.hdMax = `${next}d${info.die}`;
    if (number(data, 'prof') === 2 + Math.floor((level - 1) / 4)) values.prof = signed(2 + Math.floor((next - 1) / 4)); if (subclass) values.subclass = subclass;
    // 특성 이름은 시트의 특성 칸 끝에 한 줄씩 더한다. 이미 적혀 있으면 건너뛴다
    const lines = Object.fromEntries(LINE_AREAS.map(area => [area, []])), written = LINE_AREAS.map(area => String(data[area] ?? '')).join('\n'), withSubclass = logic.isFreeSubclass(info, subclassNow), blank = skipped.has('blank') ? null : blankFeature(info, next, subclassNow, !!subclass);
    for (const { key, title, source, level: from } of gained(info, next, withSubclass, !!subclass)) if (!skipped.has(key) && !written.includes(title)) lines[source === 'subclass' ? 'features2' : 'features'].push(`${from} ${title}`); if (feat) lines.feats.push(feat);
    for (const area of LINE_AREAS) { const text = [String(data[area] ?? '').trimEnd(), ...lines[area]].filter(Boolean).join('\n'); if (lines[area].length && text.length <= AREA_LIMIT) values[area] = text; else lines[area] = []; }
    const before = new Set(logic.grantedSpells(info, level, logic.hasSubclass(data, info)).map(([name]) => name)), added = skipped.has('spells') ? { patch: {}, rows: [] } : spellPicker.patchFor(data, logic.grantedSpells(info, next, withSubclass).map(([name]) => name).filter(name => !before.has(name)));
    const changes = Object.fromEntries(Object.entries(values).filter(([key]) => !LINE_AREAS.includes(key) && key !== 'hp').map(([key, value]) => [key, [data[key] ?? '', value]]));
    await TRPG.sheet.apply(id, { ...values, ...added.patch, ...(blank && { customFeatures: [...logic.customOf(data), blank] }), levelUndo: { level: next, hpGain, changes, lines, rows: added.rows, blankId: blank?.id ?? null } });
  }
  // 올린 뒤 이어서 할 일을 알려 준다
  function finish(info, level, next) {
    const more = ['준비 주문', '소마법'].map(name => [name, (logic.growthOf(info, name, next) || 0) - (logic.growthOf(info, name, level) || 0)]).filter(([, count]) => count > 0), go = action => () => { close(); action(); };
    TRPG.dialogs.open(make('h2', { textContent: `${next}레벨이 되었습니다` }), more.length ? make('p', { textContent: `${more.map(([name, count]) => `${name} ${count}개`).join(', ')}를 더 고를 수 있습니다.` }) : make('p', { textContent: '새 특성은 "특성" 화면에서 자세히 볼 수 있습니다.' }), make('div', { className: 'actions' }, button('닫기', close), button('특성 보기', go(() => TRPG.features.toggle(true)), more.length ? 'plain' : ''), more.length ? button('주문 추가', go(() => TRPG.spellPicker.open()), '') : ''));
  }
  // 마지막으로 올린 레벨을 되돌린다. 그 뒤에 직접 고친 칸은 그대로 둔다
  async function undo(id) {
    const data = TRPG.sheet.valuesOf(id), memo = data.levelUndo; if (!memo || !store.canEdit(id)) return;
    if (!await TRPG.dialogs.confirm(`${memo.level}레벨로 올리면서 바뀐 HP, 슬롯, 특성, 주문을 ${memo.level - 1}레벨 때로 되돌릴까요? 그 뒤에 직접 고친 칸은 그대로 둡니다.`, '되돌리기', false)) return;
    const patch = { levelUndo: null }, hp = number(data, 'hp');
    for (const [key, [before, after]] of Object.entries(memo.changes ?? {})) if (String(data[key] ?? '') === String(after)) patch[key] = before;
    if (hp !== null && 'hpMax' in patch) patch.hp = String(Math.max(Math.min(1, hp), Math.min(hp - memo.hpGain, rules.toNumber(patch.hpMax) ?? hp)));
    for (const [area, lines] of Object.entries(memo.lines ?? {})) if (LINE_AREAS.includes(area) && lines.length) { const left = String(data[area] ?? '').split('\n'); for (const line of lines) { const index = left.lastIndexOf(line); if (index >= 0) left.splice(index, 1); } patch[area] = left.join('\n'); }
    // 만들어 둔 특성 칸은 아직 비어 있을 때만 지운다
    if (memo.blankId) patch.customFeatures = logic.customOf(data).filter(item => item.id !== memo.blankId || item.text);
    for (const { row, name } of memo.rows ?? []) if (data[`spell${row}name`] === name) Object.assign(patch, spellPicker.clearPatch(row));
    try { await TRPG.sheet.apply(id, patch); toast(`${memo.level - 1}레벨로 되돌렸습니다`); } catch (error) { report('LevelUp', error); }
  }

  return { open, undo };
})();
