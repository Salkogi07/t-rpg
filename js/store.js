'use strict';
// 여러 화면이 함께 보는 현재 상태와 권한 판단
TRPG.store = (() => {
  const state = { userId: null, settings: null, profiles: new Map(), characters: new Map(), scenes: new Map(), rolls: [], encounter: null, requests: [], npcStats: new Map(), notes: new Map(), shops: new Map(), shopItems: new Map(), maps: new Map(), dock: null, storeId: null, characterId: null, channelId: null };

  const role = () => state.profiles.get(state.userId)?.role ?? null;
  // 진행 권한이 있는 역할: 관리자(owner)는 키퍼(admin)의 일을 모두 할 수 있다
  const KEEPER_ROLES = ['owner', 'admin'], READER_ROLES = [...KEEPER_ROLES, 'player', 'viewer'];
  const isAdmin = () => KEEPER_ROLES.includes(role());
  const isReader = () => READER_ROLES.includes(role());
  // 소장은 자신이나 상위 장이 끝나면 끝난 것으로 본다
  const isSceneClosed = scene => scene.is_closed || !!state.scenes.get(scene.parent_id)?.is_closed;
  // 아래 판단은 버튼 표시용이며 실제 차단은 데이터베이스 규칙이 담당한다
  const canEdit = id => isAdmin() || (role() === 'player' && !!state.characters.get(id) && state.characters.get(id).owner_id === state.userId);
  const canPost = channelId => {
    const scene = state.scenes.get(channelId);
    if (scene) return isAdmin() || (role() === 'player' && !isSceneClosed(scene) && scene.members.includes(state.userId));
    return channelId ? canEdit(channelId) : isAdmin() || role() === 'player';
  };
  // 개인 이야기를 볼 수 있는지 확인한다 (담당자, 키퍼, 공개한 이야기)
  const canSeeStory = id => canEdit(id) || state.characters.get(id)?.story_open === true;
  // 채널 번호를 데이터베이스의 두 칸(캐릭터 채널, 장면)으로 나눈다
  const placeOf = channelId => state.scenes.has(channelId) ? { channel_id: null, scene_id: channelId } : { channel_id: channelId || null, scene_id: null };
  const channelOf = row => row.scene_id ?? row.channel_id ?? null;
  // 키퍼는 언제나, 플레이어는 자기 캐릭터가 없을 때 하나를 만들 수 있다
  const canCreateHero = () => isAdmin() || (role() === 'player' && !heroes().some(character => character.owner_id === state.userId));
  const isNpc = id => state.characters.get(id)?.kind === 'npc';
  // 키퍼가 받은 등장인물의 능력치를 공개 정보와 합친다. 플레이어는 받은 능력치가 없어 공개 정보만 남는다
  const withStats = (character, known = null) => character.kind === 'npc' && isAdmin() ? { ...character, data: { ...state.npcStats.get(character.id)?.data, ...known?.data, ...character.data } } : character;
  // 인물을 쓸 수 있는 곳. 정하지 않았거나 정한 장이 모두 지워졌으면 null(어디서나)이다. 이 값은 키퍼만 받는다
  const MAIN_STORY = 'main', placeKey = channelId => channelId ?? MAIN_STORY;
  function npcPlaces(id) { const chosen = state.characters.get(id)?.data.sceneIds, kept = (Array.isArray(chosen) ? chosen : []).filter(key => key === MAIN_STORY || state.scenes.has(key) || state.characters.has(key)); return kept.length ? kept : null; }
  // 이 이야기에서 인물을 쓸 수 있는지 확인한다. 장을 고르면 그 소장에서도 쓸 수 있다
  function canUseNpc(id, channelId = state.channelId) { const places = npcPlaces(id); return !places || places.includes(placeKey(channelId)) || places.includes(state.scenes.get(channelId)?.parent_id); }
  const placeName = key => channelName(key === MAIN_STORY ? null : key);
  const heroes = () => [...state.characters.values()].filter(character => character.kind !== 'npc');
  const npcs = () => [...state.characters.values()].filter(character => character.kind === 'npc');
  const myCharacters = () => [...state.characters.values()].filter(character => canEdit(character.id));
  // 이 이야기에 참가하는 플레이어 캐릭터. 장면이면 그 참가자의 캐릭터만, 아니면 담당자가 있는 모두
  const partyIn = channelId => heroes().filter(({ owner_id: owner }) => owner && (state.scenes.get(channelId)?.members.includes(owner) ?? true));
  const characterName = id => id ? state.characters.get(id)?.name || (state.characters.has(id) ? '이름 없는 캐릭터' : isAdmin() ? '삭제된 캐릭터' : '알 수 없는 인물') : '';
  // 관리자 계정은 키퍼에게 전달되지 않으므로, 찾을 수 없는 사람은 이름 대신 "알 수 없음"으로 보인다
  const memberName = id => state.profiles.get(id)?.display_name || '알 수 없음';
  // 소장은 "1장 / 지하실 탐사"처럼 상위 장 이름을 함께 적는다
  function sceneName(id) { const scene = state.scenes.get(id), parent = state.scenes.get(scene?.parent_id); return scene && (parent ? `${parent.name} / ${scene.name}` : scene.name); }
  const channelName = id => sceneName(id) ?? (id ? characterName(id) + '의 개인 이야기' : '전체 이야기');

  const avatarUrls = TRPG.signedUrls((path, seconds) => TRPG.api.avatarUrl(path, seconds));
  // 캐릭터 사진 또는 이름 첫 글자를 보여 주는 동그란 표시를 만든다
  function avatar(characterId, fallback = '?') {
    const path = state.characters.get(characterId)?.avatar_path;
    const box = TRPG.util.make('span', { className: 'avatar' });
    const showLetter = () => { box.textContent = [...(characterId ? characterName(characterId) : fallback)][0] || '?'; };
    if (!path) { showLetter(); return box; }
    // 비공개 사진이라 임시 주소를 받아서 보여 준다. 받지 못하면 이름 첫 글자를 보여 준다
    const image = TRPG.util.make('img', { alt: '', onerror: () => { avatarUrls.forget(path); showLetter(); } }), known = avatarUrls.known(path); box.append(image);
    if (known) image.src = known; else avatarUrls.get(path).then(url => { image.src = url; }, showLetter);
    return box;
  }

  return { isSceneClosed, partyIn, state, role, isAdmin, isReader, canEdit, canPost, canSeeStory, canCreateHero, placeOf, channelOf, isNpc, MAIN_STORY, placeKey, npcPlaces, canUseNpc, placeName, withStats, heroes, npcs, myCharacters, characterName, memberName, channelName, avatar };
})();
