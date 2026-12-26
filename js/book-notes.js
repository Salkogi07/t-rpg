'use strict';
// 책 내용 적기: 무료 룰에 설명이 없는 주문과 재주의 효과를 내 시트에만 적어 두고 다시 본다
TRPG.bookNotes = (() => {
  const { byId, make, report } = TRPG.util, { store } = TRPG, TEXT_LIMIT = 2000;
  const notesOf = data => data?.bookNotes && typeof data.bookNotes === 'object' && !Array.isArray(data.bookNotes) ? data.bookNotes : {};
  const read = (data, key) => String(notesOf(data)[key] ?? '');
  // 효과를 적는 창을 연다. 비워서 저장하면 지운다
  function edit(characterId, key, title) {
    const text = make('textarea', { value: read(TRPG.sheet.valuesOf(characterId), key), maxLength: TEXT_LIMIT, rows: 8, placeholder: '시전 시간, 사거리, 효과 등', ariaLabel: '효과' }), close = () => byId('dialog').close();
    TRPG.dialogs.open(make('form', { onsubmit: event => {
      event.preventDefault(); const notes = { ...notesOf(TRPG.sheet.valuesOf(characterId)) }, written = text.value.trim(); if (written) notes[key] = written; else delete notes[key];
      close(); Promise.resolve(TRPG.sheet.apply(characterId, { bookNotes: notes })).catch(error => report('BookNotes', error));
    } }, make('h2', { textContent: title }), make('p', { className: 'cap', textContent: '책을 보고 필요한 내용을 적어 두면 이 캐릭터의 시트에서 다시 볼 수 있습니다.' }), make('label', {}, make('span', { textContent: '내용' }), text), make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', textContent: '취소', onclick: close }), make('button', { textContent: '저장' })))); text.focus();
  }
  // 적어 둔 내용과 적기 버튼을 만든다. 아직 안 적었으면 안내를 보여 준다
  function panel(characterId, key, title) {
    const written = read(TRPG.sheet.valuesOf(characterId), key);
    return [make('p', { className: written ? 'memoText' : 'cap', textContent: written || '플레이어 핸드북에만 있어서 설명이 없습니다. 책을 보고 적어 두면 여기에 나옵니다.' }), store.canEdit(characterId) && make('button', { type: 'button', className: 'plain', textContent: written ? '내용 고치기' : '내용 적기', onclick: () => edit(characterId, key, title) })];
  }
  return { panel, read };
})();
