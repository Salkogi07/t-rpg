'use strict';
// 등장인물(NPC): 키퍼는 만들고 바로 말하며, 플레이어는 만난 인물의 소개를 본다
TRPG.npcs = (() => {
  const { byId, make, remember, fillSelect, segments, signed, report, toast } = TRPG.util;
  const { store, api, rules, monsters, statBlock } = TRPG;
  const ATTITUDES = { friendly: ['우호', '설득 같은 영향 판정에 유리'], indifferent: ['무관심', '영향 판정에 변화 없음'], hostile: ['적대', '영향 판정에 불리'] }, INFLUENCE_DC = 15;
  const TEXT_LIMITS = { name: 60, npcRole: 60, npcPlace: 60, npcIntro: 1000, species: 60, npcAge: 60, appearance: 1000, voice: 1000, goal: 1000, secret: 2500 };
  // 키퍼 전용 메모는 한 칸에 저장하고, 화면에서는 세 칸으로 나누어 보여 준다
  const NOTE_LABELS = { voice: '[말투와 버릇] ', goal: '[목적] ', secret: '[비밀] ' };
  const joinNotes = parts => Object.entries(NOTE_LABELS).filter(([key]) => parts[key]).map(([key, label]) => label + parts[key]).join('\n');
  // 저장한 메모를 칸별로 나눈다. 표시가 없는 예전 메모는 비밀 칸에 넣는다
  function splitNotes(notes) {
    const parts = { voice: '', goal: '', secret: '' }; let now = 'secret';
    for (const line of notes.split('\n')) { const found = Object.entries(NOTE_LABELS).find(([, label]) => line.startsWith(label)); if (found) [now] = found; parts[now] += (parts[now] ? '\n' : '') + (found ? line.slice(found[1].length) : line); }
    return parts;
  }
  const SHEET_ATTACKS = 6;
  // 견본 목록의 위쪽에 둘 사람형 몬스터의 영문 이름
  const SAMPLES = ['Commoner', 'Guard', 'Noble', 'Bandit', 'Bandit Captain', 'Cultist', 'Priest Acolyte', 'Priest', 'Scout', 'Spy', 'Tough', 'Warrior Infantry', 'Warrior Veteran', 'Knight', 'Mage', 'Assassin', 'Gladiator'];
  let secrets = new Map();
  const secretOf = id => secrets.get(id) || { character_id: id, attitude: 'indifferent', notes: '', stat_block: {} };
  // 키퍼만 보는 능력치표. 아직 적지 않았으면 시트의 공격과 능력치로 대신 채운다
  function blockOf(id) {
    const saved = secretOf(id).stat_block; if (statBlock.hasContent(saved)) return saved;
    const data = store.state.characters.get(id)?.data ?? {}, abilities = Object.fromEntries(rules.ABILITIES.filter(({ key }) => rules.toNumber(data[key]) !== null).map(({ key }) => { const score = rules.toNumber(data[key]), modifier = Math.floor((score - 10) / 2); return [key, [score, modifier, rules.toNumber(data[key + 'Save']) ?? modifier]]; }));
    const actions = Array.from({ length: SHEET_ATTACKS }, (_, row) => ['name', 'attack', 'damage'].map(part => String(data[`weapon${row}${part}`] ?? '').trim())).filter(parts => parts.some(Boolean)).map(([name, hit, damage]) => ({ kind: 'action', name: name || '공격', hit: rules.toNumber(hit) ?? 0, damage }));
    return { ...(data.speed && { speed: data.speed }), abilities, skills: [], actions };
  }
  // 능력치표를 저장하고, 시트에서도 굴릴 수 있게 능력치와 공격을 맞춘다
  async function saveBlock(id, block) { await saveSecret(id, { stat_block: block }); const patch = sheetPatch(block), character = store.state.characters.get(id); try { character.updated_at = await api.patchCharacter(id, patch); character.data = { ...character.data, ...patch }; } catch (error) { report('Npcs', error); } }
  // 능력치표에서 시트에 옮길 값(능력치, 내성, 앞의 공격 6개)을 만든다
  function sheetPatch(block) {
    const attacks = statBlock.attacksOf(block), patch = {};
    for (const { key } of rules.ABILITIES) { const [score, modifier, save] = block.abilities?.[key] || []; patch[key] = score === undefined ? '' : String(score); patch[key + 'Save'] = save === undefined || save === modifier ? '' : signed(save); }
    for (let row = 0; row < SHEET_ATTACKS; row++) { const [name = '', hit, damage = ''] = attacks[row] || []; Object.assign(patch, { [`weapon${row}name`]: name, [`weapon${row}attack`]: hit === undefined ? '' : signed(hit), [`weapon${row}damage`]: damage }); }
    return patch;
  }
  const field = (label, control) => make('label', {}, make('span', { textContent: label }), control);
  // 룰에 따라 이 인물을 움직이는 데 필요한 DC를 구한다 (15와 지능 중 높은 값)
  const influenceDc = data => Math.max(INFLUENCE_DC, rules.toNumber(data.int) ?? 0);

  // 등장인물 화면의 틀을 만든다
  function build() {
    byId('npcView').append(
      make('form', { id: 'npcQuick', onsubmit: quickCreate }, field('새 인물 이름', make('input', { id: 'npcQuickName', maxLength: TEXT_LIMITS.name, required: true, autocomplete: 'off', placeholder: '예: 여관 주인 도란' })), field('태도', make('select', { id: 'npcQuickAttitude' })), make('button', { textContent: '만들고 바로 말하기' }), make('button', { type: 'button', className: 'plain', id: 'npcDetail', textContent: '자세히 정하고 만들기', onclick: () => openEditor(null) }),
        make('label', { className: 'tick' }, make('input', { type: 'checkbox', id: 'npcQuickHidden' }), make('span', { textContent: '정체 숨기기 (플레이어에게 "알 수 없는 인물"로 보임)' })), make('label', { className: 'tick' }, make('input', { type: 'checkbox', id: 'npcQuickHere' }), make('span', { id: 'npcQuickPlace' }))),
      make('div', { className: 'npcFind' }, make('input', { type: 'search', id: 'npcSearch', placeholder: '이름, 역할, 장소로 찾기', ariaLabel: '등장인물 찾기', oninput: paintList }), make('div', { id: 'npcFilter', className: 'segments', role: 'group', ariaLabel: '태도로 나누기' }), make('label', { id: 'npcHereRow', className: 'tick' }, make('input', { type: 'checkbox', id: 'npcHere', checked: remember.get('npcHere', false), onchange: event => { remember.set('npcHere', event.target.checked); paintList(); } }), make('span', { textContent: '지금 이야기에서 쓸 수 있는 인물만 보기' }))), make('div', { id: 'npcList' }));
    fillSelect(byId('npcQuickAttitude'), attitudeOptions(), 'indifferent');
    segments(byId('npcFilter'), [['all', '전체'], ...attitudeOptions()], 'all', paintList);
  }
  const attitudeOptions = () => Object.entries(ATTITUDES).map(([key, [name]]) => [key, name]);
  // 키퍼 전용 정보(태도, 비밀)를 읽는다
  async function load() {
    if (!store.isAdmin()) { secrets = new Map(); return; }
    try { secrets = new Map((await api.loadNpcSecrets()).map(row => [row.character_id, row])); paint(); } catch (error) { report('Npcs', error); }
  }
  // 로그인한 사람이 바뀌면 비밀 정보를 화면에서 지운다
  function reset() { secrets = new Map(); byId('npcList').replaceChildren(); }

  function paint() {
    if (store.state.dock !== 'npcs') return;
    byId('npcQuick').hidden = byId('npcFilter').hidden = byId('npcHereRow').hidden = !store.isAdmin(); byId('npcQuickPlace').textContent = `"${store.channelName(store.state.channelId)}"에서만 쓰기`;
    if (byId('npcList').contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
    paintList();
  }
  // 찾는 말과 태도에 맞는 인물을 장소별로 보여 준다
  function paintList() {
    const words = byId('npcSearch').value.trim().toLowerCase(), attitude = store.isAdmin() ? byId('npcFilter').dataset.value : 'all';
    const shown = store.npcs().filter(({ id, data }) => [data.name, data.npcRole, data.npcPlace].join(' ').toLowerCase().includes(words) && (attitude === 'all' || secretOf(id).attitude === attitude) && (!store.isAdmin() || !byId('npcHere').checked || store.canUseNpc(id)));
    const places = Map.groupBy ? Map.groupBy(shown, npc => npc.data.npcPlace || '') : shown.reduce((map, npc) => map.set(npc.data.npcPlace || '', [...(map.get(npc.data.npcPlace || '') || []), npc]), new Map());
    byId('npcList').replaceChildren(...(shown.length ? [...places].sort(([a], [b]) => !a - !b || a.localeCompare(b, 'ko')).flatMap(([place, list]) => [make('h3', { textContent: place || '장소 미정' }), ...list.map(card)])
      : [make('p', { textContent: store.npcs().length ? '조건에 맞는 인물이 없습니다.' : store.isAdmin() ? '이름만 적으면 바로 그 인물로 말할 수 있습니다. 자세한 정보는 나중에 채워도 됩니다.' : '아직 소개된 인물이 없습니다.' })]));
  }
  // 등장인물 한 명의 카드를 만든다
  function card(npc) {
    const { id, data, is_hidden: hidden } = npc, name = store.characterName(id), admin = store.isAdmin(), secret = secretOf(id), places = admin ? store.npcPlaces(id) : null, usable = store.canUseNpc(id);
    const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className });
    const attitude = admin && make('select', { ariaLabel: name + ' 태도', className: 'attitude ' + secret.attitude, title: ATTITUDES[secret.attitude][1], onchange: event => saveSecret(id, { attitude: event.target.value }) }); if (attitude) fillSelect(attitude, attitudeOptions(), secret.attitude);
    return make('article', { className: 'npcCard' + (hidden ? ' hiddenNpc' : '') + (admin && !usable ? ' notHere' : '') }, make('button', { type: 'button', className: 'avatarButton', ariaLabel: name + ' 보기', onclick: () => showProfile(id) }, store.avatar(id)),
      make('div', {}, make('b', { textContent: name }), make('small', { textContent: [data.npcRole, hidden && '정체 숨김'].filter(Boolean).join(' · ') || (admin ? '역할 미정' : '') }), places && make('small', { className: 'npcPlaces', textContent: `사용할 곳: ${places.map(store.placeName).join(', ')}${usable ? '' : ' (지금 이야기에서는 쓸 수 없음)'}` }), data.npcIntro && make('p', { textContent: data.npcIntro }), admin && secret.notes && make('p', { className: 'secretNote', textContent: secret.notes })),
      attitude, admin && make('div', { className: 'actions' }, button('말하기', () => TRPG.chat.speakAs(id), 'gold'), button('영향 판정', () => requestInfluence(id)), button('전투에 추가', () => TRPG.keeper.addToCombat(id)), button(hidden ? '정체 공개' : '정체 숨기기', () => TRPG.keeper.toggleHidden(id)), button('고치기', () => openEditor(id))));
  }
  // 이름만으로 인물을 만들고 입력창을 그 인물로 바꾼다
  async function quickCreate(event) {
    event.preventDefault(); const name = byId('npcQuickName').value.trim(), button = event.submitter; if (!name) return; if (button) button.disabled = true;
    try {
      const npc = await create({ name, ...(byId('npcQuickHere').checked && { sceneIds: [store.placeKey(store.state.channelId)] }) }, byId('npcQuickHidden').checked, { attitude: byId('npcQuickAttitude').value, notes: '' });
      byId('npcQuick').reset(); byId('npcQuickAttitude').value = 'indifferent'; TRPG.app.paint(); TRPG.chat.speakAs(npc.id);
    } catch (error) { report('Npcs', error); }
    if (button) button.disabled = false;
  }
  // 인물과 키퍼 전용 정보를 함께 만든다
  async function create(data, hidden, secret) {
    const npc = await api.createCharacter(data, hidden, 'npc'); npc.data = { ...data, ...npc.data }; store.state.characters.set(npc.id, npc);
    secrets.set(npc.id, await api.saveNpcSecret({ character_id: npc.id, ...secret })); return npc;
  }
  async function saveSecret(id, values) { try { document.activeElement?.blur(); secrets.set(id, await api.saveNpcSecret({ ...secretOf(id), ...values })); } catch (error) { report('Npcs', error); } paintList(); }
  // 지금 보고 있는 이야기에 영향 판정을 요청하고, DC와 유불리는 키퍼에게만 알린다
  async function requestInfluence(id) {
    const { data } = store.state.characters.get(id), [name, effect] = ATTITUDES[secretOf(id).attitude];
    try { await TRPG.keeper.post('모두, 설득 판정을 해 주세요.', store.state.channelId); toast(`${store.characterName(id)}: DC ${influenceDc(data)}, ${name} (${effect})`); } catch (error) { report('Npcs', error); }
  }
  // 견본 몬스터를 사람형과 그 밖의 몬스터로 나누어 고르게 한다
  function sampleSelect(onPick) {
    const people = SAMPLES.map(english => monsters.find(monster => monster.english === english)).filter(Boolean), others = monsters.filter(monster => !people.includes(monster));
    const options = list => list.map(monster => make('option', { value: monster.english, textContent: `${monster.name} (방어도 ${monster.ac}, HP ${monster.hp})` }));
    const select = make('select', { id: 'npcSample', onchange: () => onPick(monsters.find(monster => monster.english === select.value)) }, make('option', { value: '', textContent: '직접 적기' }), make('optgroup', { label: '사람' }, ...options(people)), make('optgroup', { label: '그 밖의 몬스터' }, ...options(others)));
    return select;
  }

  // 인물을 쓸 장을 고르는 칸. 진행 중인 장과 소장, 이미 고른 곳, 플레이어의 개인 이야기를 보여 준다
  function placePicker(chosen) {
    const picked = new Set(chosen ?? []), box = make('div', { className: 'chips placeChips' }), node = make('div', {}); let limited = !!chosen;
    const chip = (text, active, onclick) => { const item = make('button', { type: 'button', className: 'chipPick', textContent: text, onclick }); item.setAttribute('aria-pressed', active); return item; };
    const { chapters, soloScenes, childrenOf } = TRPG.scenes, keys = [store.MAIN_STORY, ...[...chapters(), ...soloScenes()].flatMap(scene => [scene, ...childrenOf(scene.id)]).filter(scene => !store.isSceneClosed(scene) || picked.has(scene.id)).map(({ id }) => id), ...store.heroes().map(({ id }) => id)];
    // 처음 "정한 곳에서만"을 누르면 지금 보고 있는 이야기를 골라 둔다
    function draw() {
      box.hidden = !limited; box.replaceChildren(...keys.map(key => chip(store.placeName(key), picked.has(key), () => { if (picked.has(key)) picked.delete(key); else picked.add(key); draw(); })));
      node.replaceChildren(make('div', { className: 'chips' }, chip('어디서나', !limited, () => { limited = false; draw(); }), chip('정한 곳에서만', limited, () => { limited = true; if (!picked.size) picked.add(store.placeKey(store.state.channelId)); draw(); })), box);
    }
    draw(); return { node, read: () => limited ? [...picked] : [], isEmpty: () => limited && !picked.size };
  }
  // 큰 사진과 소개가 있는 창을 연다. 키퍼에게는 비밀도 보인다
  function showProfile(id) {
    const { data } = store.state.characters.get(id), secret = secretOf(id), admin = store.isAdmin();
    TRPG.dialogs.open(make('div', { className: 'npcProfile' }, store.avatar(id), make('h2', { textContent: store.characterName(id) }), make('p', { className: 'cap', textContent: [data.npcRole, data.npcPlace, data.species, data.npcAge, admin && ATTITUDES[secret.attitude][0]].filter(Boolean).join(' · ') }), data.appearance && make('p', { textContent: data.appearance }), make('p', { textContent: data.npcIntro || '아직 알려진 것이 없습니다.' }), admin && secret.notes && make('p', { className: 'secretNote', textContent: secret.notes })),
      make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', textContent: '닫기', onclick: () => byId('dialog').close() }), admin && make('button', { type: 'button', textContent: '고치기', onclick: () => openEditor(id) })));
  }
  // 인물의 정보를 정하는 창을 연다. id가 없으면 새 인물을 만든다
  function openEditor(id) {
    const npc = id ? store.state.characters.get(id) : null, data = npc?.data ?? { name: byId('npcQuickName').value.trim() }, secret = id ? secretOf(id) : { attitude: byId('npcQuickAttitude').value, notes: '' }, parts = splitNotes(secret.notes);
    const input = (key, value, placeholder = '') => make(TEXT_LIMITS[key] > 100 ? 'textarea' : 'input', { maxLength: TEXT_LIMITS[key], value: value || '', autocomplete: 'off', placeholder, ...(TEXT_LIMITS[key] > 100 && { rows: 2 }) });
    const controls = { name: input('name', data.name), npcRole: input('npcRole', data.npcRole, '예: 여관 주인, 의뢰인'), npcPlace: input('npcPlace', data.npcPlace, '예: 은빛 사슴 여관'), species: input('species', data.species, '예: 드워프'), npcAge: input('npcAge', data.npcAge, '예: 50대 남성'), appearance: input('appearance', data.appearance, '키, 머리색, 옷차림, 눈에 띄는 특징'), npcIntro: input('npcIntro', data.npcIntro, '플레이어가 알고 있는 이야기') };
    const notes = { voice: input('voice', parts.voice, '예: 말끝을 흐린다, 수염을 만진다'), goal: input('goal', parts.goal, '이 인물이 바라는 것'), secret: input('secret', parts.secret, '플레이어에게 숨긴 사실') };
    controls.name.id = 'npcName'; controls.name.required = true;
    const placeForm = placePicker(id ? store.npcPlaces(id) : byId('npcQuickHere').checked ? [store.placeKey(store.state.channelId)] : null);
    const attitude = make('select'), photo = make('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' }), hidden = make('input', { type: 'checkbox', checked: npc ? npc.is_hidden : byId('npcQuickHidden').checked }), submit = make('button', { textContent: id ? '저장' : '만들고 바로 말하기' });
    fillSelect(attitude, attitudeOptions(), secret.attitude);
    // 전투 수치: 견본을 고르면 칸이 채워지고, 직접 고칠 수도 있다
    const number = (key, label) => make('input', { inputMode: 'numeric', maxLength: 4, value: data[key] || '', ariaLabel: label, title: label, autocomplete: 'off' });
    const combatNumbers = Object.fromEntries([['ac', '방어도'], ['hpMax', '최대 HP'], ['initiative', '우선권']].map(([key, label]) => [key, number(key, label)]));
    const numbers = { ...combatNumbers }, blockForm = statBlock.editor(id ? blockOf(id) : {}); statBlock.load().catch(error => report('Npcs', error));
    const sample = sampleSelect(async monster => {
      if (!monster) return; try { await statBlock.load(); } catch (error) { report('Npcs', error); } const block = statBlock.find(monster.english); if (block) blockForm.fill(block);
      Object.assign(numbers.ac, { value: monster.ac }); numbers.hpMax.value = monster.hp; numbers.initiative.value = signed(monster.initiative);
    });
    const boxes = controlsOf => make('div', { className: 'npcNumbers' }, ...Object.values(controlsOf).map(control => field(control.title, control)));
    const combat = make('section', { className: 'makeGrid', id: 'npcCombat' }, make('div', {}, field('도감 수치 불러오기 (불러온 뒤 고칠 수 있음)', sample), boxes(combatNumbers)), make('p', { className: 'cap', textContent: '불러오면 아래의 기술, 특성, 행동까지 함께 채워집니다. 줄은 원하는 만큼 더할 수 있고, 키퍼에게만 보입니다.' }));
    let created = null, touched = false;
    const form = make('form', { id: 'npcEditor', onsubmit: async event => {
      event.preventDefault(); if (!controls.name.value.trim()) return;
      const wrong = Object.values(numbers).find(control => control.value.trim() && rules.toNumber(control.value) === null); if (wrong) { toast(`${wrong.title}은(는) 숫자로 적어 주세요`); wrong.focus(); return; }
      if (placeForm.isEmpty()) { toast('인물을 쓸 장을 하나 이상 골라 주세요'); return; }
      submit.disabled = true;
      try {
        const block = blockForm.read(), patch = { ...Object.fromEntries(Object.entries({ ...controls, ...numbers }).map(([key, control]) => [key, control.value.trim()])), speed: block.speed || '', ...sheetPatch(block), sceneIds: placeForm.read() };
        // 최대 HP가 바뀌면 현재 HP도 가득 채운다
        if (patch.hpMax !== (data.hpMax || '')) patch.hp = patch.hpMax; else delete patch.hp;
        const secretValues = { stat_block: block, attitude: attitude.value, notes: joinNotes(Object.fromEntries(Object.entries(notes).map(([key, control]) => [key, control.value.trim()]))) };
        // 사진만 실패해 다시 누른 경우 같은 인물을 또 만들지 않는다
        let saved = npc || created;
        if (!saved) saved = created = await create(Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== '')), hidden.checked, secretValues);
        else { saved.updated_at = await api.patchCharacter(saved.id, patch); saved.data = { ...saved.data, ...patch }; secrets.set(saved.id, await api.saveNpcSecret({ character_id: saved.id, ...secretValues })); if (hidden.checked !== saved.is_hidden) await TRPG.keeper.toggleHidden(saved.id); }
        if (photo.files[0]) saved.avatar_path = await api.saveAvatar(saved, photo.files[0]);
        byId('dialog').close(); TRPG.app.paint(); if (npc) toast('저장했습니다'); else { byId('npcQuick').reset(); byId('npcQuickAttitude').value = 'indifferent'; if (store.canUseNpc(saved.id)) TRPG.chat.speakAs(saved.id); else toast('인물을 만들었습니다. 정한 장에서 쓸 수 있습니다'); }
      } catch (error) { report('Npcs', error); submit.disabled = false; TRPG.app.paint(); }
    } }, make('h2', { textContent: id ? '등장인물 고치기' : '등장인물 만들기' }),
      make('h3', { textContent: '누구인가 (모두에게 보임)' }), make('div', { className: 'makeGrid' }, field('이름', controls.name), field('역할', controls.npcRole), field('장소', controls.npcPlace), field('종족', controls.species), field('나이, 성별', controls.npcAge), field('사진', photo), field('외모', controls.appearance), field('소개', controls.npcIntro)),
      make('h3', { textContent: '연기와 비밀 (키퍼만 보임)' }), make('div', { className: 'makeGrid' }, field('태도', attitude), field('말투와 버릇', notes.voice), field('목적', notes.goal), field('비밀', notes.secret)), make('label', { className: 'tick' }, hidden, make('span', { textContent: '정체 숨기기 ("알 수 없는 인물"로 보임)' })),
      make('h3', { textContent: '사용할 장 (키퍼만 보임)' }), placeForm.node, make('p', { className: 'cap', textContent: '정한 곳이 아니면 말하는 사람 목록과 전투에 나오지 않습니다. 장을 고르면 그 소장에서도 쓸 수 있습니다.' }),
      make('h3', { textContent: '전투 수치 (싸우지 않는 인물이면 비워 둬도 됨)' }), combat, blockForm.node,
      make('div', { className: 'actions' }, id && make('button', { type: 'button', className: 'plain danger', textContent: '삭제', onclick: () => remove(id) }), id && make('button', { type: 'button', className: 'plain', textContent: '전체 시트 열기', onclick: () => { byId('dialog').close(); TRPG.app.openSheet(id); } }), make('button', { type: 'button', className: 'plain', textContent: '취소', onclick: () => byId('dialog').close() }), submit));
    TRPG.dialogs.open(form); byId('dialog').classList.add('wide'); controls.name.focus();
    // 적던 내용이 Esc 한 번에 사라지지 않게 한다
    form.oninput = () => { touched = true; }; byId('dialog').oncancel = event => { if (touched) { event.preventDefault(); toast('적던 내용이 있습니다. 닫으려면 "취소"를 눌러 주세요'); } };
  }
  // 확인한 뒤 인물을 지운다. 그 인물이 한 말은 이름 없이 남는다
  async function remove(id) {
    const npc = store.state.characters.get(id);
    if (!await TRPG.dialogs.confirm(`${store.characterName(id)}을(를) 삭제할까요? 이미 한 말은 채팅에 남지만 이름과 사진은 사라집니다.`, '등장인물 삭제')) return;
    try { await api.deleteCharacter(npc); secrets.delete(id); TRPG.app.removeCharacter(id); toast('삭제했습니다'); } catch (error) { report('Npcs', error); }
  }

  return { build, load, reset, paint, showProfile, blockOf, saveBlock };
})();
