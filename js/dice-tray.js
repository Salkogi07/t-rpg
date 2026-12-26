'use strict';
// 오른쪽 주사위 판: 주사위 고르기, 굴리기, 최근 결과
TRPG.diceTray = (() => {
  const { byId, make, fillSelect, segments, signed, report, toast, remember } = TRPG.util;
  const { store, api, diceStage } = TRPG;
  const PRESETS = [4, 6, 8, 10, 12, 20, 100], LIMITS = { sides: [2, 100], count: [1, 30], modifier: [-999, 999] }, HISTORY_LIMIT = 30;
  let color = remember.get('diceColor', 'blue'), rolling = false, characterChosen = false;

  // 숫자 입력칸의 값을 허용 범위 안으로 맞춰 읽는다
  function numberOf(name) {
    const input = byId('dice-' + name), [low, high] = LIMITS[name], fallback = { sides: 20, count: 1, modifier: 0 }[name];
    const value = Math.max(low, Math.min(high, Math.round(input.value.trim() === '' ? fallback : Number(input.value)) || 0));
    input.value = value; return value;
  }

  // 숫자 입력칸 양옆에 줄이기, 늘리기 버튼을 붙인다
  function stepper(name, label) {
    const input = make('input', { id: 'dice-' + name, type: 'text', inputMode: 'numeric', maxLength: 4, autocomplete: 'off', value: { sides: 20, count: 1, modifier: 0 }[name], ariaLabel: label, oninput: paintChoice, onblur: () => { numberOf(name); paintChoice(); } });
    const step = (text, amount) => make('button', { type: 'button', textContent: text, ariaLabel: `${label} ${amount > 0 ? '늘리기' : '줄이기'}`, onclick: () => { input.value = numberOf(name) + amount; numberOf(name); paintChoice(); } });
    return make('div', { className: 'stepper' }, make('span', { textContent: label }), step('−', -1), input, step('+', 1));
  }

  // 주사위 판을 한 번 만든다
  function build() {
    const field = (label, control) => make('label', {}, make('span', { textContent: label }), control);
    const presets = make('div', { className: 'presets' }, ...PRESETS.map(sides => make('button', { type: 'button', textContent: 'd' + sides, dataset: { sides }, onclick: () => { byId('dice-sides').value = sides; paintChoice(); } })));
    const swatches = make('div', { className: 'swatches', role: 'group', ariaLabel: '주사위 색' }, ...Object.keys(diceStage.COLORS).map(name => {
      const button = make('button', { type: 'button', title: diceStage.COLOR_NAMES[name], ariaLabel: diceStage.COLOR_NAMES[name], dataset: { color: name }, onclick: () => { color = name; remember.set('diceColor', name); paintChoice(); } });
      button.style.background = diceStage.COLORS[name][0]; return button;
    }));
    const effects = make('input', { type: 'checkbox', id: 'dice-effects', checked: remember.get('effects', true), onchange: event => remember.set('effects', event.target.checked) });
    const more = make('details', { id: 'dice-more', open: remember.get('diceMore', false) }, make('summary', {}, make('i', { id: 'dice-swatch' }), make('span', {}, make('b', { textContent: '이름과 색' }), make('small', { id: 'dice-look' }))),
      field('굴림 이름', make('input', { id: 'dice-label', maxLength: 60, placeholder: '예: 단검 피해', autocomplete: 'off', oninput: paintChoice })), swatches);
    more.ontoggle = () => remember.set('diceMore', more.open);
    byId('tray').append(
      make('h2', { textContent: '주사위' }),
      make('form', { id: 'diceForm', onsubmit: event => { event.preventDefault(); rollFromTray(); } }, field('굴리는 캐릭터', make('select', { id: 'dice-character', onchange: () => { characterChosen = true; } })), presets,
        make('label', { className: 'sidesRow' }, make('span', { textContent: '면 수 직접 입력 (2~100)' }), make('input', { id: 'dice-sides', type: 'text', inputMode: 'numeric', maxLength: 3, autocomplete: 'off', value: 20, onfocus: event => event.target.select(), oninput: paintChoice, onblur: () => { numberOf('sides'); paintChoice(); } })),
        stepper('count', '개수'), stepper('modifier', '보너스'), make('div', { id: 'dice-mode', className: 'segments', role: 'group', ariaLabel: '굴림 방식' }), make('label', { className: 'tick', id: 'secretRow' }, make('input', { type: 'checkbox', id: 'dice-secret' }), make('span', { textContent: '비밀 굴림 (나만 보기)' })), more, make('button', { id: 'dice-roll', className: 'big' })),
      make('p', { id: 'dice-locked', textContent: '다른 사람이 굴린 주사위가 여기에 실시간으로 나타납니다. 직접 굴리려면 플레이어 계정으로 로그인해 주세요.' }),
      make('h3', { textContent: '최근 결과' }), make('div', { id: 'rollList' }),
      make('label', { className: 'tick' }, effects, make('span', { textContent: '굴러가는 모습 보기' })),
      make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', textContent: '내 화면에서 지우기', onclick: hideOld }),
        make('button', { type: 'button', className: 'plain danger', id: 'clearRolls', textContent: '모두의 기록 삭제', onclick: clearAll })));
    segments(byId('dice-mode'), [['normal', '보통', '그대로 더합니다'], ['advantage', '유리', '2개를 굴려 높은 값을 씁니다'], ['disadvantage', '불리', '2개를 굴려 낮은 값을 씁니다']], 'normal', paintChoice);
    paintChoice();
  }

  // 고른 주사위와 색을 표시하고, 굴리기 버튼에 굴림 식을 보여 준다
  function paintChoice() {
    const mode = byId('dice-mode').dataset.value, sides = byId('dice-sides').value.trim() || 20, count = byId('dice-count').value.trim() || 1, modifier = Number(byId('dice-modifier').value) || 0;
    document.querySelectorAll('.presets button').forEach(button => button.setAttribute('aria-pressed', button.dataset.sides === String(sides)));
    document.querySelectorAll('.swatches button').forEach(button => button.setAttribute('aria-pressed', button.dataset.color === color));
    byId('dice-swatch').style.background = diceStage.COLORS[color]?.[0] || ''; byId('dice-look').textContent = `${byId('dice-label').value.trim() || '이름 없음'} · ${diceStage.COLOR_NAMES[color] || ''}`;
    byId('dice-count').closest('.stepper').classList.toggle('off', mode !== 'normal');
    byId('dice-roll').textContent = `${mode === 'normal' ? count : 1}d${sides}${modifier ? signed(modifier) : ''}${{ advantage: ' 유리하게', disadvantage: ' 불리하게' }[mode] || ''} 굴리기`;
  }

  // 결과 한 줄을 만든다. 채팅창에서도 같은 모양을 쓴다
  function rollCard(roll) {
    const dropped = diceStage.droppedIndex(roll);
    return make('div', { className: 'roll ' + diceStage.outcomeOf(roll) }, make('strong', { textContent: roll.total }),
      make('div', {}, make('b', { textContent: (roll.is_secret ? '비밀 · ' : '') + (roll.label || '주사위') }), make('span', { textContent: diceStage.describe(roll) }),
        make('div', { className: 'faces' }, ...roll.results.map((value, index) => { const face = make('i', { textContent: value, className: index === dropped ? 'dropped' : '' }); face.style.background = (diceStage.COLORS[roll.color] || diceStage.COLORS.wine)[0]; face.style.color = (diceStage.COLORS[roll.color] || diceStage.COLORS.wine)[2]; return face; }))));
  }

  // 굴린 사람 이름을 돌려준다. 키퍼가 적으로 굴렸으면 적의 이름이다
  const whoRolled = roll => roll.speaker_name ? roll.speaker_name : roll.character_id ? store.characterName(roll.character_id) : store.memberName(roll.roller_id);

  // 권한과 최근 결과를 화면에 반영한다
  function paint() {
    const allowed = store.canPost(null), hiddenBefore = remember.get('rollsHiddenBefore', 0);
    byId('diceForm').hidden = !allowed; byId('dice-locked').hidden = allowed; byId('clearRolls').hidden = byId('secretRow').hidden = !store.isAdmin();
    if (allowed) fillSelect(byId('dice-character'), [...store.myCharacters().map(character => [character.id, store.characterName(character.id)]), ['', store.isAdmin() ? '키퍼' : '캐릭터 없이']],
      characterChosen ? undefined : store.isAdmin() ? '' : store.myCharacters()[0]?.id ?? '');
    const visible = store.state.rolls.filter(roll => roll.id > hiddenBefore).slice(0, HISTORY_LIMIT);
    byId('rollList').replaceChildren(...(visible.length ? visible.map(roll => make('article', {}, make('span', { textContent: whoRolled(roll) }), rollCard(roll))) : [make('p', { textContent: '아직 굴린 주사위가 없습니다.' })]));
  }

  // 서버에 굴림을 요청하고 결과를 돌려준다. 결과는 서버가 정한다
  async function roll({ sides, count = 1, modifier = 0, mode = 'normal', label = '', characterId = null, speakerName = '', secret = store.isAdmin() && byId('dice-secret').checked }) {
    if (rolling) return null; let result = null;
    rolling = true; byId('dice-roll').disabled = true;
    const { channelId } = store.state, place = store.placeOf(store.canPost(channelId) ? channelId : null);
    try {
      result = await api.rollDice({ p_sides: sides, p_count: count, p_modifier: modifier, p_mode: mode, p_label: label.slice(0, 60), p_character: characterId || null, p_channel: place.channel_id, p_scene: place.scene_id, p_color: color, p_secret: secret, ...(speakerName && !characterId && { p_speaker: speakerName.slice(0, 60) }) }); receive(result);
      TRPG.app.closeTray();
    } catch (error) { report('Dice', error); }
    rolling = false; byId('dice-roll').disabled = false; return result;
  }
  // 주사위 판의 입력값으로 굴린다
  function rollFromTray() {
    roll({ sides: numberOf('sides'), count: numberOf('count'), modifier: numberOf('modifier'), mode: byId('dice-mode').dataset.value, label: byId('dice-label').value.trim(), characterId: byId('dice-character').value });
  }

  // "2d6+3 피해" 형태의 글자를 굴림 설정으로 바꾼다. 형식이 틀리면 null
  function parse(text) {
    const match = /^(\d{0,2})d(\d{1,3})\s*([+-]\s*\d{1,3})?(?:\s+(.*))?$/i.exec(text.trim());
    if (!match) return null;
    const count = Number(match[1] || 1), sides = Number(match[2]);
    if (count < 1 || count > 30 || sides < 2 || sides > 100) return null;
    return { count, sides, modifier: Number((match[3] || '0').replace(/\s/g, '')), label: match[4] || '' };
  }

  const seen = new Set();
  // 이미 끝난 굴림을 표시해 다시 연출하지 않게 한다
  const markSeen = rolls => rolls.forEach(item => seen.add(item.id));
  // 새 굴림을 한 번만 연출하고, 연출이 끝나면 기록에 더한다
  function receive(item) {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    diceStage.play(item, whoRolled(item), () => {
      if (!store.state.rolls.some(known => known.id === item.id)) store.state.rolls = [item, ...store.state.rolls].sort((a, b) => b.id - a.id).slice(0, 100);
      paint(); TRPG.chat.addEntry('roll', item);
    });
  }
  // 글자 속의 첫 굴림 식(예: "1d4+3 관통")을 찾는다. 없으면 null
  function find(text) {
    const match = /(\d{0,2})d(\d{1,3})(?:\s*([+-])\s*(\d{1,3}))?/i.exec(text || '');
    return match && parse(match[0]);
  }
  // 이 브라우저에서만 지금까지의 결과를 숨긴다
  function hideOld() { remember.set('rollsHiddenBefore', store.state.rolls[0]?.id ?? 0); paint(); }
  // 키퍼가 확인한 뒤 모든 기록을 지운다
  async function clearAll() {
    if (!await TRPG.dialogs.confirm('모든 사람의 주사위 기록을 삭제할까요? 되돌릴 수 없습니다.', '기록 삭제')) return;
    try { await api.clearRolls(); toast('주사위 기록을 삭제했습니다'); } catch (error) { report('Dice', error); }
  }

  return { build, paint, roll, parse, find, receive, markSeen, rollCard, whoRolled };
})();
