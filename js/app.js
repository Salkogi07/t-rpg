'use strict';
// 시작점: 로그인 상태, 실시간 연결, 채팅 옆 패널을 관리한다
TRPG.app = (() => {
  const { byId, make, report, remember } = TRPG.util;
  const { store, api } = TRPG, { state } = store;
  const DOCK_NAMES = { dice: '주사위', sheet: '캐릭터 시트', keeper: '키퍼 진행', rules: '룰과 자료', npcs: '등장인물', shop: '아이템 도감', maps: '지도' }, MORE_DOCKS = ['npcs', 'maps', 'rules'], NARROW = matchMedia('(max-width:900px)'), FRESH_ROLL_MS = 20000, RETRY_MS = 5000, REVISION_DELAY_MS = 150;
  const ROLE_VIEWS = { owner: ['관리자 화면', 'keeper'], admin: ['키퍼 화면', 'keeper'], player: ['플레이어 화면', 'sheet'], viewer: ['열람 화면', 'dice'] };
  let rulesView = null, paintedRole, stopLive = null, ready = false, session = 0;

  // 상태 문구를 표시한다. retry가 있으면 다시 시도 버튼을 붙인다
  function showStatus(text, retry) {
    byId('status').replaceChildren(text, ...(retry ? [make('button', { type: 'button', textContent: '다시 시도', onclick: retry })] : []));
    byId('status').classList.toggle('bad', !!retry);
  }
  // 채팅 대신 보여 줄 안내를 표시한다
  function showNotice(title, text, action) { byId('noticeTitle').textContent = title; byId('noticeText').textContent = text; byId('noticeAction').replaceChildren(...(action ? [make('button', { type: 'button', textContent: action[0], onclick: action[1] })] : [])); }

  // 화면 전체를 현재 상태에 맞춘다
  function paint() {
    if (!ready) return;
    const { settings, characters } = state, readable = store.isReader();
    if (!characters.has(state.characterId)) state.characterId = (store.heroes().find(({ id }) => store.canEdit(id)) ?? store.heroes()[0])?.id ?? null;
    if (paintedRole !== store.role()) applyRole();
    if (state.channelId && !state.scenes.has(state.channelId) && !(characters.has(state.channelId) && store.canSeeStory(state.channelId))) { state.channelId = null; TRPG.chat.load(); }
    byId('campaignName').textContent = settings?.campaign_name || '파티 캐릭터 시트'; document.title = byId('campaignName').textContent;
    byId('openAdmin').hidden = !store.isAdmin(); byId('openAccount').textContent = state.userId ? store.memberName(state.userId) : '로그인';
    byId('chatView').hidden = !readable || !!state.storeId; byId('storeView').hidden = !readable || !state.storeId; document.body.classList.toggle('inStore', readable && !!state.storeId); byId('notice').hidden = readable; byId('sidebar').hidden = !readable;
    if (!readable) showNotice('승인된 사람만 볼 수 있습니다', state.userId ? '키퍼가 역할을 정해 주면 내용이 보입니다.' : '이 모험은 참가자만 볼 수 있습니다. 로그인해 주세요.', !state.userId && ['로그인', TRPG.dialogs.login]);
    if (state.dock === 'keeper' && !store.isAdmin()) state.dock = null;
    paintDock(readable); paintSidebar(); TRPG.diceTray.paint(); TRPG.keeper.paintBanner(); TRPG.chat.paint(); TRPG.storefront.paint();
  }

  // 역할이 정해지면 그 역할에 맞는 화면으로 바꾼다. 마지막에 열어 둔 도구는 역할별로 기억한다
  function applyRole() {
    paintedRole = store.role(); const [badge, dock] = ROLE_VIEWS[paintedRole] || ['', 'dice'], saved = remember.get('dock-' + (paintedRole || 'guest'), dock);
    document.body.dataset.role = paintedRole || 'guest'; byId('roleBadge').textContent = badge; byId('roleBadge').hidden = !badge;
    state.dock = NARROW.matches || !DOCK_NAMES[saved] || (saved === 'sheet' && store.isAdmin()) ? null : saved;
    rulesView.show(store.isAdmin() ? 'keeper' : 'player'); if (state.dock === 'keeper') TRPG.keeper.load();
  }
  // 플레이어의 "내 시트"가 가리키는 캐릭터를 돌려준다
  const myHeroId = () => store.role() === 'player' ? store.heroes().find(({ id }) => store.canEdit(id))?.id ?? null : null;
  // 시트 화면에서 다른 캐릭터의 시트로 바꾸는 목록을 채운다. 남의 시트는 읽기만 된다
  function paintSheetPick() {
    const list = store.heroes(), now = state.characters.get(state.characterId); if (now && !list.includes(now)) list.push(now);
    TRPG.util.fillSelect(byId('sheetPick'), list.map(({ id, owner_id: owner }) => [id, store.characterName(id) + (owner && owner === state.userId ? ' (내 시트)' : owner ? ` (${store.memberName(owner)})` : '')]), state.characterId);
  }
  // 도구 버튼을 누르면 열고, 다시 누르면 닫는다. 남의 시트를 보던 중이면 내 시트로 바꾼다
  function toggleDock(name) {
    const mine = myHeroId();
    if (name === 'sheet' && mine && state.characterId !== mine) { openSheet(mine); return; }
    openDock(state.dock === name ? null : name);
  }

  // 받침에 맞춰 "로"나 "으로"를 붙인다. 받침이 없거나 ㄹ이면 "로"다
  const withTo = word => { const last = (word.charCodeAt(word.length - 1) - 0xac00) % 28; return word + (last === 0 || last === 8 ? '로' : '으로'); };
  // 도감과 룰은 다른 화면에서 찾아보러 오는 곳이라, 오기 전에 보던 화면으로 돌아가는 버튼을 보여 준다
  const LOOKUP_DOCKS = ['shop', 'rules'], scrollByDock = {}; let returnDock = null;
  function paintReturn(dock) {
    const toParty = dock === 'sheet' && store.isAdmin(), target = LOOKUP_DOCKS.includes(dock) ? returnDock : null, button = byId('dockBack'); button.hidden = !toParty && !target; document.body.classList.toggle('canReturn', !!target);
    if (toParty) button.textContent = '파티로 돌아가기'; else if (target) button.textContent = `${withTo(target === 'sheet' ? '시트' : DOCK_NAMES[target])} 돌아가기`;
  }
  // 전에 보던 화면을 열고, 보던 높이로 옮긴다
  function goBack() { if (state.dock === 'sheet') { TRPG.keeper.openSection('party'); return; } const target = returnDock; returnDock = null; openDock(target); byId('dock').scrollTop = scrollByDock[target] ?? 0; }
  // 채팅 옆 패널과 여는 버튼을 갱신한다
  function paintDock(readable = true) {
    const dock = readable ? state.dock : null, hasSheet = state.characters.has(state.characterId);
    document.body.dataset.dock = dock || ''; byId('dock').hidden = !dock; byId('dockTitle').textContent = dock === 'sheet' && hasSheet ? store.characterName(state.characterId) + '의 시트' : DOCK_NAMES[dock] || ''; byId('mainTabs').hidden = !readable; paintReturn(dock);
    byId('tray').hidden = dock !== 'dice'; byId('keeperView').hidden = dock !== 'keeper'; byId('rulesView').hidden = dock !== 'rules'; byId('npcView').hidden = dock !== 'npcs'; byId('shopView').hidden = dock !== 'shop'; byId('mapView').hidden = dock !== 'maps'; byId('sheetView').hidden = dock !== 'sheet' || !hasSheet;
    byId('bottomNav').hidden = !readable; byId('dockWide').textContent = document.body.classList.contains('dockWide') ? '채팅과 함께 보기' : '크게 보기';
    if (dock === 'sheet') { if (hasSheet) { paintSheetPick(); TRPG.sheet.paint(); } else byId('dockTitle').textContent = '아직 캐릭터가 없습니다'; }
    if (dock === 'keeper') { TRPG.keeper.paint(); TRPG.scenes.paint(); }
    if (dock === 'npcs') TRPG.npcs.paint();
    if (dock === 'shop') TRPG.shop.paint();
    if (dock === 'maps') TRPG.maps.paint();
    if (dock === 'rules') rulesView.open();
    byId('openMore').setAttribute('aria-pressed', MORE_DOCKS.includes(dock)); byId('openMore').textContent = MORE_DOCKS.includes(dock) ? DOCK_NAMES[dock] : '더보기';
    document.querySelectorAll('[data-dock-toggle]').forEach(button => button.setAttribute('aria-pressed', button.dataset.dockToggle === dock));
    document.querySelectorAll('[data-go]').forEach(button => button.setAttribute('aria-pressed', button.dataset.go === (dock || (state.storeId ? null : ''))));
    // 키퍼는 자기 시트가 없으므로 시트 버튼 대신 진행 버튼을 쓴다
    for (const button of document.querySelectorAll('[data-dock-toggle=sheet],[data-go=sheet]')) { button.hidden = store.isAdmin(); button.textContent = myHeroId() ? '내 시트' : '시트'; }
    for (const button of document.querySelectorAll('[data-dock-toggle=keeper],[data-go=keeper]')) button.hidden = !store.isAdmin();
  }
  // 채팅 자리에 상점을 열고 옆에 도감을 띄운다. 좁은 화면에서는 상점만 보여 준다
  let dockBeforeStore = null;
  function enterStore(id) {
    if (!state.storeId) dockBeforeStore = state.dock; if (state.dock === 'sheet') TRPG.sheet.saveAll();
    state.storeId = id; state.dock = NARROW.matches ? null : 'shop'; byId('dock').scrollTop = byId('storeScroll').scrollTop = 0; paint();
  }
  // 상점에서 나와 채팅과 전에 열어 둔 도구로 돌아간다
  function leaveStore() {
    if (!state.storeId) return; state.storeId = null; if (state.dock === 'shop' || NARROW.matches) state.dock = NARROW.matches ? null : dockBeforeStore; paint();
    byId('timeline').scrollTop = byId('timeline').scrollHeight; if (chatVisible()) TRPG.chat.markRead(state.channelId);
  }
  // 채팅 옆에 주사위, 시트, 진행 중 하나를 연다. 빈 값이면 닫는다
  function openDock(name) {
    if (state.dock === 'sheet') TRPG.sheet.saveAll();
    // 찾아보러 갈 때 보던 화면과 높이를 기억한다
    if (state.dock !== name) { if (state.dock) scrollByDock[state.dock] = byId('dock').scrollTop; returnDock = LOOKUP_DOCKS.includes(name) && state.dock && !state.storeId ? LOOKUP_DOCKS.includes(state.dock) && returnDock ? returnDock : state.dock : null; byId('dock').scrollTop = 0; }
    state.dock = name || null; if (!NARROW.matches) remember.set('dock-' + (store.role() || 'guest'), state.dock || ''); paint();
    if (state.dock === 'keeper') TRPG.keeper.load();
    if (!state.dock && !state.storeId) TRPG.chat.markRead(state.channelId);
  }
  // 아래 막대의 버튼. 채팅은 상점에서도 나오고, 상점은 들어가 있던 상점이나 도감을 연다
  function goTo(name) { if (!name) { leaveStore(); openDock(null); } else if (name === 'sheet' && myHeroId()) openSheet(myHeroId()); else openDock(name === 'shop' && state.storeId && state.dock ? null : name); }
  // 좁은 화면에서 아래 막대에 없는 도구를 고르는 창을 연다
  function openMore() { TRPG.dialogs.open(make('h2', { textContent: '더보기' }), make('div', { className: 'moreList' }, ...MORE_DOCKS.map(name => make('button', { type: 'button', className: 'plain', textContent: DOCK_NAMES[name], onclick: () => { byId('dialog').close(); openDock(name); } }))), make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', textContent: '닫기', onclick: () => byId('dialog').close() }))); }
  // 캐릭터의 시트를 채팅 옆에 연다
  function openSheet(id) { state.characterId = id; openDock('sheet'); }
  // 시트에서 룰북의 특성이나 주문으로 바로 간다. 위쪽의 "시트로 돌아가기"로 돌아온다
  function openRule(kind, title) { openDock('rules'); rulesView.openEntry(kind, title); }
  // 룰북이 내 시트를 읽고 바꿀 때 쓰는 연결. 내 캐릭터가 없으면 버튼이 나오지 않는다
  const linkedHero = () => myHeroId() ?? (store.isAdmin() && returnDock === 'sheet' ? state.characterId : null), heroData = () => linkedHero() && TRPG.sheet.valuesOf(linkedHero());
  const sheetLink = {
    level: english => { const data = heroData(); return data && TRPG.classFeatures.classOf(data)?.english === english ? TRPG.classFeatures.levelOf(data) : null; },
    hasFeature: key => { const data = heroData(); return !!data && TRPG.classFeatures.listFor(data).some(feature => feature.key === key); },
    openFeature: key => { openSheet(linkedHero()); TRPG.features.show(key); },
    canAddSpell: () => !!linkedHero(), hasSpell: name => TRPG.spellPicker.rowsOf(heroData()).some(([, written]) => TRPG.spellPicker.find(written)?.name === name),
    addSpell: name => { const { patch, rows } = TRPG.spellPicker.patchFor(heroData(), [name]); if (!rows.length) { TRPG.util.toast('시트의 주문 칸이 가득 찼습니다'); return; } TRPG.sheet.apply(linkedHero(), patch); TRPG.util.toast(`${name}을(를) 시트에 넣었습니다`); },
  };
  // 패널이 채팅을 가리고 있으면 채팅이 보이게 한다
  function showChat() { leaveStore(); if (byId('chatView').offsetParent !== null) return; if (!NARROW.matches && document.body.classList.contains('dockWide')) { document.body.classList.remove('dockWide'); remember.set('dockWide', false); paintDock(); } if (byId('chatView').offsetParent === null) openDock(null); }
  // 채팅이 화면에 보이는지 확인한다 (읽음 표시용)
  const chatVisible = () => !document.hidden && byId('chatView').offsetParent !== null;

  // 왼쪽 목록을 단체 진행, 개인 진행, 다른 캐릭터로 나누어 그린다. 오래된 장과 끝난 장은 "모든 장 보기"에서 연다
  function paintSidebar() {
    const sign = text => make('span', { className: 'avatar', textContent: text });
    const channel = (id, title, note, icon, extra, { sheet = false, open = () => openChannel(id) } = {}) => {
      const button = make('button', { type: 'button', onclick: open }, icon, make('span', {}, make('b', { textContent: title }), make('small', { textContent: note }), extra), TRPG.chat.isUnread(id) && make('i', { className: 'dot', ariaLabel: '새 이야기', role: 'img' }));
      if (id === state.channelId) button.setAttribute('aria-current', 'true');
      return make('div', { className: 'channel' }, button, sheet && make('button', { type: 'button', className: 'openSheet', textContent: '시트', title: title + ' 시트 열기', onclick: () => openSheet(id) }));
    };
    // 캐릭터 한 줄. 개인 이야기를 볼 수 없으면 눌렀을 때 시트가 열린다
    const heroRow = ({ id, data, owner_id: owner }) => {
      const most = TRPG.rules.toNumber(data.hpMax);
      const ill = [...(Array.isArray(data.conditions) ? data.conditions : []), TRPG.rules.toNumber(data.exhaustion) > 0 && `소진 ${data.exhaustion}`].filter(Boolean).join(', '), visible = store.canSeeStory(id);
      const who = owner ? store.memberName(owner) + (owner === state.userId ? ' (나)' : '') : '담당 없음';
      return channel(id, store.characterName(id), who + (data.ac ? ` · 방어도 ${data.ac}` : ''), store.avatar(id), make('span', { className: 'channelExtra' }, most && TRPG.util.hpMeter(data), ill && make('small', { className: 'ill', textContent: ill })), { sheet: !store.canEdit(id), ...(!visible && { open: () => openSheet(id) }) });
    };
    const { scenes: guide } = TRPG, live = guide.chapters(), solo = guide.soloScenes(), recent = guide.shorten(live), recentSolo = guide.shorten(solo), hiddenCount = live.length + solo.length - recent.length - recentSolo.length;
    // 장과 소장 한 줄. 소장은 동그란 표시 없이 들여쓰기와 세로선으로 구분한다
    const sceneLine = (scene, mark = '') => { const line = channel(scene.id, scene.name, guide.memberText(scene) + (scene.is_closed ? ' · 끝남' : ''), !!mark && sign(mark)); line.classList.add('scene'); return line; };
    // 장 한 줄과 그 소장. 소장이 있으면 접고 펴는 버튼을, 키퍼가 보고 있는 장에는 소장 만들기 버튼을 붙인다
    const sceneRow = scene => {
      const row = sceneLine(scene, guide.isSolo(scene) ? '1' : '#'), children = guide.childrenOf(scene.id), folded = guide.isFolded(scene); if (!children.length && !(store.isAdmin() && guide.isHere(scene))) return [row];
      if (children.length) {
        const news = folded && children.some(({ id }) => TRPG.chat.isUnread(id)), fold = make('button', { type: 'button', className: 'foldScenes', textContent: `소장 ${children.length}`, title: folded ? '소장 펼치기' : '소장 접기', onclick: () => { guide.setFolded(scene.id, !folded); paintSidebar(); } }, news && make('i', { className: 'dot', ariaLabel: '새 이야기', role: 'img' }));
        fold.setAttribute('aria-expanded', !folded); row.append(fold);
      }
      return [row, ...(folded ? [] : children.map(child => { const line = sceneLine(child); line.classList.add('subScene'); return line; })), ...(store.isAdmin() && !scene.is_closed && guide.isHere(scene) ? [make('button', { type: 'button', className: 'addChild', textContent: '소장 만들기', onclick: () => guide.openChild(scene.id) })] : [])];
    };
    const heroes = store.heroes(), stories = heroes.filter(({ id }) => store.canSeeStory(id)), others = heroes.filter(({ id }) => !store.canSeeStory(id)), section = (title, rows) => rows.length ? [make('h3', { textContent: title }), ...rows] : [];
    TRPG.storefront.paintNews();
    byId('sidebar').replaceChildren(make('div', { className: 'sideHead' }, make('h3', { textContent: '단체 진행' }), store.isAdmin() && make('button', { type: 'button', id: 'addChapter', textContent: '장 만들기', onclick: () => guide.openForm() })),
      channel(null, '전체 이야기', '모두 함께', sign('#')), ...recent.flatMap(sceneRow), hiddenCount > 0 ? make('button', { type: 'button', id: 'allChapters', className: 'plain', textContent: `모든 장 보기 (${hiddenCount}개 더)`, onclick: guide.openList }) : '',
      ...section('개인 진행', [...stories.map(heroRow), ...recentSolo.flatMap(sceneRow)]), ...section('다른 캐릭터 (누르면 시트)', others.map(heroRow)),
      ...(store.canCreateHero() ? [make('button', { type: 'button', className: 'add', textContent: store.isAdmin() ? '플레이어 캐릭터 만들기' : '내 캐릭터 만들기', onclick: addCharacter })] : []));
  }
  // 채널을 바꾼다. 시트를 열어 둔 상태면 그 캐릭터의 시트로 함께 바뀐다
  function openChannel(id) {
    if (state.storeId) leaveStore(); state.channelId = id; if (state.characters.has(id)) state.characterId = id;
    if (NARROW.matches) state.dock = null;
    paint(); TRPG.chat.load();
  }
  // 캐릭터 만들기 창을 연다. 자세한 내용은 만든 뒤 시트에서 채운다
  const addCharacter = () => TRPG.dialogs.createHero(character => { state.characters.set(character.id, character); if (!store.isAdmin()) state.channelId = null; openSheet(character.id); });
  // 삭제된 캐릭터를 상태에서 없앤다
  function removeCharacter(id) { if (state.characters.delete(id)) paint(); }

  // 숨김이나 참가자 변경은 실시간 내용이 오지 않으므로, 알림을 받으면 그 부분만 다시 읽는다
  const REVISION_READERS = {
    scenes: async () => { state.scenes = new Map((await api.loadScenes()).map(row => [row.id, row])); },
    shops: async () => TRPG.shop.apply(await api.loadShops()),
    maps: async () => TRPG.maps.apply(await api.loadMaps()),
    requests: async () => { state.requests = await api.loadRequests(); TRPG.keeper.paintRequests(); },
  }, revisionTimers = {};
  function refreshTopic(topic) {
    if (!REVISION_READERS[topic]) return; const number = session; clearTimeout(revisionTimers[topic]);
    revisionTimers[topic] = setTimeout(async () => { try { await REVISION_READERS[topic](); if (number === session) paint(); } catch (error) { console.warn('[App]', topic, error?.message || error); } }, REVISION_DELAY_MS);
  }
  // 실시간으로 받은 변경을 표 종류에 맞게 반영한다
  const LIVE_HANDLERS = {
    scenes: ({ eventType, new: row, old }) => { if (eventType === 'DELETE') state.scenes.delete(old.id); else state.scenes.set(row.id, { ...row, members: row.members || [] }); paint(); },
    settings: ({ new: row }) => { state.settings = { ...state.settings, ...row }; reloadIfHidden(); paint(); },
    profiles: ({ eventType, new: row, old }) => {
      if (eventType === 'DELETE') state.profiles.delete(old.id);
      else { const before = state.profiles.get(row.id)?.role; state.profiles.set(row.id, row); if (row.id === state.userId && before !== row.role) reload(); }
      paint();
    },
    characters: ({ eventType, new: row, old }) => {
      if (eventType === 'DELETE') { removeCharacter(old.id); return; }
      const known = state.characters.get(row.id);
      if (known && Date.parse(row.updated_at) < Date.parse(known.updated_at)) return;
      state.characters.set(row.id, store.withStats({ ...known, ...row, data: row.data && typeof row.data === 'object' ? row.data : known?.data || {} }, known)); paint();
    },
    // 다른 기기의 키퍼가 바꾼 등장인물 능력치. 내가 더 최근에 고쳤으면 무시한다
    npc_stats: ({ eventType, new: row, old }) => {
      if (eventType === 'DELETE') { state.npcStats.delete(old.character_id); return; }
      state.npcStats.set(row.character_id, row); const known = state.characters.get(row.character_id);
      if (!known || Date.parse(row.updated_at) < Date.parse(known.updated_at)) return;
      known.data = { ...known.data, ...row.data }; paint();
    },
    party_notes: payload => TRPG.bookNotes.receive(payload),
    live_revisions: ({ new: row }) => refreshTopic(row.topic),
    encounter: ({ new: row }) => { state.encounter = row; TRPG.keeper.paintBanner(); },
    messages: ({ eventType, new: row, old }) => eventType === 'DELETE' ? TRPG.chat.removeEntry('message', old.id) : (TRPG.chat.addEntry('message', row), eventType === 'INSERT' && TRPG.storefront.receive(row)),
    dice_rolls: ({ eventType, new: row, old }) => {
      if (eventType === 'DELETE') { state.rolls = state.rolls.filter(roll => roll.id !== old.id); TRPG.chat.removeEntry('roll', old.id); TRPG.diceTray.paint(); }
      else if (eventType === 'INSERT') TRPG.diceTray.receive(row);
    },
  };
  // 역할이 바뀌면 볼 수 있는 내용이 달라지므로 다시 읽는다
  function reloadIfHidden() { if (!store.isReader()) reload(); }

  // 서버의 최신 내용을 다시 읽는다
  async function reload() {
    const number = session;
    try {
      const data = await api.loadAll();
      if (number !== session) return;
      state.settings = data.settings; state.encounter = data.encounter; state.requests = data.requests; TRPG.bookNotes.apply(data.notes); TRPG.shop.apply(data.shops); TRPG.maps.apply(data.maps); state.scenes = new Map(data.scenes.map(row => [row.id, row])); state.profiles = new Map(data.profiles.map(row => [row.id, row])); state.npcStats = new Map(data.npcStats.map(row => [row.character_id, row])); state.characters = new Map(data.characters.map(row => [row.id, store.withStats(row)]));
      const known = new Set(state.rolls.map(roll => roll.id)), firstLoad = !ready;
      const missed = data.rolls.filter(roll => !known.has(roll.id) && !firstLoad && Date.now() - Date.parse(roll.created_at) < FRESH_ROLL_MS);
      const old = data.rolls.filter(roll => !missed.includes(roll));
      TRPG.diceTray.markSeen(old); state.rolls = old; ready = true; missed.reverse().forEach(TRPG.diceTray.receive);
      paint(); if (!state.userId) { showStatus(''); return; } TRPG.chat.load(); if (state.dock === 'keeper') TRPG.keeper.load(); TRPG.npcs.load();
      if (!TRPG.sheet.hasUnsaved()) showStatus('연결됨');
    } catch (error) {
      if (number !== session) return;
      console.warn('[App]', error?.code || '', error?.message || error);
      showStatus('연결 실패', reload);
      if (!ready) showNotice('데이터를 불러오지 못했습니다', ['42P01', '42703', 'PGRST205'].includes(error?.code) ? 'supabase/01_schema.sql 을 실행하지 않았거나 예전 버전입니다. 파일 전체를 SQL Editor에서 다시 실행해 주세요. README 2단계를 확인해 주세요.' : '인터넷 연결과 js/config.js 의 주소, 키를 확인해 주세요. 오래 쓰지 않은 무료 프로젝트는 Supabase 대시보드에서 다시 켜야 할 수 있습니다.');
    }
  }

  // 로그인한 사람이 바뀔 때마다 연결을 새로 만든다
  function startSession(userId) {
    session += 1; const number = session;
    stopLive?.(); state.userId = userId; ready = false; state.rolls = []; TRPG.chat.reset(); TRPG.chatImages.reset(); TRPG.keeper.reset(); TRPG.combatLog.reset(); TRPG.npcs.reset(); TRPG.shop.reset(); TRPG.storefront.reset(); TRPG.maps.reset(); reload();
    stopLive = null; if (!userId) return;
    stopLive = api.subscribe((table, payload) => { if (number === session && ready) LIVE_HANDLERS[table]?.(payload); }, status => {
      if (number !== session) return;
      if (status === 'SUBSCRIBED') reload();
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { showStatus('실시간 연결 재시도 중'); setTimeout(() => { if (number === session && document.visibilityState === 'visible') reload(); }, RETRY_MS); }
    });
  }

  // 화면을 준비하고 연결을 시작한다
  function start() {
    document.body.classList.toggle('dockWide', remember.get('dockWide', false));
    TRPG.sheet.build(); TRPG.diceTray.build(); TRPG.chat.build(); TRPG.chatImages.build(); TRPG.keeper.build(); TRPG.scenes.build(); TRPG.npcs.build(); TRPG.shop.build(); TRPG.storefront.build(); TRPG.maps.build(); rulesView = TRPG.rulebook.render(byId('rulesView'), { share: TRPG.chat.share, openItem: TRPG.shop.showItem, isKeeper: store.isAdmin, sheet: sheetLink }); TRPG.features.build();
    const problem = api.configProblem();
    if (problem) {
      showStatus('설정 필요'); byId('openAccount').hidden = byId('openHelp').hidden = byId('bottomNav').hidden = byId('sidebar').hidden = true;
      if (problem === 'secret') showNotice('비밀 키가 들어 있습니다', 'js/config.js 에 secret 또는 service_role 키가 있어 실행을 멈췄습니다. publishable 키로 바꿔 주세요. 이미 인터넷에 올렸다면 Supabase 대시보드에서 그 비밀 키를 즉시 폐기해 주세요.');
      else showNotice('Supabase 연결 정보가 필요합니다', 'README.md 순서대로 프로젝트를 만든 뒤 js/config.js 에 주소와 publishable 키를 넣어 주세요.');
      return;
    }
    document.querySelectorAll('[data-dock-toggle]').forEach(button => { button.onclick = () => toggleDock(button.dataset.dockToggle); });
    document.querySelectorAll('[data-go]').forEach(button => { button.onclick = () => goTo(button.dataset.go); });
    byId('openMore').onclick = openMore;
    byId('dockBack').onclick = goBack;
    byId('sheetPick').onchange = event => openSheet(event.target.value);
    byId('dockClose').onclick = () => openDock(null);
    byId('dockWide').onclick = () => { remember.set('dockWide', document.body.classList.toggle('dockWide')); paintDock(); };
    byId('openAdmin').onclick = TRPG.dialogs.admin; byId('openAccount').onclick = () => state.userId ? TRPG.dialogs.account() : TRPG.dialogs.login();
    byId('openHelp').onclick = TRPG.dialogs.help;
    addEventListener('beforeunload', event => { if (TRPG.sheet.hasUnsaved() || TRPG.keeper.hasUnsaved()) { TRPG.sheet.saveAll(); TRPG.keeper.saveNotes(); event.preventDefault(); } });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { TRPG.sheet.saveAll(); TRPG.keeper.saveNotes(); } else if (chatVisible()) TRPG.chat.markRead(state.channelId); });
    addEventListener('online', reload);
    api.connect();
    const invited = /^#invite=([0-9a-f]{40})$/i.exec(location.hash); if (invited) TRPG.dialogs.join(invited[1]);
    let knownUser;
    api.onAuth((event, user) => { const id = user?.id ?? null; if (id !== knownUser) { knownUser = id; startSession(id); } });
  }

  return { start, paint, paintSidebar, showStatus, removeCharacter, openDock, openSheet, openRule, openChannel, enterStore, leaveStore, isNarrow: () => NARROW.matches, addCharacter, chatVisible, showChat, closeTray: () => { if (NARROW.matches && state.dock === 'dice') openDock(null); } };
})();
TRPG.app.start();
