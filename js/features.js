'use strict';
// 시트의 특성 화면: 클래스, 서브클래스, 종족과 재주, 직접 적은 특성을 모아 보여 주고 남은 횟수를 센다
TRPG.features = (() => {
  const { byId, make, segments, report, toast } = TRPG.util, { store, rules, classFeatures: logic, ruleText } = TRPG;
  const PIP_LIMIT = 8, NAME_LIMIT = 60, TEXT_LIMIT = 2000, CUSTOM_LIMIT = 100, SOURCES = [['class', '클래스'], ['subclass', '서브클래스'], ['origin', '종족·재주'], ['custom', '직접 적은 것']];
  const openDetails = new Set(); let opened = false, tab = 'all', loading = false, wanted = null;
  const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className });
  const current = () => { const id = store.state.characterId, character = store.state.characters.get(id); return character && { id, data: TRPG.sheet.valuesOf(id), editable: store.canEdit(id) }; };

  // 시트와 특성 화면을 바꿔 보여 준다. 장비 화면이 열려 있으면 닫는다
  function toggle(open = !opened) { if (open && TRPG.inventory.isOpen()) TRPG.inventory.toggle(false); opened = open; byId('sheetDesk').hidden = open || TRPG.inventory.isOpen(); byId('features').hidden = !open; paint(); }
  // 룰 자료를 불러온 뒤 다시 그린다
  async function prepare() { if (loading || logic.isReady()) return; loading = true; try { await logic.load(); TRPG.sheet.paint(); } catch (error) { report('Features', error); } loading = false; }
  // 룰북에서 고른 특성을 내 시트에서 펼쳐 보여 준다
  function show(key) { wanted = key; openDetails.add(key); tab = 'all'; toggle(true); }

  // 바뀐 값을 시트에 저장한다
  const apply = patch => { document.activeElement?.blur(); return TRPG.sheet.apply(store.state.characterId, patch); };
  // 남은 횟수와 쓰기 버튼을 만든다. 적으면 마름모로, 많거나 점수면 숫자로 보여 준다
  function useRow(use, data, editable) {
    const pips = use.max <= PIP_LIMIT && use.unit === '회', change = amount => apply(logic.spend(data, use, amount)), label = make('span', { className: 'useLeft', textContent: `${use.name ? use.name + ' ' : ''}${use.left} / ${use.max}${use.unit === '회' ? '' : use.unit}` }); label.title = '남은 횟수 / 최대';
    const marks = pips && make('span', { className: 'pips', role: 'img', ariaLabel: `${use.max} 중 ${use.left} 남음` }, ...Array.from({ length: use.max }, (_, index) => make('i', { className: index < use.left ? 'on' : '' })));
    if (!editable) return make('div', { className: 'useRow' }, label, marks);
    const amount = !pips && make('input', { inputMode: 'numeric', maxLength: 3, value: '1', ariaLabel: `${use.name || '쓸'} 양` }), read = () => pips ? 1 : Math.max(0, rules.toNumber(amount.value) ?? 0);
    const spendButton = button(pips ? '1회 쓰기' : '쓰기', () => { const count = read(); if (!count) { toast('쓸 양을 숫자로 적어 주세요'); return; } if (count > use.left) { toast('남은 것보다 많이 쓸 수 없습니다'); return; } change(-count); }, ''); spendButton.disabled = !use.left;
    const back = button('되돌리기', () => change(read())); back.disabled = use.left === use.max; return make('div', { className: 'useRow' }, label, marks, amount, spendButton, back);
  }
  const rechargeText = uses => { const texts = uses.map(use => use.short >= use.max ? '짧은 휴식이나 긴 휴식에 모두' : use.short ? `짧은 휴식에 ${use.short}회, 긴 휴식에 모두` : '긴 휴식에 모두'); return texts.every(text => text === texts[0]) ? texts[0] : texts.join(' / '); };

  // 특성 카드 하나를 만든다
  function card(feature, { id, data, editable }) {
    const { key, title, level, uses, rolls, now } = feature, toggleView = feature.detail && ruleText.detailToggle(feature.detail, openDetails.has(key), open => open ? openDetails.add(key) : openDetails.delete(key));
    const facts = [...(now ? [now] : []), ...(uses.length && feature.source !== 'custom' ? [['회복', rechargeText(uses)]] : [])], inRules = !feature.bookOnly && (feature.source === 'class' || feature.source === 'subclass');
    const table = feature.table && make('div', { className: 'ruleTable' }, make('table', {}, make('thead', {}, make('tr', {}, ...feature.table.head.map(text => make('th', { textContent: text })))), make('tbody', {}, ...feature.table.rows.map(row => make('tr', {}, ...row.map(text => make('td', { textContent: text })))))));
    return make('article', { className: 'featureCard', dataset: { feature: key } }, make('div', { className: 'featureTop' }, level && make('span', { className: 'levelTag', textContent: level + '레벨' }), make('h3', { textContent: title })),
      ...uses.map(use => useRow(use, data, editable)), ...(feature.bookOnly ? [TRPG.bookNotes.panel(key, title)] : feature.source === 'custom' ? [feature.text && make('p', { className: 'memoText', textContent: feature.text })] : ruleText.brief(feature.text, { withoutRecharge: uses.length > 0, facts })), table,
      make('div', { className: 'featureTools' }, toggleView && toggleView.button, ...(editable ? rolls.map(({ name, formula }) => button(`${name} ${formula} 굴리기`, () => TRPG.diceTray.roll({ ...TRPG.diceTray.parse(formula), label: name, characterId: id }), 'gold')) : []),
        inRules && button('룰에서 보기', () => TRPG.app.openRule(...key.split('/'))), feature.source !== 'custom' && !feature.bookOnly && button('채팅에 올리기', () => TRPG.chat.share(`[특성] ${title}\n${feature.text || '표는 룰에서 볼 수 있습니다.'}`)), editable && feature.custom && button('고치기', () => edit(feature.custom))), toggleView && toggleView.place);
  }

  // 특성 화면과 여는 버튼을 갱신한다
  function paint() {
    const now = current(); if (!now) return; const { id, data, editable } = now, list = logic.listFor(data), info = logic.classOf(data), level = logic.levelOf(data);
    byId('openFeatures').classList.toggle('plain', !opened); byId('openFeatures').textContent = opened ? '시트로 돌아가기' : list.length ? `특성 ${list.length}` : '특성'; if (!logic.isReady()) prepare();
    const nextXp = level && level < logic.LAST_LEVEL && TRPG.levelXp?.[level], ready = !!nextXp && (rules.toNumber(String(data.xp ?? '').replace(/,/g, '')) ?? 0) >= nextXp; byId('levelUp').classList.toggle('gold', ready); byId('levelUp').textContent = ready ? '레벨 올리기 (경험치 충분)' : '레벨 올리기';
    if (!opened) return; const box = byId('features'); if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    const counts = Object.fromEntries(SOURCES.map(([key]) => [key, list.filter(({ source }) => source === key).length])), tabs = make('div', { className: 'segments', role: 'group', ariaLabel: '특성 나누기' }), shown = SOURCES.filter(([key]) => counts[key]); if (tab !== 'all' && !counts[tab]) tab = 'all';
    segments(tabs, [['all', `전체 ${list.length}`], ...shown.map(([key, name]) => [key, `${key === 'subclass' ? String(data.subclass).trim().slice(0, 20) : name} ${counts[key]}`])], tab, value => { tab = value; paint(); });
    const undo = data.levelUndo, help = !logic.isReady() ? '특성을 불러오는 중입니다.' : !info ? '시트의 "클래스" 칸에 클래스 이름 하나(예: 클레릭)를 적으면 특성이 저절로 나옵니다. 멀티클래스는 "특성 추가"로 적어 주세요.' : !level ? '시트의 "레벨" 칸에 1~20을 적으면 특성이 저절로 나옵니다.' : '';
    const order = SOURCES.map(([key]) => key), visible = list.filter(({ source }) => tab === 'all' || source === tab).sort((a, b) => (b.uses.length > 0) - (a.uses.length > 0) || order.indexOf(a.source) - order.indexOf(b.source) || (b.level ?? 0) - (a.level ?? 0));
    box.replaceChildren(make('div', { className: 'bar' }, make('h2', { textContent: `${store.characterName(id)}의 특성` }), editable && make('div', { className: 'actions' }, undo && undo.level === level && button(`${undo.level}레벨 올린 것 되돌리기`, () => TRPG.levelUp.undo(id)), button('짧은 휴식', () => rest(data, false)), button('긴 휴식', () => rest(data, true)), button('특성 추가', () => edit(null), ''))),
      shown.length > 1 ? tabs : '', help ? make('p', { textContent: help }) : '', info && level >= logic.SUBCLASS_LEVEL && !logic.hasSubclass(data, info) ? subclassNote(info, data, editable) : '', make('div', { className: 'featureList' }, ...visible.map(feature => card(feature, now))));
    if (wanted) { const target = [...box.querySelectorAll('[data-feature]')].find(node => node.dataset.feature === wanted); if (logic.isReady()) { wanted = null; target?.scrollIntoView({ block: 'center' }); } }
  }
  // 서브클래스를 아직 안 적었거나 무료 룰에 없는 것일 때 안내한다
  function subclassNote(info, data, editable) {
    const written = String(data.subclass ?? '').trim();
    // 시트의 특성 칸에 이미 적어 둔 글이 있으면 여기서도 펼쳐 볼 수 있게 한다
    const memo = [data.features, data.features2].map(text => String(text ?? '').trim()).filter(Boolean).join('\n\n'), place = make('p', { className: 'memoText subclassMemo', textContent: memo, hidden: true }), show = memo && written && button('시트에 적어 둔 글 보기', () => { place.hidden = !place.hidden; show.textContent = place.hidden ? '시트에 적어 둔 글 보기' : '시트에 적어 둔 글 접기'; });
    return make('div', { className: 'featureNote' }, make('p', { textContent: written ? `"${written}"은(는) 유료 책에만 있어서 설명이 저절로 나오지 않습니다. 아래 "${written} 특성" 칸에 한 사람이 적으면 파티 모두에게 나옵니다. 시트에 적어 둔 글을 가져올 수도 있습니다.` : '3레벨부터 서브클래스 특성을 얻습니다. 하나를 고르거나 시트의 "서브클래스" 칸에 직접 적어 주세요. 특성 설명이 저절로 나오는 것은 첫 번째뿐입니다.' }), editable && !written && make('div', { className: 'chips' }, ...logic.subclassesOf(info).map(({ name }) => button(name, () => apply({ subclass: name }), 'chipPick'))), show, show && place);
  }

  // 휴식으로 횟수를 회복한다. 긴 휴식은 HP와 주문 슬롯까지 바뀌므로 확인한다
  async function rest(data, long) {
    if (long && !await TRPG.dialogs.confirm('HP, 히트 다이스, 주문 슬롯, 특성 횟수를 모두 회복하고 임시 HP를 없애고 소진을 1단계 줄일까요?', '긴 휴식', false)) return;
    apply(long ? rules.longRest(data) : logic.shortRest(data)); toast(long ? '긴 휴식을 마쳤습니다' : '짧은 휴식으로 회복하는 특성을 되돌렸습니다. 히트 다이스는 따로 굴려 주세요');
  }

  // 특성을 직접 적거나 고치는 창을 연다. 룰에 있는 이름을 고르면 설명이 채워진다
  function edit(item) {
    const { data } = current(), list = logic.customOf(data), known = logic.isReady() ? [...TRPG.characterRules.filter(({ group }) => group === 'feats').flatMap(({ items }) => items.map(([title, text]) => [title, text])), ...TRPG.characterClasses.flatMap(info => info.features.map(({ title, text }) => [`${title} (${info.name})`, text]))] : [];
    const field = (label, control) => make('label', {}, make('span', { textContent: label }), control), name = make('input', { value: item?.name ?? '', maxLength: NAME_LIMIT, required: true, autocomplete: 'off', placeholder: '예: 경계, 달의 결사: 전투 야생 변신' }), level = make('input', { value: item?.level ?? '', inputMode: 'numeric', maxLength: 2, placeholder: '3' }), max = make('input', { value: item?.max || '', inputMode: 'numeric', maxLength: 2, placeholder: '없으면 비워 두기' });
    const recover = make('div', { className: 'segments', role: 'group', ariaLabel: '회복하는 때' }), text = make('textarea', { value: item?.text ?? '', maxLength: TEXT_LIMIT, rows: 6, placeholder: '효과와 조건' }); segments(recover, [['long', '긴 휴식'], ['short', '짧은 휴식에도']], item?.recover ?? 'long'); name.setAttribute('list', 'knownFeatures');
    name.onchange = () => { const found = known.find(([title]) => title === name.value.trim()); if (found && !text.value.trim() && typeof found[1] === 'string') text.value = found[1]; };
    const saveList = next => { byId('dialog').close(); apply({ customFeatures: next }); };
    TRPG.dialogs.open(make('form', { onsubmit: event => {
      event.preventDefault(); const saved = { id: item?.id ?? crypto.randomUUID(), name: name.value.trim(), level: level.value.trim(), text: text.value.trim(), max: Math.max(0, rules.toNumber(max.value) ?? 0), recover: recover.dataset.value }; if (!saved.name) return;
      if (!item && list.length >= CUSTOM_LIMIT) { toast(`직접 적는 특성은 ${CUSTOM_LIMIT}개까지입니다`); return; } saveList(item ? list.map(old => old.id === item.id ? saved : old) : [...list, saved]);
    } }, make('h2', { textContent: item ? '특성 고치기' : '특성 추가' }), make('p', { className: 'cap', textContent: '이름 칸에서 재주나 다른 클래스의 특성을 고르면 설명이 채워집니다. 무료 룰에 없는 특성은 직접 적어 주세요.' }), make('datalist', { id: 'knownFeatures' }, ...known.map(([title]) => make('option', { value: title }))),
      field('이름', name), make('div', { className: 'makeGrid' }, field('얻은 레벨', level), field('쓸 수 있는 횟수', max)), field('회복하는 때', recover), field('설명', text), make('div', { className: 'actions' }, item && button('삭제', async () => { if (await TRPG.dialogs.confirm(`"${item.name}" 특성을 지울까요?`, '특성 삭제')) saveList(list.filter(old => old.id !== item.id)); }, 'plain danger'), button('취소', () => byId('dialog').close()), make('button', { textContent: '저장' }))));
    name.focus();
  }
  // 화면을 연결한다
  function build() { byId('openFeatures').onclick = () => toggle(); byId('levelUp').onclick = () => TRPG.levelUp.open(); byId('addSpell').onclick = () => TRPG.spellPicker.open(); }

  return { build, paint, toggle, show, isOpen: () => opened };
})();
