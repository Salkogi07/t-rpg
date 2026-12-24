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

  return { hpMeter, lookBadge, byId, make, fillSelect, segments, toast, explain, report, remember, signed };
})();
