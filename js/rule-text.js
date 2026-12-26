'use strict';
// 룰 글 보기: 이어 쓴 요약을 이름표와 줄로 나누고, 자세한 설명을 제목과 목록으로 꾸민다. 룰북과 시트가 함께 쓴다
TRPG.ruleText = (() => {
  const { make } = TRPG.util;
  const LABEL = /^([^:.,()]{1,18}): (.+)$/s, LEVEL_LABEL = /^(\d+레벨) ([^\d]+)$/, NOT_LABELS = new Set(['예', '권능의 말']), RECHARGE = /^(짧은 휴식|긴 휴식|휴식)[^,]*(회복|\d회)[^,]*(, 긴 휴식에 모두 회복)?\.?$/;
  const LONG_TEXT = 70;
  const sentencesOf = text => text.split(/(?<=\.)\s+/).filter(Boolean);

  // 짧은 설명을 { 앞글, 이름표 줄 }로 나눈다. withoutRecharge면 회복 규칙 문장을 뺀다(따로 보여 줄 때)
  function parse(text, withoutRecharge = false) {
    const lead = [], rows = [];
    for (const sentence of sentencesOf(text)) {
      if (RECHARGE.test(sentence)) { if (!withoutRecharge) (rows.length ? rows.push(['회복', sentence]) : lead.push(sentence)); continue; }
      const match = LABEL.exec(sentence) ?? LEVEL_LABEL.exec(sentence);
      if (match && !NOT_LABELS.has(match[1])) rows.push([match[1], match[2]]); else if (rows.length) rows.at(-1)[1] += ' ' + sentence; else lead.push(sentence);
    }
    return { lead, rows };
  }
  // 이름표와 내용을 두 칸으로 늘어놓는다
  const pairs = rows => make('dl', { className: 'factList' }, ...rows.flatMap(([name, value]) => [make('dt', { textContent: name }), make('dd', { textContent: value })]));

  // 짧은 설명을 읽기 쉬운 모양으로 만든다
  function brief(text, { withoutRecharge = false, facts = [] } = {}) {
    if (/^1\) /.test(text)) return [make('ol', {}, ...text.split(/\s*\d+\) /).filter(Boolean).map(step => make('li', { textContent: step })))];
    const { lead, rows } = parse(text, withoutRecharge), all = [...facts, ...rows];
    const lines = lead.length > 2 || (lead.length > 1 && lead.join(' ').length > LONG_TEXT) ? [make('ul', { className: 'lineList' }, ...lead.map(line => make('li', { textContent: line })))] : lead.length ? [make('p', { textContent: lead.join(' ') })] : [];
    return [...lines, all.length ? pairs(all) : null].filter(Boolean);
  }
  // 자세한 설명을 만든다. "# "은 작은 제목, "- "은 목록이다
  function detail(text) {
    const box = make('div', { className: 'ruleDetail' }); let list = null;
    for (const line of text.split('\n')) {
      if (line.startsWith('- ')) { if (!list) { list = make('ul'); box.append(list); } list.append(make('li', { textContent: line.slice(2) })); continue; }
      list = null; box.append(line.startsWith('# ') ? make('h4', { textContent: line.slice(2) }) : make('p', { textContent: line }));
    }
    return box;
  }
  // 누르면 자세한 설명이 펼쳐지는 버튼과 그 자리를 만든다. onChange로 펼친 상태를 기억할 수 있다
  function detailToggle(text, opened = false, onChange = () => {}) {
    const place = make('div', { hidden: true }), button = make('button', { type: 'button', className: 'plain' });
    const set = open => { place.hidden = !open; button.textContent = open ? '간단히 보기' : '자세히 보기'; button.setAttribute('aria-expanded', open); if (open && !place.firstChild) place.append(detail(text)); };
    button.onclick = () => { const open = place.hidden; set(open); onChange(open); }; set(opened); return { button, place };
  }

  return { brief, detail, detailToggle, pairs };
})();
