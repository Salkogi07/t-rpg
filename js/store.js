'use strict';
// 여러 화면이 함께 보는 현재 상태와 권한 판단
TRPG.store = (() => {
  const state = { userId: null, settings: null, profiles: new Map(), characters: new Map(), scenes: new Map(), rolls: [], encounter: null, dock: null, characterId: null, channelId: null };

  const role = () => state.profiles.get(state.userId)?.role ?? null;
  const isAdmin = () => role() === 'admin';
  // 아래 판단은 버튼 표시용이며 실제 차단은 데이터베이스 규칙이 담당한다
  const canEdit = id => isAdmin() || (role() === 'player' && !!state.characters.get(id) && state.characters.get(id).owner_id === state.userId);
  const canPost = channelId => {
    const scene = state.scenes.get(channelId);
    if (scene) return isAdmin() || (role() === 'player' && !scene.is_closed && scene.members.includes(state.userId));
    return channelId ? canEdit(channelId) : ['admin', 'player'].includes(role());
  };
  // 개인 이야기를 볼 수 있는지 확인한다 (담당자, 키퍼, 공개한 이야기)
  const canSeeStory = id => canEdit(id) || state.characters.get(id)?.story_open === true;
  // 채널 번호를 데이터베이스의 두 칸(캐릭터 채널, 장면)으로 나눈다
  const placeOf = channelId => state.scenes.has(channelId) ? { channel_id: null, scene_id: channelId } : { channel_id: channelId || null, scene_id: null };
  const channelOf = row => row.scene_id ?? row.channel_id ?? null;
  // 키퍼는 언제나, 플레이어는 자기 캐릭터가 없을 때 하나를 만들 수 있다
  const canCreateHero = () => isAdmin() || (role() === 'player' && !heroes().some(character => character.owner_id === state.userId));
  const isNpc = id => state.characters.get(id)?.kind === 'npc';
  const heroes = () => [...state.characters.values()].filter(character => character.kind !== 'npc');
  const npcs = () => [...state.characters.values()].filter(character => character.kind === 'npc');
  const myCharacters = () => [...state.characters.values()].filter(character => canEdit(character.id));
  const characterName = id => id ? state.characters.get(id)?.name || (state.characters.has(id) ? '이름 없는 캐릭터' : isAdmin() ? '삭제된 캐릭터' : '알 수 없는 인물') : '';
  const memberName = id => state.profiles.get(id)?.display_name || '알 수 없음';
  const channelName = id => state.scenes.get(id)?.name ?? (id ? characterName(id) + '의 개인 이야기' : '전체 이야기');

  // 캐릭터 사진 또는 이름 첫 글자를 보여 주는 동그란 표시를 만든다
  function avatar(characterId, fallback = '?') {
    const path = state.characters.get(characterId)?.avatar_path;
    const box = TRPG.util.make('span', { className: 'avatar' });
    if (path) box.append(TRPG.util.make('img', { src: TRPG.api.avatarUrl(path), alt: '', loading: 'lazy' }));
    else box.textContent = [...(characterId ? characterName(characterId) : fallback)][0] || '?';
    return box;
  }

  return { state, role, isAdmin, canEdit, canPost, canSeeStory, canCreateHero, placeOf, channelOf, isNpc, heroes, npcs, myCharacters, characterName, memberName, channelName, avatar };
})();
