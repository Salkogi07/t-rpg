'use strict';
// 거래 안내: 상점에서 사고판 내용을 채팅에 한 줄로 보여 준다. 글은 서버가 남기므로 꾸며 쓸 수 없다
TRPG.tradeNotice = (() => {
  const { make } = TRPG.util, PREFIX = '[거래] ';
  const isTrade = row => row.kind === 'narration' && row.body.startsWith(PREFIX);
  // 서버가 남긴 글을 읽는다. 순서는 이름, 상점, 구매나 판매나 환전, 물품, 수량, 값이다. 환전이면 물품에 준 동전, 값에 받은 동전이 온다
  function read(row) { const [who, shop, action, item, quantity, price] = row.body.slice(PREFIX.length).split('\n'); return { who, shop, action, item, quantity, price }; }
  // 안내 한 줄을 만든다. 도감에 있는 물품이면 정보 버튼이 붙는다
  function render(row, clock, tools) {
    const { who, shop, action, item, quantity, price } = read(row), isExchange = action === '환전', goods = isExchange ? null : TRPG.shop.findByName(item), strong = text => make('b', { textContent: text });
    return make('article', { className: 'message tradeNotice' }, make('p', {}, strong(who), ` · ${shop}에서 `, ...(isExchange ? [strong(item), ' 환전 → ', strong(price)] : [strong(`${item} ${quantity}개`), ` ${action} (${price})`])), goods && make('button', { type: 'button', className: 'plain', textContent: '물품 정보', onclick: () => TRPG.shop.peek(goods.id, TRPG.store.state.characters.get(row.character_id)) }), make('time', { textContent: clock }), tools);
  }
  return { isTrade, render };
})();
