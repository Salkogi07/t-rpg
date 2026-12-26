'use strict';
// 기습 판정: 숨은 쪽의 은신과 당하는 쪽의 상시 감지를 비교해, 누가 기습당했는지 정한다. 키퍼에게만 보인다
TRPG.ambush = (() => {
  const { byId, make, fillSelect, segments, report, toast, signed } = TRPG.util, { api, rules } = TRPG;
  const HIDE_DC = 15, DRAW_LIMIT = 60, DEFAULT_PASSIVE = 10;
  // 전투를 시작할 때의 상태. mode는 우선권을 굴리는 방식이다
  const STARTS = { normal: { name: '보통', mode: 'normal' }, surprised: { name: '기습당함', mode: 'disadvantage' }, hidden: { name: '숨어서 시작', mode: 'advantage' } };
  const ROLES = [['ambusher', '기습하는 쪽'], ['target', '당하는 쪽'], ['none', '판정 안 함']], MODES = [['normal', '보통'], ['advantage', '유리'], ['disadvantage', '불리']];
  const startOf = entry => STARTS[entry.start] ? entry.start : 'normal';

  // d20을 필요한 만큼 서버에서 받는다. 한 번에 받을 수 있는 수가 정해져 있어 나누어 받는다
  async function drawFaces(amount) { const faces = []; while (faces.length < amount) faces.push(...await api.rollInitiatives(Math.min(DRAW_LIMIT, amount - faces.length))); return faces; }
  // 굴림 방식에 따라 두 눈 중 하나를 고른다
  const pickFace = (first, second, mode) => mode === 'advantage' ? Math.max(first, second) : mode === 'disadvantage' ? Math.min(first, second) : first;
  // 방식 목록을 받아 d20 결과를 하나씩 정한다
  async function rollFaces(modes) { const faces = await drawFaces(modes.length * 2); return modes.map((mode, index) => pickFace(faces[index * 2], faces[index * 2 + 1], mode)); }

  // 은신 보너스와 상시 감지를 구한다. 플레이어는 시트에서, 적과 등장인물은 능력치표에서 읽는다
  function sensesOf({ hero, data, block, monster }) {
    if (hero) { const { final } = rules.derive(data); return { stealth: (final.stealth ?? 0) + rules.penalty(data), passive: rules.toNumber(data.passive) ?? final.passive ?? DEFAULT_PASSIVE }; }
    const skill = name => block?.skills?.find(([title]) => title === name)?.[1], modifier = key => rules.toNumber(block?.abilities?.[key]?.[1]), written = /상시 감지\s*(\d+)/.exec(block?.senses || '')?.[1];
    return { stealth: (skill('은신') ?? modifier('dex') ?? 0) + rules.penalty(data), passive: Number(written ?? monster?.passive ?? DEFAULT_PASSIVE + (skill('감지') ?? modifier('wis') ?? 0)) };
  }

  // 기습 판정 창을 연다. people은 { entry, name, hero, data, block, monster } 목록, onApply는 { 참가자 id: 상태 }를 받는다
  function open(people, onApply) {
    const number = (value, label) => make('input', { inputMode: 'numeric', maxLength: 3, value, ariaLabel: label, oninput: judge });
    const rows = people.map(person => {
      const senses = sensesOf(person), role = make('select', { ariaLabel: person.name + ' 역할', onchange: paintRows }), mode = make('select', { ariaLabel: person.name + ' 은신 굴림 방식' }); fillSelect(role, ROLES, 'none'); fillSelect(mode, MODES, 'normal');
      return { ...person, senses, role, mode, total: number('', person.name + ' 은신 결과'), passive: number(senses.passive, person.name + ' 상시 감지'), surprised: make('input', { type: 'checkbox', ariaLabel: person.name + ' 기습당함' }), verdict: make('small'), node: make('div', { className: 'ambushRow' }) };
    });
    const side = make('div', { className: 'segments', role: 'group', ariaLabel: '기습하는 쪽' }), strict = make('input', { type: 'checkbox', checked: true, onchange: judge }), list = make('div', { className: 'ambushList' }), summary = make('p', { className: 'cap', role: 'status' });
    const apply = make('button', { type: 'button', textContent: '전투에 적용', onclick: finish });
    const withRole = role => rows.filter(row => row.role.value === role), totalOf = row => rules.toNumber(row.total.value);

    // 어느 쪽이 기습하는지 고르면 역할을 한 번에 채운다
    function setSide(value) { rows.forEach(row => { row.role.value = row.hero === (value === 'heroes') ? 'ambusher' : 'target'; }); paintRows(); }
    // 역할에 맞는 칸만 보여 준다
    function paintRows() {
      const label = (text, control) => make('label', {}, make('span', { textContent: text }), control);
      const show = (title, role, build) => { const chosen = withRole(role); return chosen.length ? [make('h3', { textContent: title }), ...chosen.map(row => { row.node.replaceChildren(make('div', {}, make('b', { textContent: row.name }), row.verdict), ...build(row), label('역할', row.role)); return row.node; })] : []; };
      list.replaceChildren(...show('기습하는 쪽', 'ambusher', row => [label(`은신 ${signed(row.senses.stealth)}`, row.mode), label('결과', row.total)]), ...show('당하는 쪽', 'target', row => [label('상시 감지', row.passive), make('label', { className: 'tick' }, row.surprised, make('span', { textContent: '기습당함' }))]), ...show('판정 안 함', 'none', () => [])); judge();
    }
    // 숨는 데 성공한 사람만 남기고, 하나라도 알아챈 사람은 기습당하지 않은 것으로 본다
    const isHiding = row => totalOf(row) !== null && (!strict.checked || totalOf(row) >= HIDE_DC);
    function judge() {
      const ambushers = withRole('ambusher'), targets = withRole('target'), rolled = ambushers.length > 0 && ambushers.every(row => totalOf(row) !== null);
      ambushers.forEach(row => { row.verdict.textContent = totalOf(row) === null ? '아직 굴리지 않음' : isHiding(row) ? '숨음' : `들킴 (DC ${HIDE_DC} 실패)`; });
      targets.forEach(row => {
        const passive = rules.toNumber(row.passive.value) ?? 0, seen = ambushers.filter(ambusher => !isHiding(ambusher) || passive >= totalOf(ambusher));
        row.surprised.checked = rolled && !seen.length; row.verdict.textContent = !rolled ? '' : seen.length ? `${seen[0].name}${seen.length > 1 ? ` 외 ${seen.length - 1}명` : ''}을(를) 알아챔` : '아무도 알아채지 못함';
      });
      apply.disabled = !rolled || !targets.length; summary.textContent = !ambushers.length || !targets.length ? '기습하는 쪽과 당하는 쪽을 한 명 이상 골라 주세요.' : rolled ? '결과와 "기습당함"은 직접 고칠 수 있습니다.' : '"은신 굴리기"를 누르거나, 플레이어가 굴린 결과를 직접 적어 주세요.';
    }
    // 기습하는 쪽의 은신을 몰래 굴린다. 기록에 남지 않는다
    async function rollStealth(event) {
      const ambushers = withRole('ambusher'), button = event.target; if (!ambushers.length) { toast('기습하는 쪽을 골라 주세요'); return; } button.disabled = true;
      try { const faces = await rollFaces(ambushers.map(row => row.mode.value)); ambushers.forEach((row, index) => { row.total.value = faces[index] + row.senses.stealth; }); judge(); } catch (error) { report('Ambush', error); }
      button.disabled = false;
    }
    // 정한 결과를 전투 명단에 넘긴다
    function finish() { const result = Object.fromEntries(rows.map(row => [row.entry.id, row.role.value === 'ambusher' && isHiding(row) ? 'hidden' : row.role.value === 'target' && row.surprised.checked ? 'surprised' : 'normal'])); byId('dialog').close(); onApply(result); }

    segments(side, [['foes', '적이 기습'], ['heroes', '파티가 기습']], 'foes', setSide);
    TRPG.dialogs.open(make('div', { id: 'ambush' }, make('h2', { textContent: '기습 판정' }), make('p', { className: 'cap', textContent: '키퍼에게만 보입니다. 상시 감지가 은신 결과보다 낮으면 알아채지 못합니다. 기습당하면 우선권을 불리하게, 숨어서 시작하면 유리하게 굴립니다.' }), side, list,
      make('label', { className: 'tick' }, strict, make('span', { textContent: `은신이 ${HIDE_DC} 이상이어야 숨은 것으로 보기 (숨기 행동 규칙)` })), summary, make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', textContent: '취소', onclick: () => byId('dialog').close() }), make('button', { type: 'button', className: 'gold', textContent: '은신 굴리기', onclick: rollStealth }), apply)));
    byId('dialog').classList.add('wide'); setSide('foes');
  }

  return { STARTS, startOf, rollFaces, open };
})();
