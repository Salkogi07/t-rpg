'use strict';
// 상점과 아이템 도감: 플레이어는 찾아보고 사고팔며, 키퍼는 상점을 꾸민다
TRPG.shop = (() => {
  const { byId, make, fillSelect, segments, money, priceField, pounds, report, toast, remember } = TRPG.util, { store, api, rules, catalog, inventory } = TRPG;
  const PAGE_SIZE = 40, SHOP_NAME_LIMIT = 60, GOLD = 100, STOCK_LIMIT = 9999, PRICE_PRESETS = [20, 200, 2000], SORTS = { name: ['이름순', (a, b) => a.name.localeCompare(b.name, 'ko')], cheap: ['가격 낮은 순', (a, b) => a.price - b.price], costly: ['가격 높은 순', (a, b) => b.price - a.price], light: ['가벼운 순', (a, b) => a.weight - b.weight] };
  let mode = 'codex', category = 'all', group = 'all', shown = PAGE_SIZE, pickedItem = null, shopId = null, buyerId = null, manageFilter = { category: 'all', group: 'all' };
  const button = (text, onclick, className = '') => make('button', { type: 'button', textContent: text, onclick, className });
  const weightText = weight => weight ? pounds(weight) : '무게 없음';
  // 물품 정보를 한 줄로 줄인다
  const summary = item => [...(item.category === 'weapon' ? [item.damage, item.properties, item.mastery && '숙달: ' + item.mastery] : item.category === 'armor' ? [`방어도 ${item.armorClass}`, item.strength && `근력 ${item.strength}`, item.terms.includes('은신 불리') && '은신 불리'] : item.facts.map(([name, value]) => `${name}: ${value}`)), item.text].filter(Boolean).join(' · ');
  // 사고팔 캐릭터. 플레이어는 자기 캐릭터, 키퍼는 고른 캐릭터
  const buyer = () => store.isAdmin() ? store.state.characters.get(buyerId) ?? store.heroes()[0] ?? null : store.role() === 'player' ? store.heroes().find(({ id }) => store.canEdit(id)) ?? null : null;
  // 키퍼가 사고팔 캐릭터를 고르는 칸. 상점 안과 도감이 같은 선택을 쓴다
  function buyerSelect() { const select = make('select', { ariaLabel: '사고팔 캐릭터', onchange: () => { buyerId = select.value; select.blur(); paint(); TRPG.storefront.paint(); } }); fillSelect(select, store.heroes().map(({ id }) => [id, store.characterName(id)]), buyer()?.id ?? ''); return select; }

  // 화면의 틀을 만든다
  function build() {
    const refresh = () => { shown = PAGE_SIZE; paintBody(); };
    byId('shopView').append(make('div', { className: 'shopTop' }, make('div', { id: 'shopMode', className: 'segments', role: 'group', ariaLabel: '상점 화면 나누기' }), make('input', { type: 'search', id: 'shopSearch', ariaLabel: '물품 찾기', oninput: refresh })),
      make('p', { id: 'shopPurse' }), make('div', { id: 'shopFilters' }), make('div', { className: 'shopBody' }, make('div', { id: 'shopList' }), make('aside', { id: 'shopDetail', ariaLabel: '물품 정보' })));
    segments(byId('shopMode'), [['codex', '아이템 도감'], ['shops', '상점 관리']], mode, value => { mode = value; byId('shopSearch').value = ''; pickedItem = null; refresh(); });
  }
  // 상점 화면을 다시 그린다. 입력 중이면 그대로 둔다
  function paint() {
    if (store.state.dock !== 'shop') return;
    // 상점 관리는 키퍼만 본다. 플레이어에게는 도감과 열린 상점으로 가는 버튼만 보인다
    byId('shopMode').hidden = !store.isAdmin(); if (!store.isAdmin()) mode = 'codex';
    const active = document.activeElement; if (byId('shopView').contains(active) && ['SELECT', 'INPUT', 'TEXTAREA'].includes(active.tagName) && active.type !== 'checkbox' && active.id !== 'shopSearch') return;
    paintBody();
  }
  function paintBody() {
    const hero = buyer(), managing = mode === 'shops'; byId('shopView').classList.toggle('managing', managing); byId('dockTitle').textContent = managing ? '상점 관리' : '아이템 도감';
    byId('shopPurse').replaceChildren(...(hero && !managing ? [store.isAdmin() ? buyerSelect() : `${store.characterName(hero.id)}의 돈`, make('b', { className: 'coinText', textContent: inventory.purse(hero.data) })] : []));
    // 도감에서는 언제나 찾을 수 있고, 관리 화면에서는 상점이 하나라도 있을 때만 찾는다
    byId('shopSearch').hidden = managing && !store.state.shops.size;
    byId('shopSearch').placeholder = mode === 'codex' ? '이름, 영어, 속성, 효과로 찾기 (예: 투척, 은신 불리, rope)' : '이 상점에서 찾기';
    if (mode === 'codex') paintCodex(hero); else paintShop();
  }
  // 찾는 말을 낱말로 나눈다. 원서처럼 "Lantern, Hooded"로 적거나 둥근 따옴표를 써도 찾아지게 한다
  const splitWords = text => text.toLowerCase().replaceAll('’', "'").split(/[\s,()]+/).filter(Boolean);
  // 찾는 말과 고른 조건에 맞는 것을 고른다. 조건 때문에 하나도 안 나오면 조건을 빼고 찾은 것을 보여 준다
  function searchList(list, isWanted, isInFilter, isSearching) {
    const wanted = list.filter(isWanted), inFilter = wanted.filter(isInFilter), widened = isSearching && !inFilter.length && wanted.length > 0;
    return { found: widened ? wanted : inFilter, widened };
  }
  const widenedNote = () => make('p', { className: 'widenedNote', textContent: '고른 분류나 돈 조건에는 없어서 전체에서 찾았습니다.' });
  const words = () => splitWords(byId('shopSearch').value);
  const chips = (options, now, onPick) => make('div', { className: 'chips' }, ...options.map(([key, name]) => { const chip = button(name, () => onPick(key), 'chipPick'); chip.setAttribute('aria-pressed', key === now); return chip; }));

  // ---------- 아이템 도감 ----------
  // 분류, 정렬, 찾는 말에 맞는 물품을 보여 준다
  function paintCodex(hero) {
    const sort = remember.get('shopSort', 'cheap'), affordable = !!hero && remember.get('shopAffordable', false), sorter = make('select', { ariaLabel: '정렬', onchange: event => { remember.set('shopSort', event.target.value); event.target.blur(); paintBody(); } }), limit = make('input', { type: 'checkbox', checked: affordable, onchange: event => { remember.set('shopAffordable', event.target.checked); paintBody(); } });
    fillSelect(sorter, Object.entries(SORTS).map(([key, [name]]) => [key, name]), sort);
    const groups = [...new Set(catalog.list.filter(item => item.category === category).map(item => item.group))];
    byId('shopFilters').replaceChildren(doors(), chips([['all', '전체'], ...Object.entries(catalog.CATEGORIES)], category, key => { category = key; group = 'all'; shown = PAGE_SIZE; paintBody(); }), groups.length > 1 && chips([['all', '모두'], ...groups.map(key => [key, catalog.GROUPS[key]])], group, key => { group = key; shown = PAGE_SIZE; paintBody(); }) || '', make('div', { className: 'chips' }, sorter, hero && make('label', { className: 'tick' }, limit, make('span', { textContent: '이 돈으로 살 수 있는 것만' })) || ''));
    const query = words(), budget = hero ? rules.wealth(hero.data) : 0, { found, widened } = searchList(catalog.list, item => query.every(word => item.search.includes(word)), item => (category === 'all' || item.category === category) && (group === 'all' || item.group === group) && (!affordable || item.price <= budget), query.length > 0);
    found.sort((SORTS[sort] || SORTS.cheap)[1]);
    byId('shopList').replaceChildren(make('p', { className: 'cap', textContent: `${found.length}개` }), widened ? widenedNote() : '', ...found.slice(0, shown).map(item => itemRow(item.name, item.english, summary(item), item.price, item.weight, item.id === pickedItem, () => { pickedItem = item.id; paintBody(); showDetail(); })), ...(found.length > shown ? [button('더 보기', () => { shown += PAGE_SIZE; paintBody(); }, 'plain')] : []), ...(found.length ? [] : [make('p', { textContent: '찾는 물품이 없습니다. 다른 낱말로 찾아 보세요.' })]));
    const item = catalog.find(pickedItem); byId('shopDetail').replaceChildren(item ? itemCard(item, hero) : make('p', { className: 'cap', textContent: '물품을 누르면 자세한 정보가 여기에 나옵니다.' }));
  }
  // 플레이어에게 상점이 열렸는지 알려 준다. 열린 상점이 있으면 들어가는 버튼을 붙인다
  function doors() {
    if (store.isAdmin()) return ''; const open = [...store.state.shops.values()].filter(shop => shop.is_open), inside = store.state.storeId;
    if (!open.length) return make('p', { className: 'shopDoor', textContent: '상점은 지금 닫혀 있습니다. 키퍼가 열면 들어갈 수 있고, 아이템 정보는 언제든 볼 수 있습니다.' });
    // 좁은 화면에서는 상점과 도감이 번갈아 나오므로 돌아가는 버튼을 붙인다
    if (inside) return TRPG.app.isNarrow() ? make('div', { className: 'shopDoor' }, button('상점으로 돌아가기', () => TRPG.app.openDock(null), 'gold')) : '';
    return make('div', { className: 'shopDoor' }, make('span', { textContent: '열린 상점' }), ...open.map(shop => button(`${shop.name} 들어가기`, () => TRPG.storefront.enter(shop.id), 'gold')));
  }
  // 목록 한 줄을 만든다. 줄 전체를 눌러 고를 수 있다
  function itemRow(name, english, text, price, weight, selected, onPick, extra = null) {
    const row = button('', onPick, 'goodsRow'); row.setAttribute('aria-pressed', selected);
    row.append(make('span', { className: 'goodsName' }, make('b', { textContent: name }), english && make('small', { textContent: english }) || '', make('span', { textContent: text })), make('span', { className: 'goodsPrice', textContent: money(price) }), make('span', { className: 'goodsWeight', textContent: weightText(weight) }), ''); if (extra) row.firstChild.append(extra); return row;
  }
  // 좁은 화면에서는 고른 물품의 정보가 보이도록 옮긴다
  function showDetail() { const box = byId('shopDetail'); if (box.getBoundingClientRect().top > innerHeight * 0.7) box.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  // 물품 정보 카드를 만든다. 용어를 누르면 설명이 펼쳐진다
  function itemCard(item, hero = null, owned = false) {
    const help = make('p', { className: 'termHelp', hidden: true }), fact = ([name, value]) => make('div', {}, make('span', { textContent: name }), make('b', { textContent: value }));
    const term = name => button(name, () => { const same = !help.hidden && help.dataset.term === name; help.hidden = same; help.dataset.term = name; help.replaceChildren(make('b', { textContent: name }), ' ' + catalog.TERMS[name]); }, 'term');
    const sellers = [...store.state.shopItems.values()].filter(goods => goods.catalog_id === item.id && !goods.is_hidden && store.state.shops.get(goods.shop_id)?.is_open);
    return make('article', { className: 'itemCard' }, make('h2', { textContent: item.name }), make('p', { className: 'cap', textContent: [item.english, item.families[0], catalog.CATEGORIES[item.category], catalog.GROUPS[item.group], item.aliases.length && `다른 이름: ${item.aliases.join(', ')}`].filter(Boolean).join(' · ') }), make('div', { className: 'factGrid' }, ...[...item.facts, ['값', money(item.price)], ...(item.category === 'service' ? [] : [['무게', weightText(item.weight)]])].map(fact)),
      item.terms.length > 0 && make('div', { className: 'terms' }, ...item.terms.map(term)), help, item.text && make('p', { textContent: item.text }), hero && fitNote(hero, item), sellers.length > 0 && make('p', { className: 'sellerRow' }, '지금 파는 곳', ...sellers.map(goods => button(store.state.shops.get(goods.shop_id).name, () => openGoods(goods), 'plain'))),
      make('div', { className: 'actions' }, button('채팅에 올리기', () => TRPG.chat.share(`[물품] ${item.name} (${money(item.price)}, ${weightText(item.weight)})\n${summary(item)}`), 'plain'), hero && !owned && item.category !== 'service' && button('내 장비에 적기', () => inventory.edit(hero.id, null, { name: item.name, quantity: 1, weight: item.weight, price: item.price, equipped: false, note: summary(item).slice(0, 1000), catalogId: item.id }), 'plain'), store.isAdmin() && item.category !== 'service' && button('상점에 넣기', () => editGoods(null, item), 'gold')));
  }
  // 이 캐릭터가 물품을 제대로 쓸 수 있는지 시트의 내용으로 알려 준다
  function fitNote(hero, item) {
    if (!['weapon', 'armor', 'tool'].includes(item.category)) return null;
    const known = inventory.trained(hero.data, item), strength = rules.toNumber(hero.data.str), weak = item.strength > 0 && (strength === null ? null : strength < item.strength);
    return make('p', { className: known && !weak ? 'okText' : 'warnText', textContent: `${store.characterName(hero.id)}: ${[known ? '숙련됨' : known === false ? '훈련받지 않음' : '숙련 확인 필요', item.strength > 0 && (weak === null ? '근력 확인 필요' : weak ? `근력 부족 (이동 속도 -10피트)` : '필요 근력 충족')].filter(Boolean).join(', ')}` });
  }

  // ---------- 상점 관리와 거래 ----------
  const goodsIn = id => [...store.state.shopItems.values()].filter(goods => goods.shop_id === id);
  const matches = (goods, query) => { const text = [goods.name, goods.details, catalog.find(goods.catalog_id)?.search].join(' ').toLowerCase(); return query.every(word => text.includes(word)); };
  // ---------- 분류 ----------
  // 도감에 없는 물품은 "그 밖"으로 묶는다
  const kindOf = goods => catalog.find(goods.catalog_id)?.category ?? 'other', groupOf = goods => catalog.find(goods.catalog_id)?.group ?? 'other';
  const kindName = key => catalog.CATEGORIES[key] ?? '그 밖', groupName = key => catalog.GROUPS[key] ?? '그 밖';
  const order = (keys, key) => { const index = keys.indexOf(key); return index < 0 ? keys.length : index; }, KIND_ORDER = Object.keys(catalog.CATEGORIES), GROUP_ORDER = Object.keys(catalog.GROUPS);
  // 큰 분류, 작은 분류, 가격 순으로 늘어놓는다
  const byKind = (a, b) => order(KIND_ORDER, kindOf(a)) - order(KIND_ORDER, kindOf(b)) || order(GROUP_ORDER, groupOf(a)) - order(GROUP_ORDER, groupOf(b)) || a.price - b.price;
  // 고른 분류에 맞는 물품만 남긴다. 없어진 분류를 고르고 있었으면 전체로 되돌린다
  function applyFilter(list, filter) {
    if (filter.category !== 'all' && !list.some(goods => kindOf(goods) === filter.category)) filter.category = filter.group = 'all';
    if (filter.group !== 'all' && !list.some(goods => kindOf(goods) === filter.category && groupOf(goods) === filter.group)) filter.group = 'all';
    return list.filter(goods => (filter.category === 'all' || kindOf(goods) === filter.category) && (filter.group === 'all' || groupOf(goods) === filter.group));
  }
  // 큰 분류 탭과 작은 분류 버튼을 만든다. 분류마다 물품 수를 함께 적는다
  function filterBar(list, filter, onChange) {
    const tab = (key, name, count, active, onclick, className) => { const node = button('', onclick, className); node.append(name, make('small', { textContent: count })); node.setAttribute('aria-pressed', active); return node; };
    const kinds = [...new Set(list.map(kindOf))].sort((a, b) => order(KIND_ORDER, a) - order(KIND_ORDER, b)), inside = list.filter(goods => kindOf(goods) === filter.category), groups = [...new Set(inside.map(groupOf))].sort((a, b) => order(GROUP_ORDER, a) - order(GROUP_ORDER, b));
    const pick = (category, group = 'all') => () => { Object.assign(filter, { category, group }); onChange(); };
    return make('div', { className: 'goodsFilter' }, make('div', { className: 'kindTabs', role: 'group', ariaLabel: '분류' }, tab('all', '전체', list.length, filter.category === 'all', pick('all'), 'kindTab'), ...kinds.map(key => tab(key, kindName(key), list.filter(goods => kindOf(goods) === key).length, filter.category === key, pick(key), 'kindTab'))),
      groups.length > 1 && make('div', { className: 'chips', role: 'group', ariaLabel: kindName(filter.category) + ' 안의 분류' }, tab('all', '모두', inside.length, filter.group === 'all', pick(filter.category), 'chipPick'), ...groups.map(key => tab(key, groupName(key), inside.filter(goods => groupOf(goods) === key).length, filter.group === key, pick(filter.category, key), 'chipPick'))));
  }
  // 이어진 물품을 작은 분류 제목 아래로 묶는다. byKind로 늘어놓은 목록에 쓴다
  function sections(list, draw, className) {
    const blocks = []; let last = null;
    for (const goods of list) { const key = kindOf(goods) + groupOf(goods); if (key !== last) { blocks.push(make('h3', { className: 'goodsTitle', textContent: groupName(groupOf(goods)) }), make('div', { className })); last = key; } blocks.at(-1).append(draw(goods)); }
    return blocks;
  }
  const stockText = goods => goods.stock === null ? '재고 충분' : goods.stock ? `재고 ${goods.stock}개` : '품절';
  const detailOf = goods => goods.details || (catalog.find(goods.catalog_id) ? summary(catalog.find(goods.catalog_id)) : '');

  // 키퍼가 고른 상점의 상태와 물품을 보여 준다. 닫힌 상점과 숨긴 물품도 보인다. 물품을 누르면 바로 고친다
  function paintShop() {
    const shops = [...store.state.shops.values()]; if (!store.state.shops.has(shopId)) shopId = shops[0]?.id ?? null;
    const shop = store.state.shops.get(shopId); byId('shopDetail').replaceChildren();
    if (!shop) { byId('shopFilters').replaceChildren(); byId('shopList').replaceChildren(make('div', { className: 'shopEmpty' }, make('b', { textContent: '아직 상점이 없습니다' }), make('p', { textContent: '만든 상점은 열기 전까지 플레이어에게 보이지 않습니다.' }), button('상점 만들기', () => editShop(null), 'gold'))); return; }
    const all = goodsIn(shop.id), refresh = () => { shown = PAGE_SIZE; paintBody(); }, inFilter = new Set(applyFilter(all, manageFilter)), { found, widened } = searchList(all, goods => matches(goods, words()), goods => inFilter.has(goods), words().length > 0); found.sort(byKind);
    byId('shopFilters').replaceChildren(make('div', { className: 'shopPick' }, chips(shops.map(({ id, name }) => [id, name]), shopId, key => { shopId = key; refresh(); }), button('새 상점', () => editShop(null), 'plain')),
      make('section', { className: 'shopCard' + (shop.is_open ? ' isOpen' : '') }, make('div', { className: 'shopState' }, make('h2', { textContent: shop.name }), make('span', { className: 'stateBadge', textContent: shop.is_open ? '열림' : '닫힘' }), make('p', { className: 'cap', textContent: [`물품 ${all.length}개`, `팔 때 정가의 ${shop.sell_percent}%`, shop.note].filter(Boolean).join(' · ') })),
        make('div', { className: 'actions' }, button(shop.is_open ? '채팅에 다시 알리기' : '상점 열고 채팅에 알리기', () => announce(shop), 'gold'), shop.is_open && button('상점 닫기', () => changeShop(shop, { is_open: false }), 'plain'), button(shop.is_open ? '들어가기' : '미리 보기', () => TRPG.storefront.enter(shop.id), 'plain'), button('설정', () => editShop(shop), 'plain'))),
      make('div', { className: 'shopStock' }, make('h3', { textContent: '진열한 물품' }), make('div', { className: 'actions' }, button('하나 추가', () => editGoods(null), 'plain'), button('가격으로 한 번에 담기', () => fillByPrice(shop), 'plain'))), all.length ? filterBar(all, manageFilter, refresh) : '');
    byId('shopList').replaceChildren(widened ? widenedNote() : '', ...sections(found.slice(0, shown), stockRow, 'stockRows'), found.length > shown ? button('더 보기', () => { shown += PAGE_SIZE; paintBody(); }, 'plain') : '', found.length ? '' : make('div', { className: 'shopEmpty' }, make('p', { textContent: all.length ? '찾는 물품이 없습니다.' : '아직 물품이 없습니다. 하나씩 넣거나, 가격을 정해 한 번에 담아 주세요.' })));
  }
  // 관리 목록의 한 줄: 이름, 재고, 가격
  function stockRow(goods) { const row = button('', () => editGoods(goods), 'stockRow' + (goods.is_hidden ? ' isHidden' : '')); row.title = '눌러서 고치기'; row.append(make('b', { textContent: goods.name }), make('span', { className: goods.stock === 0 ? 'soldOut' : '', textContent: goods.is_hidden ? '숨김' : stockText(goods) }), make('span', { className: 'goodsPrice', textContent: money(goods.price) })); return row; }

  // ---------- 사고팔기 ----------
  // 고른 물품을 사는 막대. 수량을 바꾸면 남는 돈과 무게를 미리 보여 준다. 실제 계산은 서버가 한다
  function buyBar(goods, hero, onClose) {
    const item = catalog.find(goods.catalog_id), count = make('input', { inputMode: 'numeric', maxLength: 3, value: '1', ariaLabel: '수량', oninput: preview }), submit = button('구매', purchase, 'gold'), after = make('p', { className: 'buyAfter' }), toSheet = make('input', { type: 'checkbox', checked: true });
    const step = (text, label, amount) => { const node = button(text, () => { count.value = Math.max(1, Math.min(999, (rules.toNumber(count.value) ?? 1) + amount)); preview(); }, 'plain'); node.ariaLabel = label; return node; };
    // 돈, 재고, 무게를 확인해 버튼과 안내를 바꾼다
    function preview() {
      const quantity = rules.toNumber(count.value) ?? 0, cost = goods.price * quantity, left = rules.wealth(hero.data) - cost, load = rules.carry(hero.data), total = load.total + Number(goods.weight) * quantity, heavy = load.limit !== null && total > load.limit, short = goods.stock !== null && quantity > goods.stock;
      submit.disabled = quantity < 1 || left < 0 || short; submit.textContent = left < 0 ? '돈 부족' : short ? goods.stock ? '재고 부족' : '품절' : `${money(cost)} 구매`;
      after.replaceChildren(make('span', {}, '남는 돈 ', make('b', { className: left < 0 ? 'warnText' : 'coinText', textContent: left < 0 ? '부족함' : inventory.purse(rules.payCoins(hero.data, cost) || {}) })), make('span', {}, '무게 ', make('b', { className: heavy ? 'warnText' : '', textContent: `${rules.toNumber(total.toFixed(1)) ?? total.toFixed(1)}${load.limit === null ? '파운드' : ` / ${load.limit}파운드`}${heavy ? ' (한도 넘음)' : ''}` })));
    }
    // 저장 중인 시트 내용을 먼저 보낸 뒤 산다
    async function purchase() {
      submit.disabled = true;
      try { await TRPG.sheet.flush(hero.id); const quantity = rules.toNumber(count.value); inventory.accept(await api.buyItem(goods.id, hero.id, quantity)); toast(`${goods.name} ${quantity}개를 샀습니다`); if (item?.category === 'weapon' && toSheet.checked) await inventory.addWeapon(hero.id, item.id, goods.name); document.activeElement?.blur(); await reload(); TRPG.storefront.paint(); } catch (error) { report('Shop', error); preview(); }
    }
    if (hero) preview();
    return make('div', { className: 'buyBar' }, make('div', { className: 'buyInfo' }, make('b', { textContent: goods.name }), make('span', { className: 'cap', textContent: `개당 ${money(goods.price)} · ${weightText(Number(goods.weight))} · ${stockText(goods)}` }), make('p', { className: 'buyDetail', textContent: detailOf(goods) || '설명이 없습니다.' })), make('button', { type: 'button', className: 'plain buyClose', textContent: '닫기', onclick: onClose }),
      hero ? make('div', { className: 'buyAct' }, make('div', { className: 'stepper' }, step('−', '하나 줄이기', -1), count, step('+', '하나 늘리기', 1)), after, item?.category === 'weapon' && make('label', { className: 'tick' }, toSheet, make('span', { textContent: '무기 칸에도 넣기' })), submit) : make('p', { className: 'cap', textContent: '사려면 캐릭터가 있는 플레이어로 로그인해 주세요.' }));
  }
  // 가진 물품을 파는 목록을 만든다
  function sellList(shop, hero) {
    const items = rules.itemsOf(hero.data).filter(item => item.price > 0); if (!items.length) return [make('div', { className: 'shopEmpty' }, make('p', { textContent: '팔 수 있는 물품이 없습니다. 값이 적힌 장비만 팔 수 있습니다.' }))];
    return [make('p', { className: 'cap', textContent: `이 상점은 정가의 ${shop.sell_percent}%로 삽니다.` }), ...items.map(item => { const unit = Math.floor(item.price * shop.sell_percent / 100); return make('div', { className: 'sellRow' }, make('span', {}, make('b', { textContent: item.name }), make('small', { textContent: ` ${item.quantity}개${item.equipped ? ' · 착용 중' : ''}` })), make('b', { className: 'coinText', textContent: unit ? `개당 ${money(unit)}` : '값 없음' }), button('팔기', () => sell(shop, hero, item, unit), 'plain')); })];
  }
  // 수량을 정해 판다
  function sell(shop, hero, item, unit) {
    const count = make('input', { inputMode: 'numeric', maxLength: 4, value: '1', required: true }), total = make('p');
    const preview = () => { total.textContent = `받는 돈 ${money(Math.floor(item.price * (rules.toNumber(count.value) ?? 0) * shop.sell_percent / 100))}`; }; count.oninput = preview; preview();
    TRPG.dialogs.open(make('form', { onsubmit: async event => { event.preventDefault(); event.submitter.disabled = true; try { await TRPG.sheet.flush(hero.id); inventory.accept(await api.sellItem(shop.id, hero.id, item.id, rules.toNumber(count.value) ?? 0)); byId('dialog').close(); toast(`${item.name}을(를) 팔았습니다`); paint(); TRPG.storefront.paint(); } catch (error) { report('Shop', error); event.submitter.disabled = false; } } }, make('h2', { textContent: `${item.name} 팔기` }), make('label', {}, make('span', { textContent: `수량 (${item.quantity}개까지)` }), count), total, make('div', { className: 'actions' }, button('취소', () => byId('dialog').close(), 'plain'), make('button', { textContent: '팔기' }))));
  }

  // ---------- 키퍼의 상점 관리 ----------
  async function changeShop(shop, values) { try { const saved = await api.saveShop(shop?.id ?? null, values); store.state.shops.set(saved.id, saved); shopId = saved.id; paintBody(); return true; } catch (error) { report('Shop', error); return false; } }
  // 상점을 열고, 고른 이야기에 들어가는 버튼이 있는 글을 올린다
  function announce(shop) {
    const place = make('select'), moving = make('input', { type: 'checkbox', checked: true }), channels = [[null, '전체 이야기'], ...[...TRPG.scenes.chapters(), ...TRPG.scenes.soloScenes()].filter(scene => !scene.is_closed).flatMap(scene => [scene, ...TRPG.scenes.childrenOf(scene.id).filter(child => !child.is_closed)]).map(scene => [scene.id, store.channelName(scene.id)])], here = store.state.channelId;
    fillSelect(place, channels.map(([id, name]) => [id ?? '', name]), channels.some(([id]) => id === here) ? here ?? '' : '');
    TRPG.dialogs.open(make('form', { onsubmit: async event => {
      event.preventDefault(); event.submitter.disabled = true;
      try { if (!shop.is_open && !await changeShop(shop, { is_open: true })) { event.submitter.disabled = false; return; } await TRPG.keeper.post(TRPG.storefront.noticeText(shop.name, moving.checked), place.value || null); byId('dialog').close(); toast('상점을 열고 채팅에 알렸습니다'); } catch (error) { event.submitter.disabled = false; report('Shop', error); }
    } }, make('h2', { textContent: `${shop.name} 열기` }), goodsIn(shop.id).length ? '' : make('p', { className: 'warnText', textContent: '아직 물품이 없는 상점입니다.' }), make('label', {}, make('span', { textContent: '알릴 곳' }), place), make('label', { className: 'tick' }, moving, make('span', { textContent: '보고 있는 사람의 화면을 상점으로 바로 옮기기' })), make('p', { className: 'cap', textContent: '글을 쓰고 있던 사람은 옮기지 않고, 채팅의 버튼으로 들어갑니다. 열린 상점은 플레이어의 아이템 도감에서도 들어갈 수 있습니다.' }),
      make('div', { className: 'actions' }, button('취소', () => byId('dialog').close(), 'plain'), make('button', { textContent: '열고 알리기' }))));
  }
  // 도감에서 가격과 종류가 맞는 물품을 한꺼번에 담는다. 담은 뒤에는 하나씩 고칠 수 있다
  function fillByPrice(shop) {
    const goldField = placeholder => make('input', { inputMode: 'decimal', maxLength: 9, autocomplete: 'off', placeholder }), low = goldField('제한 없음'), high = goldField('제한 없음'), stock = make('input', { inputMode: 'numeric', maxLength: 4, placeholder: '비우면 무제한' }), prune = make('input', { type: 'checkbox' }), kinds = new Set(Object.keys(catalog.CATEGORIES).filter(key => key !== 'service')), kindBox = make('div', { className: 'chips' }), result = make('p', { className: 'cap' }), submit = make('button', { textContent: '담기' }), field = (label, control) => make('label', {}, make('span', { textContent: label }), control);
    // 적은 금액을 동화 단위로 바꾼다. 비우면 정해 둔 값을 쓰고, 숫자가 아니면 null을 준다
    const read = (input, empty) => { const text = input.value.replace(/,/g, '').trim(), value = Number(text); return !text ? empty : Number.isFinite(value) && value >= 0 ? Math.round(value * GOLD) : null; };
    // 조건에 맞는 물품, 새로 넣을 물품, 뺄 물품을 셈한다
    function plan() {
      const min = read(low, 0), max = read(high, Infinity); if (min === null || max === null || min > max) return null;
      const now = goodsIn(shop.id), known = new Set(now.map(goods => goods.catalog_id)), fits = catalog.list.filter(item => kinds.has(item.category) && item.price >= min && item.price <= max), allowed = new Set(fits.map(item => item.id));
      return { fits, added: fits.filter(item => !known.has(item.id)), removed: prune.checked ? now.filter(goods => goods.catalog_id && !allowed.has(goods.catalog_id)) : [] };
    }
    function preview() { const found = plan(); submit.disabled = !found || !(found.added.length + found.removed.length); result.textContent = !found ? '금액을 다시 확인해 주세요.' : `맞는 물품 ${found.fits.length}개 가운데 ${found.added.length}개를 새로 담습니다.${found.removed.length ? ` ${found.removed.length}개는 뺍니다.` : ''}`; }
    function paintKinds() { kindBox.replaceChildren(...Object.entries(catalog.CATEGORIES).filter(([key]) => key !== 'service').map(([key, name]) => { const chip = button(name, () => { if (kinds.has(key)) kinds.delete(key); else kinds.add(key); paintKinds(); preview(); }, 'chipPick'); chip.setAttribute('aria-pressed', kinds.has(key)); return chip; })); }
    async function save(event) {
      event.preventDefault(); const found = plan(), left = stock.value.trim() ? rules.toNumber(stock.value) : null; if (!found) return; if (stock.value.trim() && !(left >= 0 && left <= STOCK_LIMIT)) { toast('재고를 숫자로 적어 주세요'); return; } submit.disabled = true;
      try {
        if (found.added.length) await api.addShopItems(found.added.map(item => ({ shop_id: shop.id, catalog_id: item.id, name: item.name, price: item.price, weight: item.weight, stock: left, details: '', is_hidden: false })));
        if (found.removed.length) await api.deleteShopItems(found.removed.map(({ id }) => id));
        byId('dialog').close(); await reload(); toast(`${found.added.length}개를 담았습니다${found.removed.length ? `. ${found.removed.length}개는 뺐습니다` : ''}`);
      } catch (error) { report('Shop', error); preview(); }
    }
    low.oninput = high.oninput = prune.onchange = preview; paintKinds(); preview();
    TRPG.dialogs.open(make('form', { onsubmit: save }, make('h2', { textContent: '가격으로 한 번에 담기' }), make('p', { className: 'cap', textContent: `"${shop.name}"에 도감 물품을 담습니다. 이미 있는 물품은 그대로 둡니다.` }), make('div', { className: 'makeGrid' }, field('최소 가격 (금화)', low), field('최대 가격 (금화)', high)),
      make('div', { className: 'chips' }, ...PRICE_PRESETS.map(gold => button(`${gold.toLocaleString('ko-KR')}금화까지`, () => { low.value = ''; high.value = String(gold); preview(); }, 'chipPick'))), make('div', {}, make('span', { className: 'cap', textContent: '종류' }), kindBox), field('물품마다 재고', stock), make('label', { className: 'tick' }, prune, make('span', { textContent: '조건에 맞지 않는 도감 물품은 빼기' })), result, make('div', { className: 'actions' }, button('취소', () => byId('dialog').close(), 'plain'), submit)));
  }
  // 상점의 이름, 안내, 판매 비율을 정한다
  function editShop(shop) {
    const name = make('input', { value: shop?.name ?? '', maxLength: SHOP_NAME_LIMIT, required: true, placeholder: '예: 마을 잡화점', autocomplete: 'off' }), note = make('textarea', { value: shop?.note ?? '', maxLength: 500, rows: 2, placeholder: '예: 해가 지면 문을 닫는다' }), percent = make('input', { value: shop?.sell_percent ?? 50, inputMode: 'numeric', maxLength: 3, required: true }), field = (label, control) => make('label', {}, make('span', { textContent: label }), control);
    TRPG.dialogs.open(make('form', { onsubmit: async event => { event.preventDefault(); const rate = rules.toNumber(percent.value); if (!(rate >= 0 && rate <= 100)) { toast('비율은 0~100으로 적어 주세요'); return; } if (await changeShop(shop, { name: name.value.trim(), note: note.value.trim(), sell_percent: rate })) byId('dialog').close(); } }, make('h2', { textContent: shop ? '상점 고치기' : '상점 만들기' }), field('이름', name), field('안내 (플레이어에게 보임)', note), field('플레이어가 팔 때 받는 비율 (%)', percent),
      make('div', { className: 'actions' }, shop && button('상점 삭제', async () => { if (!await TRPG.dialogs.confirm(`"${shop.name}"과(와) 그 물품 목록을 삭제할까요? 플레이어가 이미 산 물품은 남습니다.`, '상점 삭제')) return; try { await api.deleteShop(shop.id); store.state.shops.delete(shop.id); paintBody(); } catch (error) { report('Shop', error); } }, 'plain danger'), button('취소', () => byId('dialog').close(), 'plain'), make('button', { textContent: '저장' }))));
  }
  // 상점 물품을 더하거나 고친다. 도감에 있는 이름을 고르면 값과 무게가 채워진다
  function editGoods(goods, preset = null) {
    const shops = [...store.state.shops.values()]; if (!shops.length) { toast('상점을 먼저 만들어 주세요'); return; }
    let catalogId = goods?.catalog_id ?? preset?.id ?? null, price = priceField(goods?.price ?? preset?.price ?? 0); const field = (label, control) => make('label', {}, make('span', { textContent: label }), control), place = make('select'), priceBox = make('div', {}, price.node);
    const name = make('input', { value: goods?.name ?? preset?.name ?? '', maxLength: 80, required: true, autocomplete: 'off', placeholder: '도감에서 찾거나 새 이름을 적기' }), weight = make('input', { value: goods?.weight ?? preset?.weight ?? 0, inputMode: 'decimal', maxLength: 8 }), stock = make('input', { value: goods?.stock ?? '', inputMode: 'numeric', maxLength: 4, placeholder: '비우면 무제한' }), details = make('textarea', { value: goods?.details ?? '', maxLength: 1000, rows: 3, placeholder: '비워 두면 도감 설명이 나옵니다' }), hidden = make('input', { type: 'checkbox', checked: goods?.is_hidden ?? false });
    fillSelect(place, shops.map(shop => [shop.id, shop.name]), goods?.shop_id ?? shopId); place.disabled = !!goods; name.setAttribute('list', 'goodsNames');
    name.onchange = () => { const found = catalog.list.find(entry => entry.category !== 'service' && entry.name === name.value.trim()); if (goods || !found) return; catalogId = found.id; weight.value = found.weight; price = priceField(found.price); priceBox.replaceChildren(price.node); };
    TRPG.dialogs.open(make('form', { onsubmit: async event => {
      event.preventDefault(); const cost = price.read(), pound = Number(weight.value), left = stock.value.trim() ? rules.toNumber(stock.value) : null; if (cost === null || !(pound >= 0) || (stock.value.trim() && !(left >= 0))) { toast('가격, 무게, 재고를 숫자로 적어 주세요'); return; }
      const values = { name: name.value.trim(), price: cost, weight: pound, stock: left, details: details.value.trim(), is_hidden: hidden.checked };
      try { const known = catalog.find(catalogId), saved = await api.saveShopItem(goods?.id ?? null, goods ? values : { ...values, shop_id: place.value, catalog_id: known?.name === values.name || preset ? catalogId : null }); store.state.shopItems.set(saved.id, saved); byId('dialog').close(); toast(`${saved.name}을(를) 저장했습니다`); paintBody(); } catch (error) { report('Shop', error); }
    } }, make('h2', { textContent: goods ? '상점 물품 고치기' : '상점에 물품 추가' }), make('datalist', { id: 'goodsNames' }, ...catalog.list.filter(entry => entry.category !== 'service').map(entry => make('option', { value: entry.name, label: [entry.english, ...entry.aliases, ...entry.families].join(', ') }))), field('상점', place), field('이름', name), make('div', {}, make('span', { className: 'cap', textContent: '가격' }), priceBox), make('div', { className: 'makeGrid' }, field('무게 (파운드)', weight), field('재고', stock)), field('설명', details), make('label', { className: 'tick' }, hidden, make('span', { textContent: '플레이어에게 숨기기' })),
      make('div', { className: 'actions' }, goods && button('빼기', async () => { try { await api.deleteShopItem(goods.id); store.state.shopItems.delete(goods.id); byId('dialog').close(); paintBody(); } catch (error) { report('Shop', error); } }, 'plain danger'), button('취소', () => byId('dialog').close(), 'plain'), make('button', { textContent: '저장' }))));
  }

  // 상점 정보를 다시 읽는다
  async function reload() { apply(await api.loadShops()); paint(); }
  const apply = ({ shops, items }) => { store.state.shops = new Map(shops.map(row => [row.id, row])); store.state.shopItems = new Map(items.map(row => [row.id, row])); };
  // 도감과 상점 관리 가운데 하나를 연다. 상점 관리는 키퍼만 연다
  function openMode(next) { mode = next; byId('shopMode').querySelector(`[data-value=${next}]`).click(); if (store.state.dock !== 'shop') TRPG.app.openDock('shop'); }
  // 다른 화면에서 도감을 열거나 물품 정보를 바로 보여 준다
  function openCodex(next = 'all') { category = next; group = 'all'; openMode('codex'); }
  function showItem(id) { const item = catalog.find(id); if (!item) { toast('도감에 없는 물품입니다'); return; } openCodex(); pickedItem = id; byId('shopSearch').value = item.name; paintBody(); }
  // 적힌 이름으로 도감 물품을 찾는다. "롱소드 +1"처럼 덧붙인 말이 있으면 그 안의 가장 긴 물품 이름을 쓴다
  function findByName(text) {
    const name = String(text ?? '').trim().toLowerCase().replaceAll('’', "'"); if (!name) return null; const goods = catalog.list.filter(item => item.category !== 'service');
    const names = goods.flatMap(item => [item.name, ...item.aliases].map(label => [label.toLowerCase(), item]));
    // 영어 이름은 "Acid Splash" 같은 주문과 헷갈리지 않게 통째로 같을 때만 인정한다
    const english = name.replace(/\s*\+\d+$/, ''), sameEnglish = goods.find(item => item.english.toLowerCase() === english); if (sameEnglish) return sameEnglish;
    return (names.find(([label]) => label === name) ?? names.filter(([label]) => label.length > 1 && name.includes(label)).sort(([a], [b]) => b.length - a.length)[0])?.[1] ?? null;
  }
  // 보던 화면을 그대로 두고 물품 정보만 작은 창으로 띄운다. 창 안의 버튼을 누르면 창을 먼저 닫는다
  function peek(id, hero = null) {
    const item = catalog.find(id); if (!item) { toast('도감에 없는 물품입니다'); return; } const card = itemCard(item, hero, true), close = () => byId('dialog').close();
    card.addEventListener('click', event => { if (event.target.closest('button:not(.term)')) close(); }, true);
    TRPG.dialogs.open(card, make('div', { className: 'actions' }, button('도감에서 더 보기', () => { close(); showItem(id); }, 'plain'), button('닫기', close)));
  }
  // 물품을 파는 곳을 연다. 플레이어는 그 상점 안으로 들어간다
  function openGoods(goods) { if (!store.isAdmin()) { TRPG.storefront.enter(goods.shop_id, goods.id); return; } openMode('shops'); shopId = goods.shop_id; byId('shopSearch').value = goods.name; paintBody(); }
  // 로그인한 사람이 바뀌면 고른 것을 비운다
  function reset() { shopId = pickedItem = buyerId = null; byId('shopList').replaceChildren(); byId('shopDetail').replaceChildren(); }

  return { SORTS, build, paint, reload, apply, reset, openCodex, showItem, findByName, peek, summary, itemCard, buyer, buyerSelect, goodsIn, matches, applyFilter, filterBar, sections, byKind, detailOf, stockText, buyBar, sellList, splitWords, searchList, widenedNote };
})();
