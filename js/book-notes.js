'use strict';
// 파티 설명: 무료 룰에 설명이 없는 서브클래스, 주문, 재주, 배경, 종족의 효과를 한 사람이 적으면 로그인한 파티 모두가 룰과 시트에서 본다
TRPG.bookNotes = (() => {
  const { byId, make, report, toast } = TRPG.util, { store, api } = TRPG, TEXT_LIMIT = 8000, SHEET_AREAS = ['features', 'features2'];
  const noteOf = key => store.state.notes.get(key) ?? null, textOf = key => noteOf(key)?.body ?? '';
  // 버튼 표시용 판단이며 실제 차단은 서버가 한다
  const canWrite = () => store.isAdmin() || store.role() === 'player';
  const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className });

  // 서버에서 읽은 설명을 모두 바꾼다
  function apply(rows) { store.state.notes = new Map(rows.map(row => [row.key, row])); }
  // 설명 하나가 바뀌면 화면에 나와 있는 같은 칸을 모두 새로 그린다
  function receive({ eventType, new: row, old }) { if (eventType === 'DELETE') change(old.key, null); else change(row.key, row); }
  function change(key, row) { if (row) store.state.notes.set(key, row); else store.state.notes.delete(key); for (const node of document.querySelectorAll('[data-note]')) if (node.dataset.note === key) fill(node, key, node.dataset.title); }

  // 적힌 설명과 고치기 버튼을 그린다. 아직 없으면 안내를 보여 준다
  function fill(node, key, title) {
    const written = textOf(key), author = noteOf(key)?.updated_by;
    node.replaceChildren(...(written ? [make('p', { className: 'memoText', textContent: written })] : [make('p', { className: 'cap', textContent: '아직 설명이 없습니다. 유료 책에만 있는 내용이라, 한 사람이 책을 보고 적으면 파티 모두에게 보입니다.' })]), written && author ? make('p', { className: 'cap', textContent: `${store.memberName(author)}이(가) 적음` }) : '', canWrite() ? make('div', { className: 'ruleTools' }, button(written ? '설명 고치기' : '설명 적기', () => edit(key, title))) : '');
  }
  function panel(key, title) { const node = make('div', { className: 'partyNote', dataset: { note: key, title } }); fill(node, key, title); return node; }

  // 내 시트의 특성 칸에 적어 둔 글을 모은다
  function sheetText() { const id = store.state.characterId, data = id && TRPG.sheet.valuesOf(id); return data ? SHEET_AREAS.map(area => String(data[area] ?? '').trim()).filter(Boolean).join('\n\n') : ''; }
  // 설명을 적는 창을 연다. 비워서 저장하면 지운다
  function edit(key, title) {
    const seen = noteOf(key)?.updated_at ?? null, text = make('textarea', { value: textOf(key), maxLength: TEXT_LIMIT, rows: 12, placeholder: '효과, 조건, 횟수 등', ariaLabel: '설명' }), close = () => byId('dialog').close(), copied = key.startsWith('subclass/') && sheetText(), submit = make('button', { textContent: '저장' });
    TRPG.dialogs.open(make('form', { onsubmit: async event => {
      event.preventDefault(); submit.disabled = true;
      try { const row = await api.saveNote(key, title, text.value.trim(), seen); change(key, row?.key ? row : null); close(); toast('설명을 저장했습니다'); } catch (error) { report('BookNotes', error); submit.disabled = false; }
    } }, make('h2', { textContent: title }), make('p', { className: 'cap', textContent: '로그인한 파티 모두가 룰과 시트에서 봅니다. 비워서 저장하면 지워집니다.' }), make('label', {}, make('span', { textContent: '설명' }), text),
      copied && button(`${store.characterName(store.state.characterId)}의 시트에 적은 글 가져오기`, () => { text.value = [text.value.trim(), copied].filter(Boolean).join('\n\n').slice(0, TEXT_LIMIT); text.focus(); }), make('div', { className: 'actions' }, button('취소', close), submit)));
    byId('dialog').classList.add('wide'); text.focus();
  }
  return { apply, receive, panel, textOf };
})();
