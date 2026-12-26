'use strict';
// 주문 고르기: 내 클래스의 주문을 레벨별로 보여 주고 시트의 빈 주문 칸에 넣는다. 시트에 적힌 주문의 설명도 연다
TRPG.spellPicker = (() => {
  const { byId, make, segments, fillSelect, report, toast } = TRPG.util, { store, rules, classFeatures: logic, ruleText, sheetLayout } = TRPG;
  const PARTS = ['level', 'name', 'time', 'range', 'note', 'C', 'R', 'M'], CHECKS = ['C', 'R', 'M'];
  const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className });
  const levelName = level => level ? `${level}레벨` : '소마법', cleanName = text => String(text ?? '').replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();

  // 시트에 적힌 이름(한국어나 영어)과 같은 주문을 찾는다
  function find(text) { const name = cleanName(text); return name && logic.isReady() ? TRPG.spells.find(spell => spell.name.toLowerCase() === name || spell.english.toLowerCase() === name) ?? null : null; }
  // 시트의 주문 줄을 [줄 번호, 이름]으로 모은다
  const rowsOf = data => Array.from({ length: sheetLayout.spellRows }, (_, row) => [row, String(data[`spell${row}name`] ?? '').trim()]);
  const freeRow = data => rowsOf(data).find(([row]) => !['level', 'name', 'time', 'range', 'note'].some(part => String(data[`spell${row}${part}`] ?? '').trim()))?.[0];
  // 주문 하나를 시트 칸에 맞는 값으로 바꾼다
  function rowPatch(row, spell) {
    // 책에만 있는 주문은 이름과 레벨만 넣고, 나머지 칸은 직접 적게 비워 둔다
    if (spell.bookOnly) return { ...clearPatch(row), [`spell${row}level`]: String(spell.level), [`spell${row}name`]: spell.name };
    const note = [/소모/.test(spell.components) || /금화/.test(spell.components) ? spell.components.replace(/^[VSM, ]+/, '').replace(/[()]/g, '') : '', /^집중/.test(spell.duration) ? spell.duration.replace(/^집중, /, '') : ''].filter(Boolean).join(', ');
    return { [`spell${row}level`]: String(spell.level), [`spell${row}name`]: spell.name, [`spell${row}time`]: spell.time.replace(/ \(의식 가능\)/, '').split(':')[0], [`spell${row}range`]: spell.range, [`spell${row}note`]: note, [`spell${row}C`]: /^집중/.test(spell.duration), [`spell${row}R`]: /의식 가능/.test(spell.time), [`spell${row}M`]: /M/.test(spell.components) };
  }
  // 이름 목록을 빈 칸에 차례로 넣을 저장 내용을 만든다. 이미 있는 주문은 건너뛴다
  function patchFor(data, names) {
    const patch = {}, rows = []; for (const name of names) { const spell = find(name), now = { ...data, ...patch }; if (!spell || rowsOf(now).some(([, written]) => find(written) === spell)) continue; const row = freeRow(now); if (row === undefined) break; Object.assign(patch, rowPatch(row, spell)); rows.push({ row, name: spell.name }); }
    return { patch, rows };
  }
  // 주문 줄 하나를 비울 저장 내용을 만든다
  const clearPatch = row => Object.fromEntries(PARTS.map(part => [`spell${row}${part}`, CHECKS.includes(part) ? false : '']));

  // 주문 설명을 만든다. 주문 수치, 효과, 높은 레벨에서의 변화 순서다
  function describe(spell) {
    const more = TRPG.ruleDetails?.spells[spell.english], view = more && ruleText.detailToggle(more);
    if (spell.bookOnly) return [make('p', { className: 'cap', textContent: `${spell.english} · ${levelName(spell.level)} · ${spell.school} · ${spell.classes.join(', ')}` }), TRPG.bookNotes.panel('spell/' + spell.english, spell.name)];
    return [make('p', { className: 'cap', textContent: `${spell.english} · ${levelName(spell.level)} · ${spell.school} · ${spell.classes.join(', ')}` }), ruleText.pairs([['시전 시간', spell.time], ['사거리', spell.range], ['구성요소', spell.components], ['지속', spell.duration]]), ...ruleText.brief(spell.text), spell.upgrade ? ruleText.pairs([['높은 레벨', spell.upgrade]]) : '', view && view.button, view && view.place];
  }
  // 주문 피해 주사위를 구한다. 소마법은 캐릭터 레벨 5, 11, 17에 늘어난다
  function damageOf(spell, level) { const dice = TRPG.diceTray.find(spell.text); if (!dice) return null; const more = !spell.level && /5, 11, 17레벨/.test(spell.upgrade) ? TRPG.diceTray.find(spell.upgrade) : null; return more ? { ...dice, count: dice.count + more.count * [5, 11, 17].filter(from => level >= from).length } : dice; }
  // 시트에서 누른 주문의 설명을 작은 창으로 연다
  function peek(spell) {
    if (!spell) return; const id = store.state.characterId, damage = damageOf(spell, logic.levelOf(TRPG.sheet.valuesOf(id)) ?? 1), close = () => byId('dialog').close();
    TRPG.dialogs.open(make('div', { className: 'spellInfo' }, make('h2', { textContent: spell.name }), ...describe(spell), make('div', { className: 'actions' }, damage && store.canEdit(id) && button(`${damage.count}d${damage.sides} 굴리기`, () => { close(); TRPG.diceTray.roll({ ...damage, label: spell.name, characterId: id }); }, 'gold'), button('룰에서 보기', () => { close(); TRPG.app.openRule('spell', spell.name); }), !spell.bookOnly && button('채팅에 올리기', () => { close(); TRPG.chat.share(`[주문] ${spell.name}\n${spell.time} · ${spell.range} · ${spell.duration}\n${spell.text}${spell.upgrade ? `\n높은 레벨: ${spell.upgrade}` : ''}`); }), button('닫기', close, ''))));
  }

  // 주문 고르기 창을 연다. 처음에는 내 클래스와 쓸 수 있는 레벨만 보여 준다
  async function open(startLevel = null) {
    const id = store.state.characterId; if (!store.canEdit(id)) return; try { await logic.load(); } catch (error) { report('SpellPicker', error); return; }
    const values = () => TRPG.sheet.valuesOf(id), info = logic.classOf(values()), level = logic.levelOf(values()) ?? 1, classes = [...new Set(TRPG.spells.flatMap(spell => spell.classes))], own = info && classes.includes(info.name) ? info.name : '', top = own ? logic.topSpellLevel(info, level) : 9;
    const granted = new Set(info ? logic.grantedSpells(info, level, logic.hasSubclass(values(), info)).map(([name]) => name) : []), openInfo = new Set();
    const search = make('input', { type: 'search', placeholder: '이름으로 찾기 (예: 상처 치료, bless)', ariaLabel: '주문 찾기', oninput: paint }), pickClass = make('select', { ariaLabel: '클래스 고르기', onchange: () => { levels = levelsNow(); paintLevels(); paint(); } }), tabs = make('div', { className: 'segments', role: 'group', ariaLabel: '주문 레벨' }), count = make('p', { className: 'cap', role: 'status' }), list = make('div', { className: 'spellList' });
    fillSelect(pickClass, [['', '모든 클래스'], ...classes.map(name => [name, name])], own); const levelsNow = () => Array.from({ length: (pickClass.value && pickClass.value === own ? top : 9) + 1 }, (_, index) => index); let levels = levelsNow();
    const paintLevels = () => segments(tabs, levels.map(value => [String(value), levelName(value)]), String(startLevel ?? tabs.dataset.value ?? Math.min(1, levels.length - 1)), () => { search.value = ''; paint(); });

    // 시트에 적힌 주문 수를 세고 목록을 그린다
    function paint() {
      const data = values(), written = rowsOf(data).map(([row, name]) => [row, find(name)]).filter(([, spell]) => spell), rowOf = new Map(written.map(([row, spell]) => [spell, row])), counted = written.filter(([, spell]) => !granted.has(spell.name)), words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean), at = Number(tabs.dataset.value);
      count.textContent = own ? `소마법 ${counted.filter(([, spell]) => !spell.level).length} / ${logic.growthOf(info, '소마법', level) || '-'} · 준비 주문 ${counted.filter(([, spell]) => spell.level).length} / ${logic.growthOf(info, '준비 주문', level)}${granted.size ? ' (항상 준비되는 주문은 세지 않음)' : ''}` : '클래스를 골라 좁혀 볼 수 있습니다.';
      const found = TRPG.spells.filter(spell => (!pickClass.value || spell.classes.includes(pickClass.value) || granted.has(spell.name)) && (words.length ? words.every(word => `${spell.name} ${spell.name.replace(/\s/g, '')} ${spell.english}`.toLowerCase().includes(word)) && spell.level <= levels.at(-1) : spell.level === at)).sort((a, b) => rowOf.has(b) - rowOf.has(a) || a.level - b.level || a.name.localeCompare(b.name, 'ko'));
      list.replaceChildren(...(found.length ? found.map(spell => {
        const place = make('div', { className: 'spellOpen', hidden: !openInfo.has(spell) }, ...(openInfo.has(spell) ? describe(spell) : [])), has = rowOf.has(spell), toggle = button(openInfo.has(spell) ? '접기' : '설명', () => { if (!openInfo.delete(spell)) openInfo.add(spell); paint(); });
        return make('article', { className: 'spellRow' }, make('div', {}, make('b', { textContent: spell.name }), make('small', { textContent: [spell.english, words.length && levelName(spell.level), spell.bookOnly && '책에만 있음', spell.time.split(':')[0], spell.range, /^집중/.test(spell.duration) && '집중'].filter(Boolean).join(' · ') })), has && make('span', { className: 'spellMine', textContent: granted.has(spell.name) ? '항상 준비' : '시트에 있음' }), toggle,
          has ? button('빼기', () => remove(rowOf.get(spell), spell)) : button('추가', () => add(spell), ''), place);
      }) : [make('p', { textContent: '찾는 주문이 없습니다.' })]));
    }
    // 첫 빈 칸에 주문을 적는다
    function add(spell) { const row = freeRow(values()); if (row === undefined) { toast('시트의 주문 칸이 가득 찼습니다'); return; } TRPG.sheet.apply(id, rowPatch(row, spell)); toast(`${spell.name}을(를) 시트에 넣었습니다`); paint(); }
    // 시트에서 주문 한 줄을 지운다
    async function remove(row, spell) { TRPG.sheet.apply(id, clearPatch(row)); toast(`${spell.name}을(를) 시트에서 뺐습니다`); paint(); }

    TRPG.dialogs.open(make('div', { className: 'spellPicker' }, make('h2', { textContent: '주문 추가' }), count, make('div', { className: 'spellFind' }, search, pickClass), tabs, list, make('div', { className: 'actions' }, button('닫기', () => byId('dialog').close(), '')))); byId('dialog').classList.add('wide'); paintLevels(); startLevel = null; paint();
  }

  return { open, find, peek, patchFor, clearPatch, rowsOf };
})();
