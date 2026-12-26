'use strict';
// 이야기 채팅: 채널별 대화와 주사위 결과를 시간순으로 보여 준다
TRPG.chat = (() => {
  const { byId, make, fillSelect, segments, signed, report, toast, remember } = TRPG.util;
  const { store, api, rules } = TRPG;
  const NPC_BAR_SIZE = 6, PAGE_SIZE = 50, GROUP_GAP_MS = 5 * 60 * 1000;
  const KIND_NAMES = { say: '대사', action: '행동', narration: '지문', ooc: '잡담' };
  let entries = [], loadedChannel, hasMore = false, loadNumber = 0, editingId = null, lastSpeakerSetup = '', kindSpeaker = null, tidying = false;
  // 종류별 보기. 새 종류는 [열쇠, 이름, 고르는 조건]을 한 줄 더하면 된다
  const VIEWS = [['all', '전체', () => true], ['noOoc', '잡담 빼고', entry => entry.type !== 'message' || entry.row.kind !== 'ooc'], ['story', '이야기', entry => entry.type === 'message' && entry.row.kind !== 'ooc' && !isSystem(entry.row)], ['ooc', '잡담만', entry => entry.type === 'message' && entry.row.kind === 'ooc'], ['roll', '주사위', entry => entry.type === 'roll'], ['system', '전투·상점', entry => entry.type === 'message' && isSystem(entry.row)]];
  const isSystem = row => isCombatLog(row) || TRPG.tradeNotice.isTrade(row), VIEW_FILL = 20, VIEW_PAGES = 6;
  let view = 'all', stickBottom = true, filling = false;
  const chosen = new Set();
  const unread = new Set();
  const timeOf = entry => Date.parse(entry.row.created_at);
  const byTime = (a, b) => timeOf(a) - timeOf(b) || a.row.id - b.row.id;

  // 입력창과 목록 이벤트를 연결한다
  function build() {
    const body = byId('messageBody');
    byId('composer').addEventListener('submit', event => { event.preventDefault(); send(); });
    body.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); send(); }
      if (event.key === 'Escape' && editingId) stopEditing();
    });
    byId('speaker').onchange = () => { remember.set('speaker', byId('speaker').value); paintKinds(); paintQuickRolls(); paintNpcBar(); };
    const timeline = byId('timeline');
    timeline.addEventListener('scroll', () => { if (timeline.clientHeight) stickBottom = timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight < 60; });
    // 화면이 다시 보이거나 크기가 바뀌어도, 맨 아래를 보던 중이면 맨 아래에 머문다
    new ResizeObserver(() => { if (stickBottom) timeline.scrollTop = timeline.scrollHeight; }).observe(timeline);
    timeline.addEventListener('load', () => { if (stickBottom) timeline.scrollTop = timeline.scrollHeight; }, true); paintViews();
    byId('quickRoll').onchange = event => { const option = event.target.selectedOptions[0]; event.target.value = ''; if (option?.dataset.roll) TRPG.diceTray.roll({ ...JSON.parse(option.dataset.roll), characterId: byId('speaker').value }); };
    byId('cancelEdit').onclick = stopEditing;
    byId('tidyChat').onclick = () => setTidying(!tidying); byId('tidyDone').onclick = () => setTidying(false);
    byId('tidyDelete').onclick = deleteChosen; byId('tidyClear').onclick = clearChannel;
  }

  // 종류별 보기 버튼을 그린다
  function paintViews() { byId('chatViews').replaceChildren(...VIEWS.map(([key, name]) => { const node = make('button', { type: 'button', className: 'viewPick', textContent: name, onclick: () => setView(key) }); node.setAttribute('aria-pressed', key === view); return node; })); }
  // 보는 종류를 바꾼다. 불러온 글이 적으면 이전 대화를 이어서 불러와 채운다
  async function setView(key) {
    view = key; paintViews(); paintTimeline(true); if (key === 'all' || filling) return; filling = true; const channelId = loadedChannel;
    try { for (let page = 0; page < VIEW_PAGES && hasMore && view === key && loadedChannel === channelId && shownEntries().length < VIEW_FILL; page++) await loadOlder(null); } finally { filling = false; }
    if (view === key) paintTimeline(true);
  }
  const shownEntries = () => { const [, , matches] = VIEWS.find(([key]) => key === view); return entries.filter(matches); };

  // 채널의 최근 대화를 처음부터 읽는다
  async function load() {
    const channelId = store.state.channelId, number = ++loadNumber;
    if (loadedChannel !== channelId) { setTidying(false); entries = []; hasMore = false; stopEditing(); }
    loadedChannel = channelId; paint();
    try {
      const page = await readPage(channelId, null);
      if (number !== loadNumber) return;
      const known = new Set(page.map(entry => entry.type + entry.row.id));
      entries = [...page, ...entries.filter(entry => !known.has(entry.type + entry.row.id) && page.length && timeOf(entry) > timeOf(page.at(-1)))].sort(byTime);
      paintTimeline(true); markRead(channelId);
    } catch (error) { report('Chat', error); }
  }
  // 메시지와 주사위 기록을 합쳐 한 쪽 분량을 만든다
  async function readPage(channelId, cursor) {
    const [messages, rolls] = await Promise.all(['messages', 'dice_rolls'].map(table => api.loadHistory(table, channelId, cursor, PAGE_SIZE)));
    TRPG.diceTray.markSeen(rolls);
    const merged = [...messages.map(row => ({ type: 'message', row })), ...rolls.map(row => ({ type: 'roll', row }))].sort(byTime);
    hasMore = messages.length === PAGE_SIZE || rolls.length === PAGE_SIZE || merged.length > PAGE_SIZE;
    return merged.slice(-PAGE_SIZE);
  }
  // 이전 대화를 더 읽고 보던 위치를 유지한다
  async function loadOlder(button) {
    if (button) button.disabled = true; const number = loadNumber, box = byId('timeline');
    try {
      const page = await readPage(loadedChannel, entries[0]?.row.created_at);
      if (number !== loadNumber) return;
      const fromBottom = box.scrollHeight - box.scrollTop; entries = [...page, ...entries]; paintTimeline(); box.scrollTop = box.scrollHeight - fromBottom;
    } catch (error) { report('Chat', error); if (button) button.disabled = false; else hasMore = false; }
  }

  // 새 메시지나 주사위 결과를 대화에 더한다
  function addEntry(type, row) {
    const channelId = store.channelOf(row);
    if (channelId !== (loadedChannel ?? null) || loadedChannel === undefined) { noteUnread(channelId, row); return; }
    const index = entries.findIndex(entry => entry.type === type && entry.row.id === row.id);
    if (index >= 0) entries[index] = { type, row }; else { entries.push({ type, row }); entries.sort(byTime); }
    if (!TRPG.app.chatVisible()) noteUnread(channelId, row); else markRead(channelId);
    paintTimeline(row.author_id === store.state.userId || row.roller_id === store.state.userId);
  }
  // 삭제된 메시지를 화면에서 없앤다
  function removeEntry(type, id) { entries = entries.filter(entry => entry.type !== type || entry.row.id !== id); if (editingId === id && type === 'message') stopEditing(); paintTimeline(); }
  // 읽지 않은 채널을 표시한다
  function noteUnread(channelId, row) { if ((row.author_id ?? row.roller_id) !== store.state.userId) { unread.add(channelId || ''); TRPG.app.paintSidebar(); } }
  const markRead = channelId => { if (unread.delete(channelId || '')) TRPG.app.paintSidebar(); };
  const isUnread = channelId => unread.has(channelId || '');

  // 글과 주사위 결과는 키퍼만 지울 수 있다. 실제 차단은 데이터베이스 규칙이 담당한다
  const keyOf = entry => entry.type + ':' + entry.row.id;
  // 여러 글을 골라 지우는 정리 모드를 켜고 끈다
  function setTidying(on) { tidying = on; chosen.clear(); byId('tidyBar').hidden = !on; byId('tidyChat').setAttribute('aria-pressed', on); paintTidy(); paintTimeline(); }
  function paintTidy() { byId('tidyCount').textContent = chosen.size ? `${chosen.size}개 선택` : '지울 글을 골라 주세요'; byId('tidyDelete').disabled = !chosen.size; }
  // 정리 모드에서 글 앞에 선택 칸을 붙인다
  function withPicker(entry, node) {
    if (!tidying) return node;
    const key = keyOf(entry), box = make('input', { type: 'checkbox', checked: chosen.has(key), ariaLabel: '삭제할 글 선택', onchange: () => { if (box.checked) chosen.add(key); else chosen.delete(key); paintTidy(); } });
    return make('label', { className: 'pickable' }, box, node);
  }
  // 고른 글과 주사위 결과를 한 번에 지운다
  async function deleteChosen() {
    if (!await TRPG.dialogs.confirm(`선택한 ${chosen.size}개를 삭제할까요? 되돌릴 수 없습니다.`, '선택 삭제')) return;
    const images = entries.filter(entry => entry.type === 'message' && chosen.has(keyOf(entry))).flatMap(entry => entry.row.images ?? []);
    try {
      for (const [type, table] of [['message', 'messages'], ['roll', 'dice_rolls']]) {
        const ids = [...chosen].filter(key => key.startsWith(type + ':')).map(key => Number(key.split(':')[1])); if (!ids.length) continue;
        const removed = await api.deleteMany(table, ids); removed.forEach(({ id }) => forget(type, id));
      }
      setTidying(false); TRPG.diceTray.paint(); toast('삭제했습니다'); if (images.length) TRPG.chatImages.clean(images);
    } catch (error) { report('Chat', error); }
  }
  // 키퍼가 이 채널의 글과 주사위 기록을 모두 지운다
  async function clearChannel() {
    const channelId = store.state.channelId;
    if (!await TRPG.dialogs.confirm(`"${store.channelName(channelId)}" 채널의 모든 글과 주사위 결과를 삭제할까요? 모든 사람의 화면에서 사라지고 되돌릴 수 없습니다.`, '전체 비우기')) return;
    try { const images = entries.flatMap(entry => entry.row.images ?? []); await api.clearChannel(channelId); TRPG.chatImages.clean(images); store.state.rolls = store.state.rolls.filter(roll => store.channelOf(roll) !== channelId); setTidying(false); entries = []; hasMore = false; paintTimeline(); TRPG.diceTray.paint(); toast('채널을 비웠습니다'); } catch (error) { report('Chat', error); }
  }
  // 지운 글을 화면과 주사위 목록에서 뺀다
  function forget(type, id) { entries = entries.filter(entry => entry.type !== type || entry.row.id !== id); if (type === 'roll') store.state.rolls = store.state.rolls.filter(roll => roll.id !== id); }
  // 룰 설명 같은 글을 현재 채널에 올린다
  async function share(text) {
    if (!store.canPost(store.state.channelId)) { toast('이 채널에는 글을 올릴 수 없습니다'); return; }
    try { addEntry('message', await api.sendMessage({ ...store.placeOf(store.state.channelId), character_id: null, kind: 'ooc', body: text.slice(0, 2000) })); toast('채팅에 올렸습니다'); } catch (error) { report('Chat', error); }
  }

  // 채널 제목, 입력창, 대화를 모두 갱신한다
  function paint() {
    const { channelId } = store.state, allowed = store.canPost(channelId);
    byId('channelTitle').textContent = '# ' + store.channelName(channelId);
    byId('channelNote').textContent = TRPG.scenes.describe(channelId); TRPG.scenes.paintSetting();
    byId('tidyChat').hidden = !store.isAdmin(); if (tidying && !store.isAdmin()) setTidying(false); byId('composer').hidden = !allowed; byId('readOnlyNote').hidden = allowed;
    byId('readOnlyNote').textContent = store.role() === 'player' ? store.state.scenes.has(channelId) && store.isSceneClosed(store.state.scenes.get(channelId)) ? '끝난 장면입니다. 내용은 계속 볼 수 있습니다.' : '이 이야기에는 참가자와 키퍼만 글을 쓸 수 있습니다.' : '열람 전용입니다.';
    if (allowed) { paintSpeakers(); paintQuickRolls(); paintNpcBar(); }
    paintTimeline();
  }
  // 말할 수 있는 캐릭터 목록을 만든다
  function paintSpeakers() {
    const { channelId } = store.state, admin = store.isAdmin(), option = character => [character.id, store.characterName(character.id) + (character.is_hidden ? ' (숨김)' : '')];
    const mine = store.myCharacters(), groups = [['', [['', admin ? '키퍼' : '플레이어 본인']]], ['등장인물', mine.filter(character => store.isNpc(character.id) && store.canUseNpc(character.id)).map(option)], ['플레이어 캐릭터', mine.filter(character => !store.isNpc(character.id)).map(option)]].filter(([, items]) => items.length);
    if (!admin) groups.reverse();
    const ids = groups.flatMap(([, items]) => items.map(([id]) => id)), setup = channelId + JSON.stringify(groups), preferred = remember.get('speaker', null), select = byId('speaker'), current = select.value;
    if (setup === lastSpeakerSetup) return; lastSpeakerSetup = setup;
    select.replaceChildren(...groups.flatMap(([label, items]) => { const options = items.map(([value, textContent]) => make('option', { value, textContent })); return label ? [make('optgroup', { label }, ...options)] : options; }));
    const wanted = admin ? [preferred, current, ''] : [ids.includes(channelId) ? channelId : preferred, ids[0]];
    select.value = wanted.find(id => ids.includes(id)) ?? ''; paintKinds(); paintNpcBar();
  }
  // 고른 인물로 바로 말할 수 있게 입력창을 준비한다
  function speakAs(id) {
    if (!store.canPost(store.state.channelId)) { toast('이 이야기에는 글을 쓸 수 없습니다'); return; }
    if (store.isNpc(id) && !store.canUseNpc(id)) { toast(`${store.characterName(id)}은(는) ${store.npcPlaces(id).map(store.placeName).join(', ')}에서만 쓸 수 있습니다`); return; }
    TRPG.app.showChat(); remember.set('speaker', id); lastSpeakerSetup = ''; paintSpeakers(); paintQuickRolls(); byId('messageBody').focus();
  }
  // 키퍼의 입력창 위에 최근에 쓴 등장인물 버튼을 보여 준다
  function paintNpcBar() {
    const box = byId('npcBar'), now = byId('speaker').value, known = store.isAdmin() ? store.npcs().map(npc => npc.id).filter(id => store.canUseNpc(id)) : [];
    if (store.isNpc(now)) remember.set('recentNpcs', [now, ...remember.get('recentNpcs', []).filter(id => id !== now)].slice(0, NPC_BAR_SIZE));
    const recent = remember.get('recentNpcs', []).filter(id => known.includes(id)), ids = [...recent, ...known.filter(id => !recent.includes(id))].slice(0, NPC_BAR_SIZE).sort((a, b) => known.indexOf(a) - known.indexOf(b));
    box.hidden = !ids.length; if (box.hidden) return;
    const button = (id, name, icon) => { const item = make('button', { type: 'button', title: name + (id ? '(으)로 말하기' : ''), onclick: () => speakAs(id) }, icon, make('span', { textContent: name })); item.setAttribute('aria-pressed', id === now); return item; };
    box.replaceChildren(button('', '키퍼', false), ...ids.map(id => button(id, store.characterName(id), store.avatar(id))));
  }
  // 말하는 캐릭터의 시트에서 바로 굴릴 수 있는 판정, 내성, 무기를 모은다
  function paintQuickRolls() {
    const select = byId('quickRoll'), data = store.state.characters.get(byId('speaker').value)?.data; select.hidden = !data;
    if (!data || document.activeElement === select) return;
    const { final } = rules.derive(data), tired = rules.penalty(data), check = (key, label) => ({ label: `${label} ${final[key] === null ? '' : signed(final[key])}`, roll: { sides: 20, modifier: (final[key] ?? 0) + tired, label } });
    const weapons = Array.from({ length: 6 }, (_, row) => { const read = part => data[`weapon${row}${part}`] || '', name = read('name') || '무기', bonus = rules.toNumber(read('attack')), dice = TRPG.diceTray.find(read('damage')); return [bonus !== null && { label: `${name} 명중 ${signed(bonus)}`, roll: { sides: 20, modifier: bonus + tired, label: name + ' 명중' } }, dice && { label: `${name} 피해 ${read('damage')}`, roll: { ...dice, label: name + ' 피해' } }]; }).flat().filter(Boolean);
    // 키퍼가 NPC로 말할 때는 능력치표의 기술과 공격도 바로 굴린다
    const speakerId = byId('speaker').value, block = store.isAdmin() && store.isNpc(speakerId) ? TRPG.npcs.blockOf(speakerId) : null, blockSkills = (block?.skills || []).map(([name, bonus]) => ({ label: `${name} ${signed(bonus)}`, roll: { sides: 20, modifier: bonus + tired, label: name } }));
    const groups = [['숙련 기술', blockSkills], ['무기', weapons], ['기술', [check('initiative', '우선권'), ...rules.ABILITIES.flatMap(ability => ability.skills.map(([key, name]) => check(key, name)))]], ['내성', rules.ABILITIES.map(ability => check(ability.key + 'Save', ability.name + ' 내성')).concat({ label: '죽음 내성', roll: { sides: 20, modifier: tired, label: '죽음 내성' } })]];
    const signature = JSON.stringify(groups); if (select.dataset.signature === signature) return; select.dataset.signature = signature;
    select.replaceChildren(make('option', { value: '', textContent: '판정 굴리기' }), ...groups.filter(([, items]) => items.length).map(([label, items]) => make('optgroup', { label }, ...items.map((item, index) => make('option', { value: label + index, textContent: item.label, dataset: { roll: JSON.stringify(item.roll) } })))));
  }
  // 키퍼의 판정 요청 글이면, 내가 바로 굴릴 수 있는 버튼을 만든다
  function requestedRoll(row) {
    const match = row.kind === 'narration' && /^(.+), (.+) 판정을 해 주세요\.$/.exec(row.body); if (!match || store.isAdmin()) return null;
    const skill = rules.ABILITIES.flatMap(ability => [[ability.key + 'Save', ability.name + ' 내성'], ...ability.skills]).find(([, name]) => name === match[2]);
    const mine = store.myCharacters().filter(character => match[1] === '모두' || store.characterName(character.id) === match[1]);
    if (!skill || !mine.length) return null;
    return make('div', { className: 'requested' }, ...mine.map(character => make('button', { type: 'button', textContent: `${mine.length > 1 ? store.characterName(character.id) + ' ' : ''}${skill[1]} 판정 굴리기`, onclick: () => TRPG.diceTray.roll({ sides: 20, modifier: (rules.derive(character.data).final[skill[0]] ?? 0) + rules.penalty(character.data), label: skill[1], characterId: character.id }) })));
  }
  // 누르면 시트가 열리는 캐릭터 사진을 만든다
  function avatarOf(characterId, name) {
    if (!store.state.characters.has(characterId)) return store.avatar(characterId, name);
    return make('button', { type: 'button', className: 'avatarButton', title: name + ' 보기', ariaLabel: name + ' 보기', onclick: () => store.isNpc(characterId) ? TRPG.npcs.showProfile(characterId) : TRPG.app.openSheet(characterId) }, store.avatar(characterId, name));
  }
  // 전체 이야기의 맨 처음에 모험 그림과 안내를 보여 준다
  function opening() {
    return make('div', { className: 'opening' }, make('img', { src: 'img/hero.svg', alt: '' }), make('div', {}, make('h2', { textContent: store.state.settings?.campaign_name || '새로운 모험' }), make('p', { textContent: '이곳에서 모험이 시작됩니다.' }),
      store.canCreateHero() && (!store.isAdmin() || !store.heroes().length) && make('button', { type: 'button', textContent: store.isAdmin() ? '첫 캐릭터 만들기' : '내 캐릭터 만들기', onclick: TRPG.app.addCharacter })));
  }

  // 말하는 사람에 맞는 메시지 종류만 보여 준다
  function paintKinds() {
    const kinds = byId('speaker').value ? ['say', 'action', 'ooc'] : store.isAdmin() ? ['narration', 'say', 'ooc'] : ['ooc'];
    // 말하는 사람이 바뀌면 첫 번째 종류로 돌아가고, 같으면 고른 종류를 유지한다
    const speaker = byId('speaker').value, selected = speaker === kindSpeaker ? byId('messageKind').dataset.value : kinds[0]; kindSpeaker = speaker;
    segments(byId('messageKind'), kinds.map(kind => [kind, KIND_NAMES[kind]]), selected, paintHint); paintHint();
  }

  // 고른 종류에 맞는 입력 예시를 보여 준다
  function paintHint() {
    const name = store.characterName(byId('speaker').value) || '키퍼';
    byId('messageBody').placeholder = { say: `${name}의 말을 입력하세요`, action: `${name}의 행동 (예: 조심스럽게 문을 연다)`, narration: '장면을 설명하는 글을 입력하세요', ooc: '게임 밖 이야기를 입력하세요' }[byId('messageKind').dataset.value];
  }

  // 대화 목록을 그린다. 맨 아래를 보고 있었다면 새 글을 따라간다
  // 전투 기록 한 줄에서 피해, 회복, HP, 겉모습을 색으로 구분한다. 이름 부분은 건드리지 않는다
  function combatLine(value) {
    const cut = value.indexOf(': '); if (cut < 0 || value.startsWith('순서: ') || value.startsWith('기습당함: ')) return make('p', { textContent: value });
    const parts = value.slice(cut + 2).split(/(피해 \d+|회복 \d+|\(HP -?\d+\/\d+\)|\((?:멀쩡함|다침|피투성이|쓰러짐)\)|의식을 잃음|쓰러짐|사망)/).filter(Boolean).map(part => {
      const hp = /^\(HP (-?\d+)\/(\d+)\)$/.exec(part), look = /^\((.+)\)$/.exec(part);
      if (hp) return TRPG.util.hpMeter({ hp: hp[1], hpMax: hp[2] });
      if (look) return TRPG.util.lookBadge(look[1]);
      return /^(피해|의식|쓰러짐|사망)/.test(part) ? make('strong', { className: 'loss', textContent: part }) : /^회복/.test(part) ? make('strong', { className: 'gain', textContent: part }) : part;
    });
    return make('p', { className: 'eventLine' }, make('b', { textContent: value.slice(0, cut) }), ...parts);
  }
  // 전투 화면이 자동으로 올린 글인지 확인한다
  const isCombatLog = row => row.kind === 'narration' && row.body.startsWith(TRPG.combatLog.PREFIX);
  function paintTimeline(forceBottom = false) {
    const box = byId('timeline'), atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 180, nodes = [];
    if (hasMore) nodes.push(make('button', { type: 'button', className: 'plain older', textContent: '이전 대화 불러오기', onclick: event => loadOlder(event.target) }));
    if (!hasMore && !store.state.channelId && view === 'all') nodes.push(opening());
    const shown = shownEntries();
    if (!shown.length) nodes.push(make('p', { className: 'empty', textContent: view !== 'all' ? '이 종류의 글이 없습니다.' : '아직 이야기가 없습니다. 첫 장면을 열어 보세요.' }));
    let previous = null, previousDay = '';
    for (const entry of shown) {
      const day = new Date(timeOf(entry)).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
      if (day !== previousDay) { nodes.push(make('div', { className: 'day', textContent: day })); previousDay = day; previous = null; }
      nodes.push(withPicker(entry, entry.type === 'roll' ? rollRow(entry.row) : messageRow(entry.row, tidying ? null : previous)));
      previous = entry.type === 'message' && entry.row.kind !== 'narration' ? entry.row : null;
    }
    box.replaceChildren(...nodes);
    if (forceBottom || atBottom) { box.scrollTop = box.scrollHeight; stickBottom = true; }
  }
  const clock = row => new Date(row.created_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  const speakerName = row => row.character_id ? store.characterName(row.character_id) : store.memberName(row.author_id);

  // 메시지 한 개를 만든다. 같은 사람이 이어 말하면 이름을 생략한다. 잡담으로 바뀌거나 돌아오면 새 묶음으로 시작한다
  function messageRow(row, previous) {
    const joined = previous && previous.author_id === row.author_id && previous.character_id === row.character_id && (previous.kind === 'ooc') === (row.kind === 'ooc') && Date.parse(row.created_at) - Date.parse(previous.created_at) < GROUP_GAP_MS;
    const name = speakerName(row), text = make('p', { textContent: row.body, hidden: !row.body.trim() && !row.edited_at }), images = TRPG.chatImages.gallery(row.images);
    if (row.edited_at) text.append(make('small', { textContent: ' (수정됨)' }));
    const mine = row.author_id === store.state.userId, tools = make('div', { className: 'tools' });
    if (mine && store.canPost(store.channelOf(row))) tools.append(make('button', { type: 'button', textContent: '수정', onclick: () => startEditing(row) }));
    if (store.isAdmin()) tools.append(make('button', { type: 'button', textContent: '삭제', onclick: () => remove(row) }));
    if (isCombatLog(row)) {
      const line = value => value.startsWith('▶') || value.startsWith('■') ? make('p', { className: value.startsWith('▶') ? 'turnLine' : 'roundLine', textContent: value.replace(/^■ /, '') }) : combatLine(value);
      return make('article', { className: 'message combatLog' }, ...row.body.slice(TRPG.combatLog.PREFIX.length).split('\n').map(line), store.isAdmin() && make('div', { className: 'tools' }, make('button', { type: 'button', textContent: '삭제', onclick: () => remove(row) })));
    }
    if (TRPG.tradeNotice.isTrade(row)) return TRPG.tradeNotice.render(row, clock(row), store.isAdmin() && tools);
    if (row.kind === 'narration') return make('article', { className: 'message narration' }, text, images, TRPG.storefront.noticeButton(row) ?? requestedRoll(row), tools);
    return make('article', { className: `message ${row.kind}${joined ? ' joined' : ''}` }, joined ? make('time', { textContent: clock(row) }) : avatarOf(row.character_id, name),
      make('div', { className: 'content' }, !joined && make('header', {}, make('b', { textContent: name }), row.character_id && make('small', { textContent: store.isNpc(row.character_id) ? store.state.characters.get(row.character_id).data.npcRole || '등장인물' : store.memberName(row.author_id) }), row.kind === 'ooc' && make('small', { className: 'tag', textContent: '잡담' }), make('time', { textContent: clock(row) })), text, images), tools);
  }
  // 주사위 결과 한 개를 만든다
  function rollRow(row) {
    const name = TRPG.diceTray.whoRolled(row);
    return make('article', { className: 'message' }, avatarOf(row.character_id, name), make('div', { className: 'content' }, make('header', {}, make('b', { textContent: name }), make('small', { textContent: row.speaker_name ? '적의 주사위' : '주사위' }), make('time', { textContent: clock(row) })), TRPG.diceTray.rollCard(row)),
      store.isAdmin() && make('div', { className: 'tools' }, make('button', { type: 'button', textContent: '삭제', onclick: async () => { if (!await TRPG.dialogs.confirm('이 주사위 결과를 삭제할까요?', '결과 삭제')) return; try { await api.deleteMany('dice_rolls', [row.id]); forget('roll', row.id); paintTimeline(); TRPG.diceTray.paint(); } catch (error) { report('Chat', error); } } })));
  }

  // 지금 고른 종류에 이 글이 보이는지 확인한다. 안 보이면 보낸 뒤 전체 보기로 돌아간다
  const shows = row => VIEWS.find(([key]) => key === view)[2]({ type: 'message', row });

  // 메시지를 보내거나 수정한다. /r 로 시작하면 주사위를 굴린다
  async function send() {
    const input = byId('messageBody'), body = input.value.trim(), button = byId('sendMessage'), channelId = store.state.channelId, edited = entries.find(entry => entry.type === 'message' && entry.row.id === editingId)?.row;
    if (button.disabled || (!body && !(editingId ? edited?.images?.length : TRPG.chatImages.hasWaiting()))) return;
    const characterId = byId('speaker').value || null, command = /^\/(?:r|roll|굴림)\s+(.+)$/i.exec(body);
    if (command && !editingId) {
      const options = TRPG.diceTray.parse(command[1]);
      if (!options) { toast('주사위 형식은 /r 2d6+3 피해 처럼 입력해 주세요 (1~30개, 2~100면)'); return; }
      input.value = ''; TRPG.diceTray.roll({ ...options, characterId }); return;
    }
    button.disabled = true; const kind = byId('messageKind').dataset.value; if (!editingId && TRPG.chatImages.hasWaiting()) button.textContent = '올리는 중';
    try {
      const row = editingId ? await api.editMessage(editingId, body) : await TRPG.chatImages.sendWith(images => api.sendMessage({ ...store.placeOf(channelId), character_id: characterId, kind, body, ...(images.length && { images }) }));
      input.value = ''; stopEditing(); if (!shows(row)) { view = 'all'; paintViews(); } addEntry('message', row);
    } catch (error) { if (error?.code === '22023' || error instanceof DOMException) toast('이 사진은 올릴 수 없습니다. 다른 사진으로 해 보세요'); else report('Chat', error); }
    button.disabled = false; button.textContent = '보내기'; input.focus();
  }
  // 내 메시지를 입력창으로 불러와 수정한다
  function startEditing(row) { editingId = row.id; byId('editing').hidden = false; byId('pickImage').disabled = true; byId('messageBody').value = row.body; byId('messageBody').focus(); }
  function stopEditing() { if (editingId) byId('messageBody').value = ''; editingId = null; byId('editing').hidden = true; byId('pickImage').disabled = false; }
  // 확인한 뒤 메시지를 삭제한다
  async function remove(row) {
    if (!await TRPG.dialogs.confirm('이 메시지를 삭제할까요?', '메시지 삭제')) return;
    try { await api.deleteMessage(row.id); removeEntry('message', row.id); if (row.images?.length) TRPG.chatImages.clean(row.images); } catch (error) { report('Chat', error); }
  }
  // 주사위 기록이 전부 지워졌을 때 대화에서도 없앤다
  const reset = () => { view = 'all'; paintViews(); setTidying(false); entries = []; loadedChannel = undefined; lastSpeakerSetup = ''; };

  return { build, load, paint, addEntry, removeEntry, isUnread, markRead, reset, share, speakAs };
})();
