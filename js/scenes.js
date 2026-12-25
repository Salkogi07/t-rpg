'use strict';
// 개인·단체 장면: 키퍼가 참가자를 골라 이야기를 나누고, 공개 범위를 정한다
TRPG.scenes = (() => {
  const { byId, make, remember, report, toast } = TRPG.util;
  const { store, api } = TRPG;
  const NAME_LIMIT = 60, RECENT_LIMIT = 5, NAMED_MEMBERS = 2, SEARCH_FROM = 6;
  const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className });

  // 참가자가 한 명인 장면은 개인 진행으로 본다
  const isSolo = scene => scene.members.length === 1 && !scene.parent_id;
  const childrenOf = id => [...store.state.scenes.values()].filter(scene => scene.parent_id === id);
  // 상위 장이 보이지 않으면(공개된 소장) 목록에서 따로 보여 준다
  const isNested = scene => !!scene.parent_id && store.state.scenes.has(scene.parent_id);
  // 참가자가 많으면 이름 대신 수로 줄여 적는다
  const memberText = scene => (scene.members.length > NAMED_MEMBERS ? `${scene.members.length}명` : scene.members.map(store.memberName).join(', ') || '참가자 없음') + (scene.is_open ? ' · 공개' : ' · 비공개');
  // 채널 제목 옆에 누가 볼 수 있는지 적는다
  function describe(channelId) {
    const scene = store.state.scenes.get(channelId);
    if (scene) return `${isNested(scene) ? store.state.scenes.get(scene.parent_id).name + '의 소장' : isSolo(scene) ? '개인 장면' : '단체 장면'} · ${memberText(scene)}${store.isSceneClosed(scene) ? ' · 끝남' : ''}`;
    if (!channelId) return '파티 전체가 함께 진행하는 이야기';
    return store.state.characters.get(channelId)?.story_open ? '모두가 읽을 수 있음' : '담당 플레이어와 키퍼만 볼 수 있음';
  }

  // 장면 관리 화면의 틀을 만든다. 찾기 칸은 목록을 다시 그려도 그대로 남는다
  function build() {
    byId('sceneBoard').append(make('div', { className: 'boardHead' }, make('h2', { textContent: '개인·단체 진행' }), button('장 만들기', () => openForm(), 'gold')), make('p', { className: 'cap', textContent: '파티가 갈라지거나 한 사람과 따로 진행할 때 이야기를 나눕니다. 글과 주사위 결과는 고른 곳에만 남습니다.' }),
      make('input', { type: 'search', id: 'sceneSearch', placeholder: '장, 소장, 참가자 이름으로 찾기', ariaLabel: '장 찾기', maxLength: NAME_LIMIT, oninput: paint }), make('div', { id: 'sceneList' }));
    byId('channelSetting').onclick = () => { const { channelId } = store.state; if (store.state.scenes.has(channelId)) openEditor(channelId); else toggleStory(channelId); };
  }

  // ---------- 만들기와 설정 창 ----------
  // "3장"처럼 숫자로 시작하는 장 가운데 가장 큰 수의 다음 이름을 정한다
  const nextName = parent => { const label = parent ? '소장' : '장', pattern = parent ? /^소장\s*(\d+)/ : /^(\d+)\s*장/, numbers = [...store.state.scenes.values()].filter(scene => (scene.parent_id ?? null) === (parent?.id ?? null)).map(scene => Number(pattern.exec(scene.name)?.[1] ?? 0)), next = Math.max(0, ...numbers) + 1; return parent ? `${label} ${next}` : `${next}${label}`; };
  // 이름과 참가자가 미리 채워진 창을 연다. scene이 있으면 고치고, parent가 있으면 그 장의 소장을 만든다
  function openForm({ scene = null, parent = store.state.scenes.get(scene?.parent_id) ?? null } = {}) {
    const players = [...store.state.profiles.values()].filter(profile => profile.role === 'player' && (!parent || parent.members.includes(profile.id))), kind = parent ? '소장' : '장';
    const picked = new Set(scene ? scene.members : parent ? [] : players.map(({ id }) => id)), previous = !scene && !parent ? chapters().filter(item => !item.is_closed)[0] : null;
    const name = make('input', { id: 'sceneName', maxLength: NAME_LIMIT, required: true, autocomplete: 'off', value: scene?.name ?? nextName(parent) }), first = make('textarea', { id: 'sceneFirst', maxLength: 2000, rows: 2, placeholder: '예: 골목 끝에서 발소리가 멈춘다.' });
    const open = make('input', { type: 'checkbox', id: 'sceneOpen', checked: scene?.is_open ?? false }), finish = make('input', { type: 'checkbox', id: 'sceneFinish' }), members = make('div', { id: 'sceneMembers', className: 'chips' }), note = make('small', { className: 'cap' }), submit = make('button', { id: 'sceneSave', textContent: scene ? '저장' : '만들고 들어가기' });
    const field = (label, control) => make('label', {}, make('span', { textContent: label }), control), tick = (control, text) => make('label', { className: 'tick' }, control, make('span', { textContent: text }));
    // 참가자는 눌러서 넣고 뺀다. 캐릭터 이름을 앞에 보여 준다
    function paintMembers() {
      const everyone = players.length > 0 && players.every(({ id }) => picked.has(id)), chip = (text, active, onclick) => { const node = button(text, onclick, 'chipPick'); node.setAttribute('aria-pressed', active); return node; };
      members.replaceChildren(...(players.length > 1 ? [chip('모두', everyone, () => { players.forEach(({ id }) => everyone ? picked.delete(id) : picked.add(id)); paintMembers(); })] : []), ...players.map(({ id, display_name: player }) => { const heroes = store.heroes().filter(({ owner_id: owner }) => owner === id).map(hero => store.characterName(hero.id)).join(', ');
        return chip(heroes ? `${heroes} (${player})` : player, picked.has(id), () => { if (picked.has(id)) picked.delete(id); else picked.add(id); paintMembers(); }); }));
      note.textContent = !players.length ? '아직 가입한 플레이어가 없습니다.' : !picked.size ? '참가자를 한 명 이상 골라 주세요.' : parent ? `${parent.name}의 참가자 가운데 ${picked.size}명` : picked.size === 1 ? '한 명이면 개인 진행으로 나뉩니다.' : `${picked.size}명이 함께하는 단체 진행`; submit.disabled = !picked.size;
    }
    // 저장하고, 새로 만들었으면 바로 들어간다
    async function save(event) {
      event.preventDefault(); const title = name.value.trim(); if (!title || !picked.size) return; submit.disabled = true;
      try {
        const saved = await api.saveScene(scene?.id ?? null, { name: title, members: [...picked], is_open: open.checked, ...(!scene && parent && { parent_id: parent.id }) }); store.state.scenes.set(saved.id, saved); byId('dialog').close();
        if (scene) { TRPG.app.paint(); toast('저장했습니다'); return; }
        if (parent) setFolded(parent.id, false);
        TRPG.app.openChannel(saved.id); TRPG.app.showChat(); toast(`${title}을(를) 만들었습니다. 참가자의 목록에 바로 나타납니다`);
        if (previous && finish.checked) await change(previous.id, { is_closed: true });
        if (first.value.trim()) await TRPG.keeper.post(first.value.trim(), saved.id);
      } catch (error) { submit.disabled = false; report('Scenes', error); }
    }
    paintMembers();
    TRPG.dialogs.open(make('h2', { textContent: scene ? `${kind} 설정` : parent ? `${parent.name}에 소장 만들기` : '새 장 만들기' }), make('form', { id: 'sceneForm', onsubmit: save }, field('이름', name), make('div', {}, make('span', { className: 'cap', textContent: '참가자' }), members, note),
      make('details', { open: !!scene }, make('summary', { textContent: scene ? '공개 범위' : '더 정하기 (첫 지문, 공개 범위)' }), !scene && field('첫 지문. 만들면 바로 올라갑니다', first), tick(open, '참가하지 않은 사람도 읽을 수 있게 공개')), previous && tick(finish, `"${previous.name}" 끝내기 (읽기만 가능해집니다)`),
      make('div', { className: 'actions' }, scene && button('삭제', () => remove(scene), 'plain danger'), scene && button(scene.is_closed ? '다시 열기' : '끝내기', () => { byId('dialog').close(); change(scene.id, { is_closed: !scene.is_closed }); }), button('취소', () => byId('dialog').close()), submit)));
    name.focus(); name.select();
  }
  const openChild = id => openForm({ parent: store.state.scenes.get(id) }), openEditor = id => openForm({ scene: store.state.scenes.get(id) });

  // ---------- 긴 목록 줄이기 ----------
  // 단체 진행의 장을 새로 만든 순서로 준다
  const byNewest = (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at);
  const chapters = () => [...store.state.scenes.values()].filter(scene => !isNested(scene) && !isSolo(scene)).sort(byNewest);
  const soloScenes = () => [...store.state.scenes.values()].filter(isSolo).sort(byNewest);
  // 지금 보는 곳이 이 장이나 그 소장인지 확인한다
  const isHere = scene => [store.state.channelId, store.state.scenes.get(store.state.channelId)?.parent_id].includes(scene.id);
  const hasNews = scene => [scene, ...childrenOf(scene.id)].some(({ id }) => TRPG.chat.isUnread(id));
  // 목록에는 진행 중인 최근 장만 두고, 지금 보는 장과 새 글이 있는 장은 오래되어도 함께 보여 준다
  const shorten = list => { const recent = new Set(list.filter(scene => !scene.is_closed).slice(0, RECENT_LIMIT)); return list.filter(scene => recent.has(scene) || isHere(scene) || hasNews(scene)); };
  // 소장 목록을 접었는지 이 브라우저에 기억한다. 정한 적이 없으면 지금 보는 장만 펼친다
  const isFolded = scene => remember.get('foldedChapters', {})[scene.id] ?? !isHere(scene);
  function setFolded(id, folded) { const kept = Object.fromEntries(Object.entries(remember.get('foldedChapters', {})).filter(([key]) => store.state.scenes.has(key))); remember.set('foldedChapters', { ...kept, [id]: folded }); }
  // 장, 소장, 참가자 이름에 찾는 말이 들어 있는지 확인한다. 소장이 맞으면 그 장도 함께 나온다
  const matches = (scene, words) => [scene, ...childrenOf(scene.id)].some(item => { const text = [item.name, ...item.members.map(store.memberName), ...store.heroes().filter(({ owner_id: owner }) => item.members.includes(owner)).map(({ id }) => store.characterName(id))].join(' ').toLowerCase(); return words.every(word => text.includes(word)); });
  const wordsOf = text => text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // 모든 장을 찾아 들어가는 창을 연다. 끝난 장도 여기서 본다
  function openList() {
    const search = make('input', { type: 'search', placeholder: '장, 소장, 참가자 이름으로 찾기', ariaLabel: '장 찾기', maxLength: NAME_LIMIT }), list = make('div', { className: 'sceneFinder' });
    const line = scene => { const node = button('', () => { byId('dialog').close(); TRPG.app.openChannel(scene.id); TRPG.app.showChat(); }, 'finderRow' + (isNested(scene) ? ' childScene' : '')); node.append(make('span', {}, make('b', { textContent: scene.name }), make('small', { textContent: memberText(scene) + (store.isSceneClosed(scene) ? ' · 끝남' : '') })), TRPG.chat.isUnread(scene.id) ? make('i', { className: 'dot', ariaLabel: '새 이야기', role: 'img' }) : ''); if (scene.id === store.state.channelId) node.setAttribute('aria-current', 'true'); return node; };
    search.oninput = () => { const words = wordsOf(search.value), pick = scenes => scenes.filter(scene => matches(scene, words)), group = (title, scenes) => scenes.length ? [make('h3', { textContent: `${title} ${scenes.length}` }), ...scenes.flatMap(scene => [scene, ...childrenOf(scene.id)].map(line))] : [], together = pick(chapters()), solo = pick(soloScenes()), rows = [...group('진행 중인 장', together.filter(scene => !scene.is_closed)), ...group('개인 진행', solo.filter(scene => !scene.is_closed)), ...group('끝난 장', [...together, ...solo].filter(scene => scene.is_closed))]; list.replaceChildren(...(rows.length ? rows : [make('p', { textContent: '찾는 장이 없습니다.' })])); };
    search.oninput(); TRPG.dialogs.open(make('h2', { textContent: '모든 장' }), search, list, make('div', { className: 'actions' }, button('닫기', () => byId('dialog').close()))); search.focus();
  }

  // 장면의 일부 값만 바꾼다
  async function change(id, values) { try { store.state.scenes.set(id, await api.saveScene(id, values)); TRPG.app.paint(); } catch (error) { report('Scenes', error); } }
  // 확인한 뒤 장면과 그 안의 글을 모두 지운다
  async function remove(scene) {
    if (!await TRPG.dialogs.confirm(`"${scene.name}" 장면과 그 안의 글, 주사위 결과${childrenOf(scene.id).length ? `, 소장 ${childrenOf(scene.id).length}개` : ''}를 모두 삭제할까요? 되돌릴 수 없습니다. 내용을 남기려면 "끝내기"를 써 주세요.`, '장면 삭제')) return;
    try { await api.deleteScene(scene.id); store.state.scenes.delete(scene.id); childrenOf(scene.id).forEach(child => store.state.scenes.delete(child.id)); TRPG.app.paint(); } catch (error) { report('Scenes', error); }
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
  // 관리 화면의 목록을 그린다. 소장과 끝난 장은 접어 둔다
  function paint() {
    if (!store.isAdmin()) return;
    const words = wordsOf(byId('sceneSearch').value), row = (title, note, ...buttons) => make('article', { className: 'sceneRow' }, make('div', {}, make('b', { textContent: title }), make('small', { textContent: note })), make('div', { className: 'actions' }, ...buttons));
    const singleRow = scene => row(scene.name + (scene.parent_id && scene.is_closed ? ' (끝남)' : ''), memberText(scene), button('들어가기', () => TRPG.app.openChannel(scene.id), ''), !scene.parent_id && !scene.is_closed && button('소장 만들기', () => openChild(scene.id)), button('설정', () => openEditor(scene.id)));
    const sceneRow = scene => { const children = childrenOf(scene.id); return [singleRow(scene), ...(children.length ? [folder(`소장 ${children.length}개`, scene.id, !words.length && isFolded(scene), children.map(singleRow), 'childScene')] : [])]; };
    const wasOpen = byId('closedChapters')?.open ?? false, all = [...chapters(), ...soloScenes()].filter(scene => matches(scene, words)), live = all.filter(scene => !scene.is_closed), closed = all.filter(scene => scene.is_closed), group = (title, rows) => rows.length ? [make('h3', { textContent: title }), ...rows] : [];
    const stories = store.heroes().filter(({ id }) => words.every(word => store.channelName(id).toLowerCase().includes(word)));
    byId('sceneSearch').hidden = store.state.scenes.size < SEARCH_FROM && !words.length;
    byId('sceneList').replaceChildren(...group('단체 진행', live.filter(scene => !isSolo(scene)).flatMap(sceneRow)),
      ...group('개인 진행', [...live.filter(isSolo).flatMap(sceneRow), ...stories.map(({ id, story_open: open, owner_id: owner }) => row(store.channelName(id), `${owner ? store.memberName(owner) : '담당 없음'} · ${open ? '공개' : '비공개'}`, button('들어가기', () => TRPG.app.openChannel(id), ''), button(open ? '비공개로' : '공개하기', () => toggleStory(id))))]),
      closed.length ? make('details', { id: 'closedChapters', open: wasOpen || words.length > 0 }, make('summary', { textContent: `끝난 장 ${closed.length}개 (플레이어는 읽기만 가능)` }), ...closed.flatMap(sceneRow)) : '');
  }
  // 접고 펴는 묶음. 펼친 상태를 기억해 다시 그려도 그대로 둔다
  function folder(title, id, folded, rows, className) { const summary = make('summary', { textContent: title }), node = make('details', { open: !folded, className }, summary, ...rows); summary.onclick = () => setFolded(id, node.open); return node; }

  return { build, paint, paintSetting, describe, memberText, isSolo, isNested, childrenOf, chapters, soloScenes, shorten, isHere, isFolded, setFolded, openForm, openChild, openList };
})();
