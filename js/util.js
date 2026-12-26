'use strict';
// 여러 화면이 함께 쓰는 도구 모음
window.TRPG = {};
TRPG.util = (() => {
  const byId = id => document.getElementById(id);

  // 요소를 만든다. 글자는 항상 textContent로 넣어 태그가 실행되지 않게 한다
  function make(tag, properties = {}, ...children) {
    const { dataset, ...rest } = properties;
    const element = Object.assign(document.createElement(tag), rest);
    if (dataset) Object.assign(element.dataset, dataset);
    element.append(...children.filter(child => child !== null && child !== undefined && child !== false));
    return element;
  }

  // 선택 목록의 항목을 [값, 이름] 배열로 채우고 기존 선택을 유지한다
  function fillSelect(select, options, selected = select.value) {
    select.replaceChildren(...options.map(([value, label]) => make('option', { value, textContent: label })));
    select.value = options.some(([value]) => value === selected) ? selected : options[0]?.[0] ?? '';
  }

  // 여러 버튼 중 하나를 고르는 선택 묶음을 만든다
  function segments(box, options, selected, onPick) {
    const value = options.some(([key]) => key === selected) ? selected : options[0][0];
    box.dataset.value = value;
    box.replaceChildren(...options.map(([key, label, hint = '']) => {
      const button = make('button', { type: 'button', textContent: label, title: hint, dataset: { value: key }, onclick: () => { box.dataset.value = key; [...box.children].forEach(item => item.setAttribute('aria-pressed', item === button)); onPick?.(key); } });
      button.setAttribute('aria-pressed', key === value); return button;
    }));
  }

  let toastTimer = 0;
  // 화면 아래에 짧은 안내를 띄운다
  function toast(text) {
    const box = byId('toast');
    box.textContent = text; box.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { box.hidden = true; }, 4500);
  }

  // 서버 오류를 사용자가 이해할 수 있는 문장으로 바꾼다
  function explain(error) {
    const code = error?.code, text = String(error?.message || '');
    if (code === '42501' || error?.statusCode === '403' || /row-level security/.test(text)) return '이 작업을 할 권한이 없습니다';
    if (/character_exists/.test(text)) return '이미 내 캐릭터가 있습니다. 더 필요하면 키퍼에게 부탁해 주세요';
    const deal = [[/not_enough_money/, '가진 돈이 부족합니다'], [/out_of_stock/, '재고가 부족합니다'], [/shop_closed/, '지금은 살 수 없는 물품입니다. 상점이 닫혔을 수 있습니다'], [/note_changed/, '그사이 다른 사람이 고쳤습니다. 적은 글을 복사해 두고 창을 다시 열어 주세요'], [/too_many_notes/, '설명은 1000개까지 적을 수 있습니다'], [/uneven_coins/, '딱 나누어떨어지는 만큼만 바꿀 수 있습니다'], [/invalid_coins/, '시트의 동전 칸을 숫자로만 적어 주세요'], [/too_many_items/, '물품은 200종류까지 적을 수 있습니다'], [/invalid_item/, '물품의 이름, 수량, 무게, 가격을 확인해 주세요'], [/invalid_scene/, '소장에는 그 장의 참가자만 넣을 수 있습니다'], [/no_combat/, '진행 중인 전투가 없습니다'], [/already_in_combat/, '이미 전투에 참가하고 있습니다']].find(([pattern]) => pattern.test(text));
    if (deal) return deal[1];
    if (/rate_limited/.test(text)) return '너무 빠릅니다. 잠시 뒤 다시 시도해 주세요';
    if (/Invalid login credentials/i.test(text)) return '아이디 또는 비밀번호가 맞지 않습니다';
    const join = { invalid_code: '초대 코드가 맞지 않거나 이미 사용했거나 만료되었습니다. 키퍼에게 새 초대를 부탁해 주세요', id_taken: '이미 있는 아이디입니다. 다른 아이디를 정해 주세요', invalid_id: '아이디는 영문 소문자, 숫자, 밑줄로 3~20자여야 합니다', weak_password: '비밀번호는 4자 이상이어야 합니다' }[code];
    if (join) return join;
    if (code === '23514' || code === '22023') return '입력한 값이 허용 범위를 벗어났습니다';
    if (/fetch|network/i.test(text)) return '서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요';
    return '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요';
  }

  // 오류를 콘솔에 남기고 사용자에게 알린다
  function report(area, error) {
    console.warn(`[${area}]`, error?.code || '', error?.message || error);
    toast(explain(error));
  }

  // 이 브라우저에만 남는 설정을 읽고 쓴다 (저장이 막힌 환경에서도 동작)
  const remember = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem('trpg.' + key)) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem('trpg.' + key, JSON.stringify(value)); } catch { /* 저장 불가 환경 */ } },
  };

  const loading = new Map();
  // 나중에 불러오는 파일에도 화면과 같은 버전을 붙인다
  const withVersion = path => { const version = document.querySelector('meta[name=app-version]')?.content; return version ? `${path}?v=${version}` : path; };
  // 필요할 때만 쓰는 자료 파일을 한 번만 불러온다. 실패하면 다음에 다시 시도한다
  function loadScript(path) {
    if (!loading.has(path)) loading.set(path, new Promise((resolve, reject) => document.head.append(make('script', { src: withVersion(path), onload: resolve, onerror: () => { loading.delete(path); reject(new Error('fetch failed: ' + path)); } }))));
    return loading.get(path);
  }

  const COINS = [['pp', '백금화', 1000], ['gp', '금화', 100], ['ep', '호박금화', 50], ['sp', '은화', 10], ['cp', '동화', 1]], PRICE_UNITS = COINS.filter(([key]) => ['gp', 'sp', 'cp'].includes(key));
  // 동화 단위 값을 "2금화 5은화"처럼 읽기 쉽게 바꾼다
  function money(price) {
    let left = Math.max(0, Math.round(price)); if (!left) return '무료';
    return PRICE_UNITS.map(([, name, worth]) => { const count = Math.floor(left / worth); left %= worth; return count ? count.toLocaleString('ko-KR') + name : ''; }).filter(Boolean).join(' ');
  }
  // 가격을 숫자와 단위로 적는 칸을 만든다. read()는 동화 단위 값을, 잘못 적었으면 null을 돌려준다
  function priceField(price = 0) {
    const [, , worth] = PRICE_UNITS.find(([, , size]) => price && price % size === 0) || PRICE_UNITS[0];
    const amount = make('input', { inputMode: 'decimal', maxLength: 9, value: String(price / worth), autocomplete: 'off', ariaLabel: '가격' }), unit = make('select', { ariaLabel: '가격 단위' });
    fillSelect(unit, PRICE_UNITS.map(([, name, size]) => [String(size), name]), String(worth));
    return { node: make('div', { className: 'priceField' }, amount, unit), read: () => { const value = Number(amount.value.replace(/,/g, '').trim() || 0) * Number(unit.value); return Number.isInteger(value) && value >= 0 && value <= 1e9 ? value : null; } };
  }
  const pounds = weight => `${Number(weight.toFixed(2)).toLocaleString('ko-KR')}파운드`;

  // 보너스를 +2, -1 형태로 바꾼다
  const signed = value => (value >= 0 ? '+' : '') + value;

  // HP를 숫자가 적힌 굵은 막대로 만든다. 절반 이하는 노란색, 4분의 1 이하는 빨간색
  function hpMeter({ hp, hpMax, hpTemp }) {
    const { share, state } = TRPG.rules.hpShare(hp, hpMax), extra = TRPG.rules.toNumber(hpTemp), fill = make('i', { className: state }); fill.style.width = share + '%';
    return make('span', { className: 'hpMeter' }, fill, make('b', { textContent: `HP ${hp || 0}/${hpMax || '-'}${extra > 0 ? ` +${extra}` : ''}` }));
  }
  // 겉모습(멀쩡함, 다침, 피투성이, 쓰러짐)을 색이 있는 표시로 만든다
  const LOOK_CLASSES = { '멀쩡함': 'fine', '다침': 'hurtLook', '피투성이': 'bloody', '쓰러짐': 'fallen' };
  const lookBadge = look => make('span', { className: 'look ' + (LOOK_CLASSES[look] || ''), textContent: look });

  return { loadScript, COINS, money, priceField, pounds, hpMeter, lookBadge, byId, make, fillSelect, segments, toast, explain, report, remember, signed };
})();
