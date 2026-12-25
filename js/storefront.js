'use strict';
// 상점 안: 채팅 자리에 물품 목록을 보여 주고, 도감은 오른쪽에 띄운다. 키퍼가 채팅에 알리면 참가자가 이곳으로 온다
TRPG.storefront = (() => {
  const { byId, make, fillSelect, toast, report, remember } = TRPG.util, { store, rules, catalog, inventory, shop } = TRPG;
  // 알림 글의 형식. 지문은 키퍼만 쓸 수 있으므로 플레이어가 흉내 낼 수 없다
  const NOTICE_PREFIX = '[상점 열림] ', MOVE_LINE = '모두 상점으로 이동합니다.', VISIT_LINE = '아래 버튼을 누르면 상점으로 갑니다.', NOTICE_FRESH_MS = 60 * 1000, PAGE_SIZE = 40;
  let category = 'all', shown = PAGE_SIZE, pickedId = null;
  const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className });
  const current = () => store.state.shops.get(store.state.storeId) ?? null;

  // 화면의 틀을 만든다. 찾기 칸은 목록을 다시 그려도 그대로 남는다
  function build() {
    const refresh = () => { shown = PAGE_SIZE; paintGoods(); }, sorter = make('select', { id: 'storeSort', ariaLabel: '정렬', onchange: event => { remember.set('shopSort', event.target.value); refresh(); } }); fillSelect(sorter, Object.entries(shop.SORTS).map(([key, [name]]) => [key, name]), remember.get('shopSort', 'cheap'));
    byId('storeView').append(make('div', { className: 'storeHead' }, make('div', {}, make('h2', { id: 'storeName' }), make('p', { id: 'storeNote', className: 'cap' })), make('div', { className: 'actions' }, make('button', { type: 'button', id: 'storeCodex', className: 'plain', textContent: '도감 보기', onclick: () => shop.openCodex() }), make('button', { type: 'button', id: 'storeLeave', onclick: () => TRPG.app.leaveStore() }))),
      make('div', { className: 'storeBody' }, make('p', { id: 'storePurse' }), make('div', { id: 'storePicked' }), make('div', { className: 'storeFind' }, make('input', { type: 'search', id: 'storeSearch', placeholder: '이 상점에서 찾기', ariaLabel: '상점 물품 찾기', maxLength: 60, oninput: refresh }), sorter), make('div', { id: 'storeFilters' }), make('div', { id: 'storeList' }), make('div', { id: 'storeSell' })));
  }
  // 상점 화면을 다시 그린다. 상점이 닫혔으면 채팅으로 돌려보낸다
  function paint() {
    if (!store.state.storeId) return; const open = current();
    if (!open || (!open.is_open && !store.isAdmin())) { TRPG.app.leaveStore(); toast('상점이 닫혔습니다. 채팅으로 돌아왔습니다'); return; }
    byId('storeName').textContent = open.name; byId('storeNote').textContent = open.note || ''; paintNews();
    // 구매 수량을 적는 중이면 그대로 둔다
    if (byId('storePicked').contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') return;
    paintGoods(); paintPicked();
  }
  // 채팅에 새 글이 왔는지 돌아가기 버튼에 표시한다
  function paintNews() { if (store.state.storeId) byId('storeLeave').replaceChildren('채팅으로 돌아가기', TRPG.chat.isUnread(store.state.channelId) ? make('i', { className: 'dot', ariaLabel: '새 이야기', role: 'img' }) : ''); }
  // 물품 목록과 분류를 그린다
  function paintGoods() {
    const open = current(); if (!open) return; const hero = shop.buyer(), words = byId('storeSearch').value.trim().toLowerCase().split(/\s+/).filter(Boolean), affordable = !!hero && remember.get('shopAffordable', false);
    byId('storePurse').replaceChildren(...(hero ? [`${store.characterName(hero.id)}의 돈 `, make('b', { className: 'coinText', textContent: inventory.purse(hero.data) })] : []));
    const all = shop.goodsIn(open.id).filter(goods => !goods.is_hidden), kindOf = goods => catalog.find(goods.catalog_id)?.category ?? 'other', kinds = [...new Set(all.map(kindOf))]; if (!kinds.includes(category)) category = 'all';
    const chip = (key, name) => { const node = button(name, () => { category = key; shown = PAGE_SIZE; paintGoods(); }, 'chipPick'); node.setAttribute('aria-pressed', key === category); return node; }, limit = make('input', { type: 'checkbox', checked: affordable, onchange: event => { remember.set('shopAffordable', event.target.checked); paintGoods(); } });
    byId('storeFilters').replaceChildren(make('div', { className: 'chips' }, ...(kinds.length > 1 ? [chip('all', '전체'), ...kinds.map(kind => chip(kind, catalog.CATEGORIES[kind] ?? '그 밖'))] : []), hero && make('label', { className: 'tick' }, limit, make('span', { textContent: '이 돈으로 살 수 있는 것만' }))));
    const budget = hero ? rules.wealth(hero.data) : 0, sort = shop.SORTS[byId('storeSort').value] ?? shop.SORTS.cheap, found = all.filter(goods => (category === 'all' || kindOf(goods) === category) && (!affordable || goods.price <= budget) && shop.matches(goods, words)).sort(sort[1]);
    byId('storeList').replaceChildren(make('p', { className: 'cap', textContent: `${found.length}개` }), ...found.slice(0, shown).map(goods => shop.goodsRow(goods, goods.id === pickedId, () => pick(goods))), found.length > shown ? button('더 보기', () => { shown += PAGE_SIZE; paintGoods(); }) : '', found.length ? '' : make('p', { textContent: all.length ? '찾는 물품이 없습니다.' : '아직 진열된 물품이 없습니다.' }));
    byId('storeSell').replaceChildren(hero && shop.sellBox(open, hero) || '');
  }
  // 물품을 고르면 구매 칸을 위에 열고, 오른쪽 도감에 같은 물품을 띄운다
  function pick(goods) { pickedId = goods.id; if (!TRPG.app.isNarrow() && catalog.find(goods.catalog_id)) shop.showItem(goods.catalog_id); paintGoods(); paintPicked(); byId('storeView').scrollTop = 0; }
  // 고른 물품의 구매 칸을 그린다. 도감이 옆에 없는 좁은 화면에서는 설명도 함께 보여 준다
  function paintPicked() {
    const open = current(), goods = store.state.shopItems.get(pickedId), valid = open && goods?.shop_id === open.id; if (!valid) pickedId = null;
    byId('storePicked').replaceChildren(valid ? shop.buyCard(open, goods, shop.buyer(), TRPG.app.isNarrow() || !catalog.find(goods.catalog_id)) : make('p', { className: 'cap', textContent: '물품을 누르면 구매 칸이 열리고, 오른쪽 도감에 자세한 정보가 나옵니다.' }));
  }
  // 다른 상점에 들어갈 때 고른 것과 찾는 말을 비운다
  function enter(id, goodsId = null) { if (store.state.storeId !== id) { byId('storeSearch').value = ''; category = 'all'; shown = PAGE_SIZE; } pickedId = goodsId; TRPG.app.enterStore(id); }

  // ---------- 채팅 알림 ----------
  // 상점을 열었다는 글을 만든다. moving이면 받은 사람의 화면이 바로 상점으로 바뀐다
  const noticeText = (name, moving) => `${NOTICE_PREFIX}${name}\n${moving ? MOVE_LINE : VISIT_LINE}`;
  // 알림 글에서 상점 이름과 이동 여부를 읽는다
  function readNotice(row) { if (row.kind !== 'narration' || !row.body.startsWith(NOTICE_PREFIX)) return null; const [title, line] = row.body.slice(NOTICE_PREFIX.length).split('\n'); return { name: title.trim(), moving: line === MOVE_LINE }; }
  const openShopNamed = name => [...store.state.shops.values()].find(item => item.is_open && item.name.trim() === name) ?? null;
  // 알림 글 아래에 들어가는 버튼을 붙인다. 이미 닫힌 상점이면 닫혔다고 적는다
  function noticeButton(row) { const notice = readNotice(row); if (!notice) return null; const target = openShopNamed(notice.name); return target ? button('상점으로 가기', () => enter(target.id), 'gold') : make('small', { className: 'cap', textContent: '지금은 닫힌 상점입니다' }); }
  // 글을 쓰거나 창을 열어 둔 사람은 옮기지 않는다
  const isBusy = () => !!byId('messageBody').value.trim() || byId('dialog').open || (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName) && document.activeElement.id !== 'messageBody');
  // 실시간으로 받은 알림이면 상점으로 옮긴다. 보고 있는 이야기에 올라온 방금 전 글만 따른다
  async function receive(row) {
    const notice = readNotice(row); if (!notice?.moving || store.isAdmin() || row.author_id === store.state.userId || store.channelOf(row) !== (store.state.channelId ?? null) || Date.now() - Date.parse(row.created_at) > NOTICE_FRESH_MS) return;
    try { await shop.reload(); const target = openShopNamed(notice.name); if (!target || store.state.storeId === target.id) return; if (isBusy()) { toast(`${target.name}이(가) 열렸습니다. 채팅의 "상점으로 가기"를 눌러 주세요`); TRPG.app.paint(); return; } enter(target.id); toast(`${target.name}(으)로 이동했습니다`); } catch (error) { report('Storefront', error); }
  }
  // 로그인한 사람이 바뀌면 상점에서 나온다
  function reset() { store.state.storeId = null; pickedId = null; byId('storeList').replaceChildren(); byId('storePicked').replaceChildren(); byId('storeSell').replaceChildren(); }

  return { build, paint, paintNews, enter, receive, noticeButton, noticeText, reset };
})();
