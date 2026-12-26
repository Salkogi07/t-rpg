'use strict';
// 상점 안: 채팅 자리에 물품 목록을 보여 주고, 도감은 오른쪽에 띄운다. 키퍼가 채팅에 알리면 참가자가 이곳으로 온다
TRPG.storefront = (() => {
  const { byId, make, fillSelect, segments, money, toast, report, remember } = TRPG.util, { store, rules, catalog, inventory, shop } = TRPG;
  // 알림 글의 형식. 지문은 키퍼만 쓸 수 있으므로 플레이어가 흉내 낼 수 없다
  const NOTICE_PREFIX = '[상점 열림] ', MOVE_LINE = '모두 상점으로 이동합니다.', VISIT_LINE = '아래 버튼을 누르면 상점으로 갑니다.', NOTICE_FRESH_MS = 60 * 1000, PAGE_SIZE = 60;
  const SORTS = { kind: ['분류순', shop.byKind], ...shop.SORTS }, filter = { category: 'all', group: 'all' };
  let shown = PAGE_SIZE, pickedId = null, side = 'buy';
  const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className });
  const current = () => store.state.shops.get(store.state.storeId) ?? null;

  // 화면의 틀을 만든다: 머리말, 물품을 넘겨 보는 가운데, 아래에 붙는 구매 막대
  function build() {
    const refresh = () => { shown = PAGE_SIZE; paintGoods(); }, sorter = make('select', { id: 'storeSort', ariaLabel: '정렬', onchange: event => { remember.set('storeSort', event.target.value); event.target.blur(); refresh(); } }); fillSelect(sorter, Object.entries(SORTS).map(([key, [name]]) => [key, name]), remember.get('storeSort', 'kind'));
    byId('storeView').append(make('div', { className: 'storeHead' }, make('div', { className: 'storeTitle' }, make('h2', { id: 'storeName' }), make('p', { id: 'storeNote', className: 'cap' })), make('div', { className: 'actions' }, make('button', { type: 'button', id: 'storeCodex', className: 'plain', textContent: '도감', onclick: () => shop.openCodex() }), make('button', { type: 'button', id: 'storeLeave', className: 'plain', onclick: () => TRPG.app.leaveStore() }))),
      make('div', { className: 'storeBar' }, make('div', { id: 'storeSide', className: 'segments', role: 'group', ariaLabel: '사기, 팔기, 환전' }), make('div', { id: 'storePurse' })),
      make('div', { id: 'storeScroll' }, make('div', { id: 'storeTools' }, make('div', { className: 'storeFind' }, make('input', { type: 'search', id: 'storeSearch', placeholder: '이 상점에서 찾기', ariaLabel: '상점 물품 찾기', maxLength: 60, oninput: refresh }), sorter), make('div', { id: 'storeFilters' })), make('div', { id: 'storeList' })), make('div', { id: 'storePicked' }));
    segments(byId('storeSide'), [['buy', '사기'], ['sell', '팔기'], ['exchange', '환전']], side, value => { side = value; paintGoods(); paintPicked(); byId('storeScroll').scrollTop = 0; });
  }
  // 상점 화면을 다시 그린다. 상점이 닫혔으면 채팅으로 돌려보낸다
  function paint() {
    if (!store.state.storeId) return; const open = current();
    if (!open || (!open.is_open && !store.isAdmin())) { TRPG.app.leaveStore(); toast('상점이 닫혔습니다. 채팅으로 돌아왔습니다'); return; }
    byId('storeName').textContent = open.name + (open.is_open ? '' : ' (닫힘)'); byId('storeNote').textContent = open.note || ''; paintNews();
    // 구매 수량을 적는 중이면 그대로 둔다
    if (byId('storePicked').contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') return;
    paintGoods(); paintPicked();
  }
  // 채팅에 새 글이 왔는지 돌아가기 버튼에 표시한다
  function paintNews() { if (store.state.storeId) byId('storeLeave').replaceChildren('채팅으로 돌아가기', TRPG.chat.isUnread(store.state.channelId) ? make('i', { className: 'dot', ariaLabel: '새 이야기', role: 'img' }) : ''); }
  // 가진 돈을 그린다. 키퍼는 사고팔 캐릭터를 고를 수 있다
  function paintPurse(hero) { byId('storePurse').replaceChildren(...(hero ? [store.isAdmin() ? shop.buyerSelect() : make('span', { textContent: store.characterName(hero.id) }), make('b', { className: 'coinText', textContent: inventory.purse(hero.data) })] : [])); byId('storeSide').hidden = !hero; if (!hero) side = 'buy'; }
  // 분류, 찾는 말, 정렬에 맞는 물품을 카드로 늘어놓는다
  function paintGoods() {
    const open = current(); if (!open) return; const hero = shop.buyer(), words = shop.splitWords(byId('storeSearch').value), affordable = !!hero && remember.get('shopAffordable', false), budget = hero ? rules.wealth(hero.data) : Infinity;
    paintPurse(hero); byId('storeTools').hidden = side !== 'buy'; if (side === 'exchange') { if (!byId('storeList').contains(document.activeElement) || !['INPUT', 'SELECT'].includes(document.activeElement.tagName)) byId('storeList').replaceChildren(...shop.exchangeForm(open, hero)); return; } if (side === 'sell') { byId('storeList').replaceChildren(...shop.sellList(open, hero)); return; }
    const all = shop.goodsIn(open.id).filter(goods => !goods.is_hidden), limit = make('input', { type: 'checkbox', checked: affordable, onchange: event => { remember.set('shopAffordable', event.target.checked); paintGoods(); } });
    const sort = byId('storeSort').value, inFilter = new Set(shop.applyFilter(all, filter)), { found, widened } = shop.searchList(all, goods => shop.matches(goods, words), goods => inFilter.has(goods) && (!affordable || goods.price <= budget), words.length > 0), list = found.sort((SORTS[sort] ?? SORTS.kind)[1]).slice(0, shown), draw = goods => goodsCard(goods, budget);
    byId('storeFilters').replaceChildren(shop.filterBar(all, filter, () => { shown = PAGE_SIZE; paintGoods(); byId('storeScroll').scrollTop = 0; }), hero ? make('label', { className: 'tick' }, limit, make('span', { textContent: '가진 돈으로 살 수 있는 것만' })) : '');
    byId('storeList').replaceChildren(widened ? shop.widenedNote() : '', ...(sort === 'kind' ? shop.sections(list, draw, 'goodsGrid') : [make('div', { className: 'goodsGrid' }, ...list.map(draw))]), found.length > shown ? button(`더 보기 (${found.length - shown}개 남음)`, () => { shown += PAGE_SIZE; paintGoods(); }, 'plain moreGoods') : '', found.length ? '' : make('div', { className: 'shopEmpty' }, make('p', { textContent: all.length ? '맞는 물품이 없습니다. 분류나 찾는 말을 바꿔 보세요.' : '아직 진열된 물품이 없습니다.' })));
  }
  // 물품 카드 하나. 이름과 가격을 먼저 보여 주고, 살 수 없으면 흐리게 표시한다
  function goodsCard(goods, budget) {
    const card = button('', () => pick(goods), 'goodsCard' + (goods.stock === 0 ? ' isSoldOut' : '')); card.dataset.id = goods.id; card.setAttribute('aria-pressed', goods.id === pickedId);
    card.append(make('b', { textContent: goods.name }), make('span', { className: 'goodsPrice' + (goods.price > budget ? ' tooCostly' : ''), textContent: money(goods.price) }), make('span', { className: 'goodsText', textContent: shop.detailOf(goods) }), goods.stock === null ? '' : make('span', { className: 'goodsStock' + (goods.stock ? '' : ' soldOut'), textContent: shop.stockText(goods) })); return card;
  }
  // 물품을 고르면 아래에 구매 막대를 열고, 오른쪽 도감에 같은 물품을 띄운다
  function pick(goods) { pickedId = goods.id; if (!TRPG.app.isNarrow() && catalog.find(goods.catalog_id)) shop.showItem(goods.catalog_id); paintPicked(); byId('storeList').querySelector(`[data-id="${goods.id}"]`)?.scrollIntoView({ block: 'nearest' }); }
  // 고른 카드를 표시하고 구매 막대를 그린다
  function paintPicked() {
    const open = current(), goods = store.state.shopItems.get(pickedId), valid = open && goods?.shop_id === open.id && side === 'buy'; if (!goods || goods.shop_id !== open?.id) pickedId = null;
    byId('storeList').querySelectorAll('.goodsCard').forEach(card => card.setAttribute('aria-pressed', card.dataset.id === pickedId)); byId('storePicked').replaceChildren(valid ? shop.buyBar(goods, shop.buyer(), () => { pickedId = null; paintPicked(); }) : '');
  }
  // 다른 상점에 들어갈 때 고른 것과 찾는 말을 비운다
  function enter(id, goodsId = null) { if (store.state.storeId !== id) { byId('storeSearch').value = ''; filter.category = filter.group = 'all'; shown = PAGE_SIZE; side = 'buy'; byId('storeSide').querySelector('[data-value=buy]').click(); } pickedId = goodsId; TRPG.app.enterStore(id); }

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
  function reset() { store.state.storeId = null; pickedId = null; byId('storeList').replaceChildren(); byId('storePicked').replaceChildren(); }

  return { build, paint, paintNews, enter, receive, noticeButton, noticeText, reset };
})();
