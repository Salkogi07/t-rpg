'use strict';
// Supabase 호출을 한곳에 모은 파일. 다른 파일은 Supabase를 직접 부르지 않음
TRPG.api = (() => {
  const { supabaseUrl = '', supabaseKey = '' } = window.TRPG_CONFIG || {};
  const LOGIN_DOMAIN = 'trpg.local';
  // Supabase는 6자 미만을 받지 않으므로 앞에 고정 글자를 붙여 보낸다. supabase/functions/join 의 값과 같아야 한다
  const PASSWORD_PREFIX = 'trpg-';
  const AVATAR_BUCKET = 'avatars', AVATAR_SIZE = 512, AVATAR_INPUT_LIMIT = 20 * 1024 * 1024;
  const PHOTO_INPUT_LIMIT = 40 * 1024 * 1024;
  const MAP_BUCKET = 'maps', MAP_IMAGE = { types: /^image\/(png|jpeg|webp)$/, side: 3000, inputLimit: PHOTO_INPUT_LIMIT, uploadLimit: 8 * 1024 * 1024 };
  const CHAT_IMAGE_BUCKET = 'chat-images', CHAT_IMAGE = { types: /^image\/(png|jpeg|webp|gif)$/, side: 2000, inputLimit: PHOTO_INPUT_LIMIT, uploadLimit: 4 * 1024 * 1024 };
  let client = null;

  // 설정값을 검사하고, 잘못되었으면 이유를 돌려준다
  function configProblem() {
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(supabaseUrl) || !supabaseKey || supabaseKey.startsWith('YOUR_')) return 'missing';
    if (supabaseKey.startsWith('sb_secret_')) return 'secret';
    const payload = supabaseKey.split('.')[1];
    if (payload) {
      try { if (JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).role !== 'anon') return 'secret'; } catch { return 'missing'; }
    }
    return null;
  }

  // Supabase 연결 객체를 만든다
  function connect() { client = window.supabase.createClient(supabaseUrl.replace(/\/$/, ''), supabaseKey); }

  // 응답에 오류가 있으면 예외로 바꾸고, 없으면 데이터만 돌려준다
  async function unwrap(request) {
    const { data, error } = await request;
    if (error) throw error;
    return data;
  }

  const from = table => client.from(table);

  // 화면에 필요한 기본 데이터를 한 번에 읽는다
  async function loadAll() {
    // 로그인하지 않으면 서버가 아무것도 주지 않으므로 묻지 않는다
    if (!TRPG.store.state.userId) return { settings: null, profiles: [], characters: [], rolls: [], encounter: null, scenes: [], shops: { shops: [], items: [] }, maps: [], requests: [], npcStats: [], notes: [] };
    const [settings, profiles, characters, rolls, encounter, scenes, shops, maps, requests, npcStats, notes] = await Promise.all([
      unwrap(from('settings').select('*').maybeSingle()),
      unwrap(from('profiles').select('*').order('created_at')),
      unwrap(from('characters').select('*').order('created_at')),
      unwrap(from('dice_rolls').select('*').order('id', { ascending: false }).limit(30)),
      unwrap(from('encounter').select('*').maybeSingle()),
      loadScenes(), loadShops(), loadMaps(), loadRequests(), loadNpcStats(), unwrap(from('party_notes').select('*')),
    ]);
    return { settings, profiles, characters, rolls, encounter, scenes, shops, maps, requests, npcStats, notes };
  }
  const loadScenes = () => unwrap(from('scenes').select('*').order('created_at'));
  const loadMaps = () => unwrap(from('maps').select('*').order('created_at'));
  const loadRequests = () => unwrap(from('combat_requests').select('*').order('created_at'));
  // 등장인물의 HP와 능력치를 읽는다. 키퍼가 아니면 서버가 빈 목록을 준다
  const loadNpcStats = () => unwrap(from('npc_stats').select('*'));
  // 볼 수 있는 상점과 물품을 함께 읽는다. 닫힌 상점과 숨긴 물품은 서버가 보내지 않는다
  async function loadShops() { const [shops, items] = await Promise.all([unwrap(from('shops').select('*').order('created_at')), unwrap(from('shop_items').select('*').order('created_at'))]); return { shops, items }; }

  // 조회나 삭제를 한 채널(전체, 개인, 장면)로 좁힌다
  function within(query, channelId) {
    const { channel_id: channel, scene_id: scene } = TRPG.store.placeOf(channelId);
    if (scene) return query.eq('scene_id', scene);
    return channel ? query.eq('channel_id', channel) : query.is('channel_id', null).is('scene_id', null);
  }

  // 채널의 메시지나 주사위 기록을 cursor 이전부터 최신순으로 읽는다
  function loadHistory(table, channelId, cursor, limit) {
    let query = within(from(table).select('*'), channelId);
    if (cursor) query = query.lt('created_at', cursor);
    return unwrap(query.order('created_at', { ascending: false }).limit(limit));
  }

  // 표의 변경을 실시간으로 받는다
  function subscribe(onChange, onStatus) {
    const channel = client.channel('trpg-live');
    for (const table of ['settings', 'profiles', 'characters', 'messages', 'dice_rolls', 'encounter', 'scenes', 'live_revisions', 'npc_stats', 'party_notes'])
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, payload => onChange(table, payload));
    channel.subscribe(onStatus);
    return () => client.removeChannel(channel);
  }

  // 초대 코드를 확인하거나, 비밀번호까지 있으면 가입 또는 재설정을 마친다
  async function join(body) {
    const { data, error } = await client.functions.invoke('join', { body });
    if (!error) return data;
    const detail = await error.context?.json?.().catch(() => null);
    throw detail?.error ? { code: detail.error } : error;
  }

  // 사진을 가운데 기준 정사각형으로 줄인다. 다시 그리는 과정에서 위치 정보(EXIF)도 제거된다
  async function shrinkImage(file) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > AVATAR_INPUT_LIMIT) throw { code: '22023' };
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height), canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(AVATAR_SIZE, side);
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const encode = type => new Promise(resolve => canvas.toBlob(resolve, type, 0.86));
    const webp = await encode('image/webp');
    return webp?.type === 'image/webp' ? webp : encode('image/jpeg');
  }

  // 사진을 비율 그대로 줄이고 크기도 알려 준다. 다시 그리는 과정에서 위치 정보(EXIF)도 제거된다
  async function shrinkPhoto(file, { types, side, inputLimit, uploadLimit }) {
    if (!types.test(file.type) || file.size > inputLimit) throw { code: '22023' };
    const bitmap = await createImageBitmap(file), scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height)), canvas = document.createElement('canvas');
    const width = canvas.width = Math.max(1, Math.round(bitmap.width * scale)), height = canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d'); context.fillStyle = '#ffffff'; context.fillRect(0, 0, width, height); context.drawImage(bitmap, 0, 0, width, height); bitmap.close();
    const encode = (type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality));
    for (const quality of [0.86, 0.7, 0.5]) { let blob = await encode('image/webp', quality); if (blob?.type !== 'image/webp') blob = await encode('image/jpeg', quality); if (blob && blob.size <= uploadLimit) return { blob, width, height, extension: blob.type === 'image/webp' ? 'webp' : 'jpg' }; }
    throw { code: '22023' };
  }
  // 거래 안내를 올릴 곳. 지금 보고 있는 이야기다
  function noticePlace() { const place = TRPG.store.placeOf(TRPG.store.state.channelId); return { p_channel: place.channel_id, p_scene: place.scene_id }; }
  // 채팅 사진을 내 폴더에 올리고 경로를 돌려준다
  async function addChatImage(file) {
    const { blob, width, height, extension } = await shrinkPhoto(file, CHAT_IMAGE), path = `${TRPG.store.state.userId}/${crypto.randomUUID()}_${width}x${height}.${extension}`;
    await unwrap(client.storage.from(CHAT_IMAGE_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '3600' })); return path;
  }
  const removeChatImages = paths => unwrap(client.storage.from(CHAT_IMAGE_BUCKET).remove(paths));
  // 지운 글의 사진과, 어느 글에도 남아 있지 않은 사진을 저장소에서 지운다. 키퍼만 할 수 있다
  async function cleanChatImages(paths) { const unused = await unwrap(client.rpc('unused_chat_images')), all = [...new Set([...paths, ...(unused ?? [])])]; if (all.length) await removeChatImages(all); }
  // 지도 파일을 비공개 저장소에 올리고 기록을 남긴다. 기록에 실패하면 파일도 지운다
  async function addMap(file, values) {
    const { blob, extension } = await shrinkPhoto(file, MAP_IMAGE), path = `${crypto.randomUUID()}.${extension}`;
    await unwrap(client.storage.from(MAP_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '3600' }));
    try { return await unwrap(from('maps').insert({ ...values, path }).select('*').single()); } catch (error) { await client.storage.from(MAP_BUCKET).remove([path]); throw error; }
  }

  // 프로필 사진을 올리고 캐릭터에 연결한 뒤 이전 사진을 지운다
  async function saveAvatar(character, file) {
    let path = null;
    if (file) {
      const blob = await shrinkImage(file);
      path = `${character.id}/${crypto.randomUUID()}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`;
      await unwrap(client.storage.from(AVATAR_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000' }));
    }
    await unwrap(from('characters').update({ avatar_path: path }).eq('id', character.id).select('id').single());
    if (character.avatar_path) await client.storage.from(AVATAR_BUCKET).remove([character.avatar_path]);
    return path;
  }

  return {
    configProblem, connect, loadAll, loadHistory, subscribe, saveAvatar, join,
    avatarUrl: async (path, seconds) => (await unwrap(client.storage.from(AVATAR_BUCKET).createSignedUrl(path, seconds))).signedUrl,
    saveNote: (key, title, body, seen) => unwrap(client.rpc('save_party_note', { p_key: key, p_title: title, p_body: body, p_seen: seen })),
    createShareLink: (scene, showOoc, days) => unwrap(client.rpc('create_share_link', { p_scene: scene, p_show_ooc: showOoc, p_days: days })),
    loadShareLinks: () => unwrap(from('share_links').select('id, scene_id, show_ooc, created_at, expires_at').order('created_at')),
    deleteShareLink: id => unwrap(from('share_links').delete().eq('id', id).select('id').single()),
    onAuth: handler => client.auth.onAuthStateChange((event, session) => setTimeout(() => handler(event, session?.user ?? null))),
    signIn: (loginId, password) => unwrap(client.auth.signInWithPassword({ email: loginId.includes('@') ? loginId : `${loginId.toLowerCase()}@${LOGIN_DOMAIN}`, password: PASSWORD_PREFIX + password })),
    createInvite: (name, role, character) => unwrap(client.rpc('create_invite', { p_name: name, p_role: role, p_character: character })),
    createReset: target => unwrap(client.rpc('create_reset', { target })),
    loadInvites: () => unwrap(from('invites').select('id, display_name, role, reset_user, expires_at').is('used_at', null).order('created_at')),
    cancelInvite: id => unwrap(from('invites').delete().eq('id', id).select('id').single()),
    signOut: () => unwrap(client.auth.signOut({ scope: 'local' })),
    changePassword: password => unwrap(client.auth.updateUser({ password: PASSWORD_PREFIX + password })),
    renameMember: (id, name) => unwrap(from('profiles').update({ display_name: name }).eq('id', id).select('id').single()),
    setRole: (target, role) => unwrap(client.rpc('set_member_role', { target, new_role: role })),
    saveSettings: values => unwrap(from('settings').update(values).eq('id', true).select('id').single()),
    createCharacter: (data = {}, hidden = false, kind = 'pc', owner = null) => unwrap(from('characters').insert({ data, is_hidden: hidden, kind, owner_id: owner }).select('*').single()),
    createMyCharacter: data => unwrap(client.rpc('create_my_character', { p_data: data })),
    patchCharacter: (target, patch) => unwrap(client.rpc('patch_character', { target, patch })),
    assignCharacter: (target, owner) => unwrap(client.rpc('assign_character', { target, new_owner: owner })),
    setHidden: (target, hidden) => unwrap(client.rpc('set_character_hidden', { target, hidden })),
    setStoryOpen: (target, open) => unwrap(client.rpc('set_story_open', { target, open })),
    saveScene: (id, values) => unwrap((id ? from('scenes').update(values).eq('id', id) : from('scenes').insert(values)).select('*').single()),
    deleteScene: id => unwrap(from('scenes').delete().eq('id', id).select('id').single()),
    loadScenes, loadShops, loadMaps, loadRequests, addMap, addChatImage, removeChatImages, cleanChatImages, CHAT_IMAGE_INPUT_LIMIT: PHOTO_INPUT_LIMIT,
    chatImageUrl: async (path, seconds) => (await unwrap(client.storage.from(CHAT_IMAGE_BUCKET).createSignedUrl(path, seconds))).signedUrl,
    saveMap: (id, values) => unwrap(from('maps').update(values).eq('id', id).select('*').single()),
    // 기록을 먼저 지워 더 보이지 않게 한 뒤 파일을 지운다
    async deleteMap(map) { await unwrap(from('maps').delete().eq('id', map.id).select('id').single()); await client.storage.from(MAP_BUCKET).remove([map.path]); },
    mapUrl: async (path, seconds) => (await unwrap(client.storage.from(MAP_BUCKET).createSignedUrl(path, seconds))).signedUrl,
    saveShop: (id, values) => unwrap((id ? from('shops').update(values).eq('id', id) : from('shops').insert(values)).select('*').single()),
    deleteShop: id => unwrap(from('shops').delete().eq('id', id).select('id').single()),
    saveShopItem: (id, values) => unwrap((id ? from('shop_items').update(values).eq('id', id) : from('shop_items').insert(values)).select('*').single()),
    addShopItems: rows => unwrap(from('shop_items').insert(rows).select('id')),
    deleteShopItems: ids => unwrap(from('shop_items').delete().in('id', ids).select('id')),
    deleteShopItem: id => unwrap(from('shop_items').delete().eq('id', id).select('id').single()),
    buyItem: (item, character, quantity) => unwrap(client.rpc('buy_item_at', { p_item: item, p_character: character, p_quantity: quantity, ...noticePlace() })),
    exchangeCoins: (shop, character, from, to, count) => unwrap(client.rpc('exchange_coins', { p_shop: shop, p_character: character, p_from: from, p_to: to, p_count: count, ...noticePlace() })),
    sellItem: (shop, character, item, quantity) => unwrap(client.rpc('sell_item_at', { p_shop: shop, p_character: character, p_item: item, p_quantity: quantity, ...noticePlace() })),
    saveItem: (target, item) => unwrap(client.rpc('save_item', { target, item })),
    removeItem: (target, itemId) => unwrap(client.rpc('remove_item', { target, item_id: itemId })),
    requestJoin: target => unwrap(client.rpc('request_combat_join', { target })),
    cancelRequest: target => unwrap(from('combat_requests').delete().eq('character_id', target).select('character_id')),
    loadNpcSecrets: () => unwrap(from('npc_secrets').select('*')),
    saveNpcSecret: values => unwrap(from('npc_secrets').upsert(values).select('*').single()),
    loadKeeperRoom: () => unwrap(from('keeper_room').select('*').single()),
    saveNotes: notes => unwrap(from('keeper_room').update({ notes }).eq('id', true).select('id').single()),
    saveCombat: state => unwrap(client.rpc('save_combat', { state })),
    rollInitiatives: amount => unwrap(client.rpc('roll_initiatives', { amount })),
    // 사진 파일을 먼저 지운 뒤 캐릭터를 삭제한다
    async deleteCharacter(character) {
      if (character.avatar_path) await client.storage.from(AVATAR_BUCKET).remove([character.avatar_path]);
      return unwrap(from('characters').delete().eq('id', character.id).select('id').single());
    },
    sendMessage: message => unwrap(from('messages').insert(message).select('*').single()),
    editMessage: (id, body) => unwrap(from('messages').update({ body }).eq('id', id).select('*').single()),
    deleteMessage: id => unwrap(from('messages').delete().eq('id', id).select('id').single()),
    // 여러 글이나 채널 전체를 한 번에 지운다 (권한이 없는 글은 서버가 남겨 둔다)
    deleteMany: (table, ids) => unwrap(from(table).delete().in('id', ids).select('id')),
    clearChannel: async channelId => { for (const table of ['messages', 'dice_rolls']) await unwrap(within(from(table).delete(), channelId)); },
    rollDice: options => unwrap(client.rpc('roll_dice', options)),
    clearRolls: () => unwrap(from('dice_rolls').delete().gt('id', 0)),
  };
})();
