'use strict';
// 장비 관리: 물품의 수량, 무게, 착용 여부, 세부 설명을 적고 운반 무게를 계산한다
TRPG.inventory = (() => {
  const { byId, make, money, priceField, pounds, report, toast, signed, COINS } = TRPG.util, { store, api, rules, catalog } = TRPG;
  const WEAPON_ROWS = 6, NAME_LIMIT = 80, NOTE_LIMIT = 1000;
  let opened = false;

  // 시트와 장비 화면을 바꿔 보여 준다
  function toggle(open = !opened) { if (open && TRPG.features.isOpen()) TRPG.features.toggle(false); opened = open; byId('sheetDesk').hidden = opened || TRPG.features.isOpen(); byId('inventory').hidden = !opened; paint(); }
  // 서버가 돌려준 캐릭터를 화면에 반영한다
  function accept(character) { const known = store.state.characters.get(character.id); store.state.characters.set(character.id, { ...known, ...character }); TRPG.app.paint(); }
  // 가진 돈을 읽기 쉽게 적는다
  const purse = data => COINS.map(([coin, name]) => { const count = Number(String(data[coin] ?? '').replace(/[\s,]/g, '')) || 0; return count ? count.toLocaleString('ko-KR') + name : ''; }).filter(Boolean).join(' ') || '없음';
  // 무게 막대를 만든다. 한도를 넘으면 붉게 바뀐다
  function weightMeter({ total, limit, over }) { const fill = make('i', { className: over ? 'low' : '' }); fill.style.width = limit ? Math.min(100, total / limit * 100) + '%' : '0%'; return make('span', { className: 'hpMeter weightMeter' }, fill, make('b', { textContent: limit === null ? pounds(total) : `${Number(total.toFixed(1)).toLocaleString('ko-KR')} / ${pounds(limit)}` })); }

  // 장비 버튼의 무게와 장비 화면을 갱신한다
  function paint() {
    const character = store.state.characters.get(store.state.characterId); if (!character) return;
    const { id, data } = character, load = rules.carry(data), items = rules.itemsOf(data), editable = store.canEdit(id), button = byId('openItems');
    button.textContent = opened ? '시트로 돌아가기' : `장비 관리 · ${pounds(Number(load.total.toFixed(1)))}${load.over ? ' (초과)' : ''}`; button.classList.toggle('plain', !opened); button.classList.toggle('danger', load.over && !opened);
    if (!opened || byId('inventory').contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA') return;
    const cell = (label, value, className = '') => make('span', { className, dataset: { label }, textContent: value });
    const row = item => make('article', { className: 'itemRow' + (item.equipped ? ' worn' : '') }, make('div', { className: 'itemName' }, item.catalogId ? make('button', { type: 'button', className: 'itemLink', textContent: item.name, title: '물품 정보 보기', onclick: () => TRPG.shop.peek(item.catalogId, character) }) : make('b', { textContent: item.name }), item.note && make('small', { textContent: item.note })), cell('수량', `${item.quantity}개`), cell('무게', pounds(item.weight * item.quantity)), cell('값', item.price ? money(item.price) : '-'),
      make('div', { className: 'actions' }, item.catalogId && make('button', { type: 'button', className: 'plain', textContent: '정보', onclick: () => TRPG.shop.peek(item.catalogId, character) }), editable && make('button', { type: 'button', className: 'plain', textContent: item.equipped ? '벗기' : '착용', onclick: () => save(id, { ...item, equipped: !item.equipped }) }), editable && make('button', { type: 'button', className: 'plain', textContent: '고치기', onclick: () => edit(id, item) })));
    byId('inventory').replaceChildren(
      make('div', { className: 'bar' }, make('h2', { textContent: `${store.characterName(id)}의 장비` }), editable && make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', textContent: '도감에서 찾기', onclick: () => TRPG.shop.openCodex() }), make('button', { type: 'button', textContent: '물품 추가', onclick: () => edit(id, null) }))),
      make('div', { className: 'loadBox' }, weightMeter(load), load.over && make('p', { className: 'warnText', textContent: '운반 한도를 넘었습니다. 한도를 넘는 무게를 끌거나 들면 이동 속도가 5피트를 넘을 수 없습니다. 이동 속도 칸은 자동으로 바꾸지 않습니다.' }),
        make('p', { className: 'cap', textContent: `물품 ${pounds(load.items)} · 동전 ${load.coins.toLocaleString('ko-KR')}개 ${pounds(load.coinWeight)} · ${load.limit === null ? '근력 점수를 적으면 운반 한도가 계산됩니다' : '운반 한도 = 근력 x 15 (중형과 소형)'}` }), make('p', {}, '가진 돈 ', make('b', { className: 'coinText', textContent: purse(data) }))),
      ...(items.length ? [...items].sort((a, b) => !!b.equipped - !!a.equipped).map(row) : [make('p', { textContent: editable ? '아직 적은 물품이 없습니다. "물품 추가"로 적거나 상점에서 사면 여기에 들어옵니다.' : '적힌 물품이 없습니다.' })]),
      data.equipment && make('section', {}, make('h3', { textContent: '시트의 장비 메모' }), make('p', { className: 'memoText', textContent: data.equipment })));
  }

  // 물품 하나를 저장한다
  async function save(id, item) { try { accept(await api.saveItem(id, item)); return true; } catch (error) { report('Inventory', error); return false; } }
  // 물품을 더하거나 고치는 창을 연다. 도감에 있는 이름을 고르면 무게와 값이 채워진다
  function edit(id, item, preset = null) {
    const start = item ?? preset ?? { name: '', quantity: 1, weight: 0, price: 0, equipped: false, note: '' }; let catalogId = start.catalogId ?? null, price = priceField(start.price);
    const input = (value, properties) => make('input', { value, autocomplete: 'off', ...properties }), name = input(start.name, { maxLength: NAME_LIMIT, required: true, placeholder: '예: 밧줄, 아버지의 검' }), quantity = input(start.quantity, { inputMode: 'numeric', maxLength: 4, required: true }), weight = input(start.weight, { inputMode: 'decimal', maxLength: 8, required: true });
    const note = make('textarea', { value: start.note, maxLength: NOTE_LIMIT, rows: 4, placeholder: '효과, 생김새, 남은 횟수, 얽힌 이야기' }), equipped = make('input', { type: 'checkbox', checked: start.equipped }), priceBox = make('div', {}, price.node), field = (label, control) => make('label', {}, make('span', { textContent: label }), control);
    name.setAttribute('list', 'catalogNames');
    name.onchange = () => { const found = catalog.list.find(entry => entry.category !== 'service' && entry.name === name.value.trim()); if (!found || found.id === catalogId) return; catalogId = found.id; weight.value = found.weight; price = priceField(found.price); priceBox.replaceChildren(price.node); if (!note.value) note.value = TRPG.shop.summary(found).slice(0, NOTE_LIMIT); };
    TRPG.dialogs.open(make('form', { onsubmit: async event => {
      event.preventDefault(); const count = rules.toNumber(quantity.value), pound = Number(weight.value.trim()), cost = price.read();
      if (!(count >= 1 && count <= 9999) || !(pound >= 0 && pound <= 100000) || cost === null) { toast('수량, 무게, 가격을 숫자로 적어 주세요'); return; }
      event.submitter.disabled = true; const saved = await save(id, { id: item?.id ?? crypto.randomUUID(), name: name.value.trim(), quantity: count, weight: pound, price: cost, equipped: equipped.checked, note: note.value.trim(), ...(catalogId && { catalogId }) });
      event.submitter.disabled = false; if (saved) byId('dialog').close();
    } }, make('h2', { textContent: item ? '물품 고치기' : '물품 추가' }), make('datalist', { id: 'catalogNames' }, ...catalog.list.filter(entry => entry.category !== 'service').map(entry => make('option', { value: entry.name, label: [entry.english, ...entry.aliases, ...entry.families].join(', ') }))), field('이름', name),
      make('div', { className: 'makeGrid' }, field('수량', quantity), field('개당 무게 (파운드)', weight)), make('div', {}, make('span', { className: 'cap', textContent: '개당 값' }), priceBox), field('세부 설명', note), make('label', { className: 'tick' }, equipped, make('span', { textContent: '착용 중' })),
      make('div', { className: 'actions' }, item && make('button', { type: 'button', className: 'plain danger', textContent: '삭제', onclick: () => remove(id, item) }), item && catalog.find(item.catalogId)?.category === 'weapon' && make('button', { type: 'button', className: 'plain', textContent: '시트 무기 칸에 넣기', onclick: () => { byId('dialog').close(); addWeapon(id, item.catalogId, item.name); } }), make('button', { type: 'button', className: 'plain', textContent: '취소', onclick: () => byId('dialog').close() }), make('button', { textContent: '저장' }))));
    name.focus();
  }
  // 확인한 뒤 물품을 지운다
  async function remove(id, item) { if (!await TRPG.dialogs.confirm(`"${item.name}" ${item.quantity}개를 모두 지울까요? 되돌릴 수 없습니다.`, '물품 삭제')) return; try { accept(await api.removeItem(id, item.id)); } catch (error) { report('Inventory', error); } }

  // 숙련 여부를 시트에서 읽는다. 적힌 내용만으로 알 수 없으면 null
  function trained(data, item) {
    if (item.category === 'armor') return data[{ light: 'armorLight', medium: 'armorMedium', heavy: 'armorHeavy', shield: 'armorShield' }[item.group]] === true;
    const written = String(data[item.category === 'weapon' ? 'weaponProf' : 'toolProf'] ?? ''); if (!written.trim() || !['weapon', 'tool'].includes(item.category)) return null;
    if (written.includes(item.name) || written.toLowerCase().includes(item.english.toLowerCase())) return true;
    return item.category === 'weapon' && (item.group.startsWith('simple') ? /단순|simple/i : /군용|martial/i).test(written) ? true : null;
  }
  // 무기의 명중과 피해를 계산해 시트의 빈 무기 칸에 적는다
  async function addWeapon(id, catalogId, name) {
    const item = catalog.find(catalogId), data = store.state.characters.get(id).data, { final } = rules.derive(data); if (!item) return;
    const row = Array.from({ length: WEAPON_ROWS }, (_, index) => index).find(index => !['name', 'attack', 'damage'].some(part => String(data[`weapon${index}${part}`] ?? '').trim())); if (row === undefined) { toast('시트의 무기 칸이 가득 찼습니다'); return; }
    const strength = final.strMod ?? 0, dexterity = final.dexMod ?? 0, modifier = item.terms.includes('교묘함') ? Math.max(strength, dexterity) : item.group.endsWith('Ranged') ? dexterity : strength, [dice, kind] = item.damage.split(' '), known = trained(data, item);
    const patch = { [`weapon${row}name`]: name, [`weapon${row}attack`]: signed(modifier + (known ? final.prof ?? 0 : 0)), [`weapon${row}damage`]: `${dice}${modifier ? signed(modifier) : ''} ${kind}`, [`weapon${row}note`]: [item.properties, item.mastery].filter(Boolean).join(', ').slice(0, 200) };
    try { const savedAt = await api.patchCharacter(id, patch), character = store.state.characters.get(id); character.data = { ...character.data, ...patch }; character.updated_at = savedAt; TRPG.app.paint(); toast(known ? '시트의 무기 칸에 넣었습니다' : '무기 칸에 넣었습니다. 숙련 여부를 알 수 없어 숙련 보너스는 더하지 않았습니다'); } catch (error) { report('Inventory', error); }
  }

  return { toggle, paint, accept, edit, addWeapon, trained, purse, weightMeter, isOpen: () => opened };
})();
