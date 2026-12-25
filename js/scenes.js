'use strict';
// 개인·단체 장면: 키퍼가 참가자를 골라 이야기를 나누고, 공개 범위를 정한다
TRPG.scenes = (() => {
  const { byId, make, report, toast } = TRPG.util;
  const { store, api } = TRPG;
  const NAME_LIMIT = 60;
  let editingId = null, parentId = null;

  // 참가자가 한 명인 장면은 개인 진행으로 본다
  const isSolo = scene => scene.members.length === 1 && !scene.parent_id;
  const childrenOf = id => [...store.state.scenes.values()].filter(scene => scene.parent_id === id);
  // 상위 장이 보이지 않으면(공개된 소장) 목록에서 따로 보여 준다
  const isNested = scene => !!scene.parent_id && store.state.scenes.has(scene.parent_id);
  const memberText = scene => (scene.members.map(store.memberName).join(', ') || '참가자 없음') + (scene.is_open ? ' · 공개' : ' · 비공개');
  // 채널 제목 옆에 누가 볼 수 있는지 적는다
  function describe(channelId) {
    const scene = store.state.scenes.get(channelId);
    if (scene) return `${isNested(scene) ? store.state.scenes.get(scene.parent_id).name + '의 소장' : isSolo(scene) ? '개인 장면' : '단체 장면'} · ${memberText(scene)}${store.isSceneClosed(scene) ? ' · 끝남' : ''}`;
    if (!channelId) return '파티 전체가 함께 진행하는 이야기';
    return store.state.characters.get(channelId)?.story_open ? '모두가 읽을 수 있음' : '담당 플레이어와 키퍼만 볼 수 있음';
  }

  // 장면 관리 화면의 틀을 만든다
  function build() {
    const form = make('form', { id: 'sceneEditor', onsubmit: save }, make('h3', { id: 'sceneEditorTitle' }), make('label', {}, make('span', { textContent: '장면 이름' }), make('input', { id: 'sceneName', maxLength: NAME_LIMIT, required: true, autocomplete: 'off', placeholder: '예: 뒷골목 추격, 민수의 꿈' })),
      make('fieldset', {}, make('legend', { id: 'sceneMemberHelp' }), make('div', { id: 'sceneMembers' })),
      make('label', { id: 'sceneFirstRow' }, make('span', { textContent: '첫 지문 (선택). 장면을 만들면 바로 올라갑니다' }), make('textarea', { id: 'sceneFirst', maxLength: 2000, rows: 2, placeholder: '예: 골목 끝에서 발소리가 멈춘다.' })),
      make('label', { className: 'tick' }, make('input', { type: 'checkbox', id: 'sceneOpen' }), make('span', { textContent: '참가하지 않은 사람도 읽을 수 있게 공개' })),
      make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', id: 'sceneCancel', textContent: '취소', onclick: () => edit(null) }), make('button', { id: 'sceneSave' })));
    byId('sceneBoard').append(make('h2', { textContent: '개인·단체 진행' }), make('p', { className: 'cap', textContent: '파티가 갈라지거나 한 사람과 따로 진행할 때 장면을 나눕니다. 글과 주사위 결과는 고른 장면에만 남습니다.' }), form, make('div', { id: 'sceneList' }));
    byId('channelSetting').onclick = () => { const { channelId } = store.state; if (store.state.scenes.has(channelId)) openEditor(channelId); else toggleStory(channelId); };
    edit(null);
  }
  // 만들기와 고치기에 함께 쓰는 입력칸을 채운다
  function edit(scene, parent = store.state.scenes.get(scene?.parent_id)) {
    editingId = scene?.id ?? null; parentId = parent?.id ?? null; byId('sceneName').value = scene?.name ?? ''; byId('sceneOpen').checked = scene?.is_open ?? false;
    byId('sceneEditorTitle').textContent = scene ? `"${scene.name}" 고치기` : parent ? `${parent.name}의 새 소장` : '새 장면'; byId('sceneSave').textContent = scene ? '저장' : '만들고 들어가기'; byId('sceneCancel').hidden = !scene && !parent; byId('sceneMemberHelp').textContent = parent ? `참가자 (${parent.name}의 참가자 중에서 고름)` : '참가자 (한 명이면 개인 진행, 여럿이면 단체 진행)'; byId('sceneFirstRow').hidden = !!scene; byId('sceneFirst').value = '';
    paintMembers(scene?.members ?? []);
  }
  // 플레이어를 고르는 칸을 그린다. 캐릭터 이름도 함께 보여 준다
  function paintMembers(selected) {
    const players = [...store.state.profiles.values()].filter(profile => profile.role === 'player' && (!parentId || store.state.scenes.get(parentId)?.members.includes(profile.id)));
    byId('sceneMembers').dataset.players = players.map(({ id, display_name: name }) => id + name).join();
    byId('sceneMembers').replaceChildren(...(players.length ? players.map(player => { const heroes = store.heroes().filter(({ owner_id: owner }) => owner === player.id).map(({ id }) => store.characterName(id)).join(', ');
      return make('label', { className: 'tick' }, make('input', { type: 'checkbox', value: player.id, checked: selected.includes(player.id) }), make('span', { textContent: player.display_name + (heroes ? ` (${heroes})` : '') })); }) : [make('p', { textContent: '아직 가입한 플레이어가 없습니다.' })]));
  }
  // 장 아래에 나누어 진행할 소장을 만든다
  function openChild(id) { TRPG.keeper.openSection('scenes'); edit(null, store.state.scenes.get(id)); byId('sceneName').focus(); }
  const pickedMembers = () => [...byId('sceneMembers').querySelectorAll('input:checked')].map(input => input.value);
  function openEditor(id) { TRPG.keeper.openSection('scenes'); edit(store.state.scenes.get(id)); byId('sceneName').focus(); }
  // 장면을 저장하고, 새 장면이면 바로 들어간다
  async function save(event) {
    event.preventDefault(); const members = pickedMembers(), name = byId('sceneName').value.trim(), button = byId('sceneSave'); if (!name) return;
    if (!members.length) { toast('참가자를 한 명 이상 골라 주세요'); return; }
    button.disabled = true;
    try {
      const isNew = !editingId, first = byId('sceneFirst').value.trim(), scene = await api.saveScene(editingId, { name, members, is_open: byId('sceneOpen').checked, ...(isNew && parentId && { parent_id: parentId }) }); store.state.scenes.set(scene.id, scene); edit(null);
      if (isNew) { TRPG.app.openChannel(scene.id); if (first) await TRPG.keeper.post(first, scene.id); } else TRPG.app.paint();
      toast(isNew ? '장면을 만들었습니다. 참가자의 목록에 바로 나타납니다' : '저장했습니다');
    } catch (error) { report('Scenes', error); }
    button.disabled = false;
  }
  // 장면의 일부 값만 바꾼다
  async function change(id, values) { try { store.state.scenes.set(id, await api.saveScene(id, values)); TRPG.app.paint(); } catch (error) { report('Scenes', error); } }
  // 확인한 뒤 장면과 그 안의 글을 모두 지운다
  async function remove(scene) {
    if (!await TRPG.dialogs.confirm(`"${scene.name}" 장면과 그 안의 글, 주사위 결과${childrenOf(scene.id).length ? `, 소장 ${childrenOf(scene.id).length}개` : ''}를 모두 삭제할까요? 되돌릴 수 없습니다. 내용을 남기려면 "끝내기"를 써 주세요.`, '장면 삭제')) return;
    try { await api.deleteScene(scene.id); store.state.scenes.delete(scene.id); childrenOf(scene.id).forEach(child => store.state.scenes.delete(child.id)); if (editingId === scene.id) edit(null); TRPG.app.paint(); } catch (error) { report('Scenes', error); }
  }
  // 캐릭터의 개인 이야기를 공개하거나 비공개로 바꾼다
  async function toggleStory(id) {
    const character = store.state.characters.get(id), open = !character.story_open;
    if (open && !await TRPG.dialogs.confirm(`${store.characterName(id)}의 개인 이야기를 모두가 읽을 수 있게 할까요? 지금까지 쓴 글도 함께 보입니다.`, '모두에게 공개', false)) return;
    try { await api.setStoryOpen(id, open); character.story_open = open; TRPG.app.paint(); toast(open ? '모두에게 공개했습니다' : '비공개로 바꿨습니다'); } catch (error) { report('Scenes', error); }
  }
  // 채널 제목 옆의 키퍼용 설정 버튼을 갱신한다
  function paintSetting() {
    const { channelId } = store.state, button = byId('channelSetting'); button.hidden = !store.isAdmin() || !channelId; if (button.hidden) return;
    button.textContent = store.state.scenes.has(channelId) ? '장면 설정' : store.state.characters.get(channelId)?.story_open ? '비공개로' : '모두에게 공개';
  }
  // 장면 목록과 개인 이야기 목록을 그린다
  function paint() {
    if (!store.isAdmin()) return;
    const players = [...store.state.profiles.values()].filter(profile => profile.role === 'player').filter(({ id }) => !parentId || store.state.scenes.get(parentId)?.members.includes(id)).map(({ id, display_name: name }) => id + name).join();
    if (byId('sceneMembers').dataset.players !== players) paintMembers(pickedMembers());
    const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className });
    const row = (title, note, ...buttons) => make('article', { className: 'sceneRow' }, make('div', {}, make('b', { textContent: title }), make('small', { textContent: note })), make('div', { className: 'actions' }, ...buttons));
    const sceneRow = scene => [singleRow(scene), ...childrenOf(scene.id).map(child => { const node = singleRow(child); node.classList.add('childScene'); return node; })];
    const singleRow = scene => row(scene.name + (scene.parent_id && scene.is_closed ? ' (끝남)' : ''), memberText(scene), button('들어가기', () => TRPG.app.openChannel(scene.id), ''), ...(scene.parent_id || scene.is_closed ? [] : [button('소장 만들기', () => openChild(scene.id))]), button('고치기', () => openEditor(scene.id)), button(scene.is_closed ? '다시 열기' : '끝내기', () => change(scene.id, { is_closed: !scene.is_closed })), button('삭제', () => remove(scene), 'plain danger'));
    const all = [...store.state.scenes.values()].filter(scene => !isNested(scene)), live = all.filter(scene => !scene.is_closed), group = (title, rows) => rows.length ? [make('h3', { textContent: title }), ...rows] : [];
    byId('sceneList').replaceChildren(...group('단체 진행', live.filter(scene => !isSolo(scene)).flatMap(sceneRow)),
      ...group('개인 진행', [...live.filter(isSolo).flatMap(sceneRow), ...store.heroes().map(({ id, story_open: open, owner_id: owner }) => row(store.channelName(id), `${owner ? store.memberName(owner) : '담당 없음'} · ${open ? '공개' : '비공개'}`, button('들어가기', () => TRPG.app.openChannel(id), ''), button(open ? '비공개로' : '공개하기', () => toggleStory(id))))]),
      ...group('끝난 장면 (플레이어는 읽기만 가능)', all.filter(scene => scene.is_closed).flatMap(sceneRow)));
  }

  return { build, paint, paintSetting, describe, memberText, isSolo, isNested, childrenOf, openChild };
})();
