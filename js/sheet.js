'use strict';
// 캐릭터 시트: 종이 시트와 같은 배치로 그리고, 자동 계산하고, 변경 항목을 저장한다
TRPG.sheet = (() => {
  const { byId, make, report, toast, signed, remember } = TRPG.util;
  const { store, api, sheetLayout: layout } = TRPG;

  const { ABILITIES, toNumber } = TRPG.rules;
  const WEAPON_ROWS = 6, SAVE_DELAY_MS = 700, FLUSH_TRIES = 40, FLUSH_WAIT_MS = 100, ZOOMS = [75, 100, 125, 150, 200], IMPORT_LIMIT = 20 * 1024 * 1024;
  // 화면 읽기 프로그램에 알려 줄 항목 이름
  const NAMES = { name: '캐릭터 이름', background: '배경', class: '클래스', species: '종족', subclass: '서브클래스', level: '레벨', xp: '경험치', ac: '방어도', shield: '방패 착용', hp: '현재 HP', hpTemp: '임시 HP', hpMax: '최대 HP', hdMax: '히트 다이스 최대', hdSpent: '히트 다이스 소모', prof: '숙련 보너스', initiative: '우선권', speed: '이동 속도', size: '크기', passive: '상시 감지', features: '클래스 특성 왼쪽', features2: '클래스 특성 오른쪽', traits: '종족 특성', feats: '재주', weaponProf: '무기 숙련', toolProf: '도구 숙련', inspiration: '영웅적 고양감', armorLight: '경장', armorMedium: '평장', armorHeavy: '중장', armorShield: '방패 훈련', appearance: '외모', story: '배경 이야기와 성격', languages: '언어', equipment: '장비', alignment: '성향', spellAbility: '주문시전 능력치', spellMod: '주문시전 수정치', spellDc: '주문 내성 DC', spellAttack: '주문 명중 보너스', cp: '동화', sp: '은화', ep: '호박금화', gp: '금화', pp: '백금화' };
  for (const { key, name, skills } of ABILITIES) { NAMES[key] = name + ' 점수'; NAMES[key + 'Mod'] = name + ' 수정치'; for (const [skill, title] of [[key + 'Save', name + ' 내성'], ...skills]) { NAMES[skill] = title + ' 보너스'; NAMES[skill + 'Prof'] = title + ' 숙련'; } }
  const PATTERN_NAMES = [
    [/^weapon(\d)(\w+)$/, (row, part) => `무기 ${+row + 1} ${{ name: '이름', attack: '명중', damage: '피해', note: '비고' }[part]}`],
    [/^spell(\d+)(\w+)$/, (row, part) => `주문 ${+row + 1} ${{ level: '레벨', name: '이름', time: '시전 시간', range: '사거리', note: '비고', C: '집중', R: '의식', M: '물질' }[part]}`],
    [/^death(Ok|Bad)(\d)$/, (kind, index) => `죽음 내성 ${kind === 'Ok' ? '성공' : '실패'} ${+index + 1}`],
    [/^slot(\d)used(\d)$/, (level, index) => `${level}레벨 슬롯 소모 ${+index + 1}`], [/^slot(\d)$/, level => `${level}레벨 슬롯 총합`],
    [/^attune(\d)on$/, index => `조율 ${+index + 1} 사용`], [/^attune(\d)$/, index => `조율 물품 ${+index + 1}`],
  ];
  // 항목 이름을 찾는다
  function nameOf(key) {
    if (NAMES[key]) return NAMES[key];
    for (const [pattern, title] of PATTERN_NAMES) { const match = pattern.exec(key); if (match) return title(...match.slice(1)); }
    return key;
  }

  let controls = [], shownId = null, zoom = remember.get('sheetZoom', 100);
  const pending = {}, inFlight = {}, timers = {};

  // ---------- 종이 그리기 ----------
  // 모서리를 깎은 이중 테두리 상자를 그린다
  function frame(x, y, right, bottom, title = 0) {
    const cut = 6, path = (a, b, c, d, k) => `M${a + k} ${b}H${c - k}L${c} ${b + k}V${d - k}L${c - k} ${d}H${a + k}L${a} ${d - k}V${b + k}Z`;
    return `<path class="edge" d="${path(x, y, right, bottom, cut)}"/><path class="hair" d="${path(x + 2.6, y + 2.6, right - 2.6, bottom - 2.6, cut - 1)}"/>${title ? `<path class="rule" d="M${x + 6} ${title}H${right - 6}"/>` : ''}`;
  }
  const line = (x, y, right, style = 'soft') => `<path class="${style}" d="M${x} ${y}H${right}"/>`;
  const column = (x, y, bottom, style = 'soft') => `<path class="${style}" d="M${x} ${y}V${bottom}"/>`;
  const grid = (x, y, right, bottom) => `<rect x="${x}" y="${y}" width="${right - x}" height="${bottom - y}" fill="url(#paperGrid)"/>`;

  // 쪽마다 테두리와 줄을 그린다. 상자 위치는 종이 시트와 같다
  function drawPage(page) {
    const { fields } = layout, below = (key, gap = .6) => { const [, x, y, width, height] = fields[key]; return line(x, y + height + gap, x + width); };
    let art = '';
    if (page === 1) {
      const abilityBoxes = { str: [12, 195, 106, 304], dex: [12, 314, 106, 452], con: [12, 463, 106, 552], int: [119, 116, 214, 282], wis: [119, 293, 214, 459], cha: [119, 470, 214, 621] };
      art += frame(12, 13, 263, 91) + frame(379, 13, 601, 91) + column(494, 13, 91, 'rule') + column(543, 13, 91, 'rule') + column(439, 31, 82);
      art += ['name', 'background', 'class', 'species', 'subclass', 'hp', 'hpTemp', 'hpMax', 'hdSpent', 'hdMax'].map(key => below(key, .2)).join('');
      art += `<ellipse class="edge" cx="280.5" cy="51.5" rx="30" ry="36"/><ellipse class="hair" cx="280.5" cy="51.5" rx="27" ry="33"/>` + below('level', .1) + below('xp', .1);
      art += `<path class="edge" d="M317 15H371V59Q371 75 344 89Q317 75 317 59Z"/><path class="hair" d="M320 18H368V58Q368 73 344 85.500Q320 73 320 58Z"/>`;
      art += line(12, 102, 236, 'rule') + line(376, 102, 601, 'rule') + `<path class="gem" d="M236 102l5-4 5 4-5 4zM366 102l5-4 5 4-5 4z"/>`;
      art += frame(12, 116, 106, 184, 135.5) + `<rect class="hair" x="40" y="146" width="37" height="31" rx="4"/>` + frame(12, 563, 106, 621, 589.5) + `<circle class="edge" cx="58.700" cy="604" r="13"/>`;
      for (const { key, skills } of ABILITIES) {
        const [x, y, right, bottom] = abilityBoxes[key], [, mx, my, mw, mh] = fields[key + 'Mod'], [, sx, sy, sw, sh] = fields[key], [, vx, vy, vw, vh] = fields[key + 'Save'];
        art += frame(x, y, right, bottom) + `<rect class="score" x="${sx - 3}" y="${sy}" width="${sw + 6}" height="${sh}" rx="3"/><circle class="edge" cx="${mx + mw / 2}" cy="${my + mh / 2}" r="19"/>`;
        art += line(x, vy - 2.5, right, 'rule') + (skills.length ? line(x, vy + vh + 5, right, 'rule') : '') + line(vx, vy + vh - 1, vx + vw) + skills.map(([skill]) => { const [, a, b, w, h] = fields[skill]; return line(a, b + h - 1, a + w); }).join('');
      }
      art += [[225, 308], [319, 406], [416, 499], [510, 600]].map(([x, right]) => frame(x, 116, right, 159, 132.2)).join('');
      art += frame(226, 170, 600, 326, 188.5) + [339, 387.5, 467].map(x => column(x, 195, 318)).join('') + Array.from({ length: WEAPON_ROWS }, (_, row) => ['name', 'attack', 'damage', 'note'].map(part => below(`weapon${row}${part}`, 0)).join('')).join('');
      art += frame(226, 336, 600, 571, 355) + grid(231, 357, 595, 566) + column(412.700, 361, 564, 'rule') + frame(226, 581, 402, 777, 600) + grid(231, 602, 397, 772) + frame(413, 581, 600, 777, 600) + grid(418, 602, 595, 772);
      art += frame(12, 632, 215, 777, 650.500) + grid(17, 674, 210, 772) + line(17, 672, 210, 'rule') + line(17, 732.500, 210, 'rule');
    } else {
      art += frame(12, 15, 140, 134) + below('spellAbility', -1) + line(12, 48.500, 140, 'rule') + line(12, 76.500, 140, 'rule') + line(12, 105, 140, 'rule') + column(48.500, 48.500, 134, 'rule');
      art += frame(151, 15, 403, 49) + frame(151, 59, 403, 134, 77.500) + column(243, 85, 129) + column(322.700, 85, 129) + Array.from({ length: 9 }, (_, index) => below(`slot${index + 1}`, -.5)).join('');
      art += frame(12, 144, 403, 779, 163) + [40.700, 155, 189.700, 235.700, 307].map(x => column(x, 168, 773)).join('');
      for (let row = 0; row < layout.spellRows; row++) for (const part of ['level', 'name', 'time', 'range', 'note']) { const [, x, y, width, height] = layout.spellFields[part]; art += line(x, y + height + row * layout.spellRowHeight, x + width); }
      art += frame(413, 15, 600, 112, 34) + grid(418, 36, 595, 107) + frame(413, 122, 600, 318, 141.500) + grid(418, 143, 595, 283) + below('alignment', 0) + frame(413, 329, 600, 387, 348) + grid(418, 350, 595, 382) + frame(413, 398, 600, 672, 416.500) + grid(418, 418, 595, 596);
      art += ['attune0', 'attune1', 'attune2'].map(key => below(key, 0)).join('') + frame(413, 683, 600, 759, 700) + ['cp', 'sp', 'ep', 'gp', 'pp'].map(key => { const [, x, y, width, height] = fields[key]; return `<rect class="coin" x="${x}" y="${y}" width="${width}" height="${height}" rx="3"/>`; }).join('');
    }
    const marks = ['집', '의', '물'], pageLabels = layout.labels.filter(label => label[0] === page);
    // 주문표의 집중, 의식, 물질 표시는 모든 줄에 반복한다
    const repeated = pageLabels.filter(label => marks.includes(label[6])).flatMap(label => Array.from({ length: layout.spellRows - 1 }, (_, row) => label.with(2, label[2] + (row + 1) * layout.spellRowHeight)));
    const text = [...pageLabels, ...repeated].map(([, x, y, size, weight, align, value, pale]) => `<text x="${x}" y="${y}" font-size="${size}"${weight === '굵게' ? ' class="strong"' : ''}${align === '가운데' ? ' text-anchor="middle"' : ''}${pale ? ' fill-opacity=".72"' : ''}>${value.replace(/&/g, '&amp;')}</text>`).join('');
    return `<svg viewBox="0 0 ${layout.width} ${layout.height}" aria-hidden="true"><defs><pattern id="paperGrid" width="7.2" height="7.2" patternUnits="userSpaceOnUse"><path d="M7.2 0H0V7.2" fill="none" stroke="#8a7a5c" stroke-opacity=".17" stroke-width=".4"/></pattern></defs>${art}${text}</svg>`;
  }

  // 요소를 종이 위의 좌표에 놓는다
  function place(element, [, x, y, width, height]) {
    for (const [name, value] of Object.entries({ '--x': x, '--y': y, '--w': width, '--h': height })) element.style.setProperty(name, value);
    return element;
  }
  // 종류에 맞는 입력칸을 만든다
  function createControl(key, kind) {
    const common = { id: 'f-' + key, ariaLabel: nameOf(key), title: nameOf(key), className: 'on ' + kind };
    if (kind === 'check' || kind === 'circle') return make('input', { ...common, type: 'checkbox' });
    if (kind === 'area') return make('textarea', { ...common, maxLength: 12000, spellcheck: false });
    if (kind === 'select') return make('select', common, make('option', { value: '', textContent: '-' }), ...ABILITIES.map(ability => make('option', { value: ability.key, textContent: ability.name })));
    return make('input', { ...common, maxLength: 200, autocomplete: 'off', spellcheck: false });
  }

  // 시트 화면을 한 번만 만들고 이벤트를 연결한다
  function build() {
    const pages = [1, 2].map(number => { const page = make('div', { className: 'page', id: 'page' + number, role: 'group', ariaLabel: `시트 ${number}쪽` }); page.innerHTML = drawPage(number); return page; });
    const add = (key, box, kind) => pages[box[0] - 1].append(place(createControl(key, kind), box));
    const button = (box, properties) => pages[box[0] - 1].append(place(make('button', { type: 'button', ...properties }), box));
    for (const [key, box] of Object.entries(layout.fields)) add(key, box, box[5]);
    for (let row = 0; row < layout.spellRows; row++) for (const [part, [page, x, y, width, height]] of Object.entries(layout.spellFields))
      add(`spell${row}${part}`, [page, x, y + row * layout.spellRowHeight, width, height], /[CRM]/.test(part) ? 'check' : part === 'level' ? 'center' : 'text');
    for (const { key, name, skills } of ABILITIES) for (const [skill, title, rollName] of [[key + 'Save', '내성 굴림', name + ' 내성'], ...skills]) {
      const [page, x, y, width, height] = layout.fields[skill];
      button([page, x + width + 1, y - .5, 58, height + 1], { className: 'on skillName rollable' + (rollName ? ' strong' : ''), textContent: title, title: `${rollName || title} 굴리기`, dataset: { roll: skill, label: rollName || title } });
    }
    button([1, 289, 119, 16, 10], { className: 'on chip rollable', textContent: '굴림', title: '우선권 굴리기', dataset: { roll: 'initiative', label: '우선권' } });
    button([2, 118, 121, 18, 10], { className: 'on chip rollable', textContent: '굴림', title: '주문 명중 굴리기', dataset: { roll: 'spellAttack', label: '주문 명중' } });
    for (let row = 0; row < WEAPON_ROWS; row++) for (const part of ['attack', 'damage']) {
      const [page, x, y, width, height] = layout.fields[`weapon${row}${part}`];
      button([page, x + width - 16, y + 3, 16, height - 6], { className: 'on chip', textContent: '굴림', title: `무기 ${row + 1} ${part === 'attack' ? '명중' : '피해'} 굴리기`, dataset: { weapon: row, part } });
    }
    pages[1].append(place(make('strong', { id: 'secondPageName', className: 'on' }), [2, 156, 17, 242, 30]));
    byId('sheet').append(...pages);
    controls = [...document.querySelectorAll('#sheet [id^="f-"]')];
    byId('sheet').addEventListener('input', event => { if (event.target.id.startsWith('f-')) queueChange(event.target); });
    byId('sheet').addEventListener('focusout', () => setTimeout(paint));
    // 무기 이름 옆의 정보 버튼. 도감에 있는 무기일 때만 보인다
    for (let row = 0; row < WEAPON_ROWS; row++) { const [page, x, y, width, height] = layout.fields[`weapon${row}name`]; button([page, x + width - 16, y + 3, 16, height - 6], { className: 'on chip', textContent: '정보', title: `무기 ${row + 1} 정보 보기`, dataset: { lookup: row } }); }
    byId('sheet').addEventListener('click', event => { const lookup = event.target.closest('[data-lookup]'); if (!lookup) return; const goods = weaponItem(lookup.dataset.lookup); if (goods) TRPG.shop.peek(goods.id, store.state.characters.get(shownId)); else TRPG.spellPicker.peek(TRPG.spellPicker.find(byId(`f-weapon${lookup.dataset.lookup}name`).value)); });
    // 주문 이름 옆의 설명 버튼. 룰에 있는 주문일 때만 보인다
    for (let row = 0; row < layout.spellRows; row++) { const [page, x, y, width, height] = layout.spellFields.name; button([page, x + width - 17, y + row * layout.spellRowHeight + (height - 10) / 2, 17, 10], { className: 'on chip', textContent: '설명', title: `주문 ${row + 1} 설명 보기`, hidden: true, dataset: { spell: row } }); }
    byId('sheet').addEventListener('click', event => { const target = event.target.closest('[data-spell]'); if (target) TRPG.spellPicker.peek(TRPG.spellPicker.find(byId(`f-spell${target.dataset.spell}name`).value)); });
    byId('sheet').addEventListener('click', event => { const target = event.target.closest('[data-roll],[data-weapon]'); if (target) target.dataset.weapon ? rollWeapon(target) : rollFor(target); });
    byId('pickPortrait').onclick = () => byId('portraitFile').click();
    byId('portraitFile').onchange = event => { const [file] = event.target.files; event.target.value = ''; if (file) changePortrait(file); };
    byId('dropPortrait').onclick = async () => { if (await TRPG.dialogs.confirm('프로필 사진을 삭제할까요?', '사진 삭제')) changePortrait(null); };
    byId('hpDamage').onclick = () => changeHp(-1); byId('hpHeal').onclick = () => changeHp(1);
    byId('openItems').onclick = () => TRPG.inventory.toggle();
    byId('importPdf').onclick = () => byId('pdfFile').click();
    byId('pdfFile').onchange = event => { const [file] = event.target.files; event.target.value = ''; if (file) importPdf(file); };
    byId('zoomOut').onclick = () => setZoom(-1); byId('zoomIn').onclick = () => setZoom(1);
    document.querySelectorAll('[data-page]').forEach(item => { item.onclick = () => byId('page' + item.dataset.page).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    setZoom(0);
  }
  // 종이의 확대 비율을 한 단계 바꾸고 기억한다
  function setZoom(step) {
    const index = Math.max(0, Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(zoom)) + step));
    zoom = ZOOMS[index]; remember.set('sheetZoom', zoom);
    byId('sheet').style.setProperty('--zoom', zoom / 100); byId('zoomValue').textContent = zoom + '%';
    byId('zoomOut').disabled = index === 0; byId('zoomIn').disabled = index === ZOOMS.length - 1;
  }

  // 작성한 한국어 시트 PDF의 입력값을 읽어 현재 캐릭터에 넣는다
  async function importPdf(file) {
    const id = shownId;
    try {
      if (file.size > IMPORT_LIMIT) throw new Error('too_large');
      if (!window.PDFLib) await new Promise((resolve, reject) => document.head.append(make('script', { src: 'vendor/pdf-lib.min.js', onload: resolve, onerror: reject })));
      const form = (await window.PDFLib.PDFDocument.load(await file.arrayBuffer())).getForm(), values = {};
      for (const field of form.getFields()) {
        const key = Object.hasOwn(TRPG.pdfFieldNames, field.getName()) ? TRPG.pdfFieldNames[field.getName()] : null, control = key && byId('f-' + key);
        if (!control) continue;
        if (field instanceof window.PDFLib.PDFCheckBox) { if (field.isChecked()) values[key] = true; continue; }
        const text = (field instanceof window.PDFLib.PDFTextField && field.getText() || '').replace(/\r\n?/g, '\n').trim();
        if (!text) continue;
        if (key === 'spellAbility') { const ability = ABILITIES.find(item => text.includes(item.name)); if (ability) values[key] = ability.key; continue; }
        values[key] = text.slice(0, control.maxLength);
      }
      const count = Object.keys(values).length;
      if (!count) { toast('채워진 칸을 찾지 못했습니다. 이 시트와 같은 양식의 PDF인지 확인해 주세요'); return; }
      if (!await TRPG.dialogs.confirm(`PDF에서 ${count}개 항목을 찾았습니다${values.name ? ` (${values.name})` : ''}. "${store.characterName(id)}" 시트에 넣을까요? 같은 칸의 기존 내용은 바뀌고, PDF에서 비어 있는 칸은 그대로 둡니다.`, '불러오기', false)) return;
      if (!store.canEdit(id)) return;
      pending[id] = { ...pending[id], ...values }; paint(); await saveNow(id);
    } catch (error) { console.warn('[Sheet] import failed:', error?.message || error); toast('PDF를 읽지 못했습니다. 20MB 이하의 작성한 시트 PDF를 골라 주세요'); }
  }

  // ---------- 자동 계산 ----------
  // 능력치, 숙련, 주문 수치를 계산해 빈 칸에 표시한다
  function calculate() {
    const data = Object.fromEntries(controls.map(control => [control.id.slice(2), control.type === 'checkbox' ? control.checked : control.value])), { auto } = TRPG.rules.derive(data);
    for (const [key, value] of Object.entries(auto)) byId('f-' + key).placeholder = value === null ? '' : ['passive', 'spellDc'].includes(key) ? value : signed(value);
    document.querySelectorAll('[data-lookup]').forEach(button => { button.hidden = !weaponItem(button.dataset.lookup) && !TRPG.spellPicker.find(byId(`f-weapon${button.dataset.lookup}name`).value); });
    document.querySelectorAll('[data-spell]').forEach(button => { button.hidden = !TRPG.spellPicker.find(byId(`f-spell${button.dataset.spell}name`).value); });
    document.querySelectorAll('[data-weapon]').forEach(button => { button.hidden = !store.canEdit(shownId) || !weaponRoll(button.dataset.weapon, button.dataset.part); });
  }
  // 누른 항목의 보너스로 d20을 굴린다
  function rollFor(button) {
    const input = byId('f-' + button.dataset.roll);
    TRPG.diceTray.roll({ sides: 20, modifier: Math.max(-999, Math.min(999, (toNumber(input.value || input.placeholder) ?? 0) + TRPG.rules.penalty(valuesOf(shownId)))), label: button.dataset.label, characterId: shownId });
  }

  // 무기 칸에 적힌 이름과 맞는 도감 물품
  const weaponItem = row => TRPG.shop.findByName(byId(`f-weapon${row}name`).value);
  // 무기 칸에 적힌 내용으로 명중 또는 피해를 굴릴 설정을 만든다. 굴릴 수 없으면 null
  function weaponRoll(row, part) {
    const read = key => byId(`f-weapon${row}${key}`).value, name = read('name') || '무기';
    if (part === 'attack') { const bonus = toNumber(read('attack')); return bonus === null ? null : { sides: 20, modifier: bonus + TRPG.rules.penalty(valuesOf(shownId)), label: name + ' 명중' }; }
    const dice = TRPG.diceTray.find(read('damage')); return dice && { ...dice, label: name + ' 피해' };
  }
  function rollWeapon(button) { const options = weaponRoll(button.dataset.weapon, button.dataset.part); if (options) TRPG.diceTray.roll({ ...options, characterId: shownId }); }
  // 도구 막대의 피해, 회복 버튼을 시트에 반영한다
  function changeHp(direction) {
    const amount = Math.max(0, toNumber(byId('hpAmount').value) ?? 0), read = key => byId('f-' + key).value;
    if (!amount) { toast('변경할 HP를 숫자로 입력해 주세요'); return; }
    const values = valuesOf(shownId), patch = TRPG.keeper.hpPatch(values, direction, amount);
    for (const [key, value] of Object.entries(patch)) {
      const control = byId('f-' + key); if (!control) continue;
      if (control.type === 'checkbox') { if (control.checked !== value) { control.checked = value; queueChange(control); } }
      else if (control.value !== value) { control.value = value; queueChange(control); }
    }
  }

  // ---------- 표시 ----------
  // 저장 대기 중인 값까지 합친 시트 값을 돌려준다
  const valuesOf = id => ({ ...store.state.characters.get(id)?.data, ...inFlight[id], ...pending[id] });
  // 현재 캐릭터를 화면에 반영한다 (입력 중인 칸은 건드리지 않음)
  function paint() {
    const id = store.state.characterId, character = store.state.characters.get(id);
    if (!character) return;
    if (shownId !== id) { if (shownId) saveNow(shownId); if (document.activeElement?.closest?.('#sheet')) document.activeElement.blur(); shownId = id; }
    const values = valuesOf(id), editable = store.canEdit(id);
    for (const control of controls) {
      const value = values[control.id.slice(2)];
      if (control.type === 'checkbox') { control.checked = value === true; control.disabled = !editable; continue; }
      const text = typeof value === 'string' ? value : '';
      if (control !== document.activeElement && control.value !== text) control.value = text;
      if (control.tagName === 'SELECT') control.disabled = !editable; else control.readOnly = !editable;
    }
    document.querySelectorAll('.rollable').forEach(button => { button.disabled = !editable; });
    byId('sheetView').classList.toggle('locked', !editable);
    const image = byId('portraitImage'), signature = id + (character.avatar_path || character.name);
    if (image.dataset.signature !== signature) { image.dataset.signature = signature; image.replaceChildren(store.avatar(id)); }
    byId('secondPageName').textContent = values.name || '이름 없는 캐릭터';
    byId('dropPortrait').hidden = !character.avatar_path;
    byId('sheetMode').textContent = store.isAdmin() ? character.is_hidden ? '키퍼 · 플레이어에게 숨긴 캐릭터' : '키퍼 · 수정 가능' : editable ? '내 캐릭터 · 수정 가능' : `열람 전용 · 담당 ${character.owner_id ? store.memberName(character.owner_id) : '키퍼'}`;
    const ill = TRPG.keeper.conditionText(values); if (ill) byId('sheetMode').textContent += ' · ' + ill;
    calculate(); paintActions(character); TRPG.inventory.paint(); TRPG.features.paint();
  }
  // 키퍼용 담당자 선택과 삭제 버튼을 갱신한다
  function paintActions(character) {
    const box = byId('sheetActions');
    if (!store.isAdmin()) { box.replaceChildren(); return; }
    if (box.contains(document.activeElement)) return;
    const players = [...store.state.profiles.values()].filter(profile => profile.role === 'player' || profile.id === character.owner_id);
    const owner = make('select', { ariaLabel: '담당 플레이어' });
    TRPG.util.fillSelect(owner, [['', '담당 없음 (NPC)'], ...players.map(profile => [profile.id, profile.display_name])], character.owner_id || '');
    owner.onchange = async () => { try { await api.assignCharacter(character.id, owner.value || null); toast('담당 플레이어를 바꿨습니다'); } catch (error) { report('Sheet', error); paintActions(character); } };
    box.replaceChildren(make('label', { className: 'inline' }, make('span', { textContent: '담당 플레이어' }), owner),
      make('button', { type: 'button', className: 'plain', textContent: character.is_hidden ? '모두에게 공개' : '플레이어에게 숨기기', onclick: () => TRPG.keeper.toggleHidden(character.id) }), make('button', { type: 'button', className: 'plain danger', textContent: '캐릭터 삭제', onclick: () => remove(character.id) }));
  }

  // ---------- 저장 ----------
  // 바뀐 항목만 모아 잠시 뒤 저장한다
  function queueChange(control) {
    const id = shownId;
    if (!store.canEdit(id)) return;
    (pending[id] ??= {})[control.id.slice(2)] = control.type === 'checkbox' ? control.checked : control.value;
    TRPG.app.showStatus('저장 대기 중'); clearTimeout(timers[id]); timers[id] = setTimeout(() => saveNow(id), SAVE_DELAY_MS); calculate();
  }
  // 한 시트에 한 번에 하나씩 저장하고, 실패하면 변경 내용을 보관한다
  async function saveNow(id) {
    clearTimeout(timers[id]);
    if (inFlight[id] || !pending[id]) return;
    const batch = inFlight[id] = pending[id]; delete pending[id];
    TRPG.app.showStatus('저장 중');
    try {
      const savedAt = await api.patchCharacter(id, batch), character = store.state.characters.get(id);
      if (character) { character.data = { ...character.data, ...batch }; character.updated_at = savedAt; if ('name' in batch) character.name = batch.name; }
      delete inFlight[id];
      if (pending[id]) saveNow(id); else TRPG.app.showStatus('저장됨');
      if ('name' in batch) TRPG.app.paint();
    } catch (error) {
      delete inFlight[id]; pending[id] = { ...batch, ...pending[id] };
      console.warn('[Sheet]', error?.code || '', error?.message || error);
      TRPG.app.showStatus('저장 실패: ' + TRPG.util.explain(error), () => saveNow(id));
    }
  }
  // 저장하지 않은 내용을 모두 보낼 때까지 기다린다. 사고팔기 전에 동전 칸을 맞추는 데 쓴다
  async function flush(id) {
    for (let attempt = 0; attempt < FLUSH_TRIES && (pending[id] || inFlight[id]); attempt++) { if (pending[id] && !inFlight[id]) await saveNow(id); else await new Promise(resolve => setTimeout(resolve, FLUSH_WAIT_MS)); }
    if (pending[id] || inFlight[id]) throw new Error('network: unsaved sheet');
  }
  // 다른 화면(특성, 주문, 레벨 올리기)이 바꾼 값을 시트에 넣고 바로 저장한다
  async function apply(id, patch) { if (!store.canEdit(id)) return; pending[id] = { ...pending[id], ...patch }; paint(); try { await flush(id); } catch { return; /* 저장 실패는 위쪽 상태 문구에 다시 시도 버튼과 함께 나온다 */ } paint(); }
  const saveAll = () => Object.keys(pending).forEach(saveNow);
  const hasUnsaved = () => Object.keys(pending).length + Object.keys(inFlight).length > 0;

  // 프로필 사진을 바꾸거나 지운다
  async function changePortrait(file) {
    const character = store.state.characters.get(shownId), button = byId('pickPortrait');
    button.disabled = true; TRPG.app.showStatus('사진 저장 중');
    try { character.avatar_path = await api.saveAvatar(character, file); TRPG.app.showStatus('사진 저장됨'); TRPG.app.paint(); }
    catch (error) { TRPG.app.showStatus('연결됨'); toast(error?.code === '22023' || error instanceof DOMException ? 'PNG, JPG, WEBP, GIF 사진(20MB 이하)만 넣을 수 있습니다' : TRPG.util.explain(error)); }
    button.disabled = false;
  }
  // 키퍼가 확인한 뒤 캐릭터를 삭제한다
  async function remove(id) {
    if (!await TRPG.dialogs.confirm(`"${store.characterName(id)}" 캐릭터와 이 캐릭터의 채팅방, 주사위 기록을 삭제할까요? 되돌릴 수 없습니다.`, '캐릭터 삭제')) return;
    try { clearTimeout(timers[id]); delete pending[id]; await api.deleteCharacter(store.state.characters.get(id)); TRPG.app.removeCharacter(id); toast('캐릭터를 삭제했습니다'); } catch (error) { report('Sheet', error); }
  }

  return { build, paint, flush, saveAll, hasUnsaved, apply, valuesOf };
})();
