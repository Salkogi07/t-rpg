'use strict';
// 룰북: 왼쪽 목차에서 장을 골라 읽고, 한국어나 영어로 모든 장을 한 번에 찾는다
// 내용은 js/data 폴더에 있고 룰 화면을 처음 열 때 불러온다. 새 장은 자료 파일에 더하고, 새 묶음은 GROUPS에 한 줄만 더한다
TRPG.rulebook = (() => {
  const CONDITIONS = [
    ['장님', 'blinded', '볼 수 없음. 시각이 필요한 판정은 자동 실패. 나를 향한 공격은 유리, 내 공격은 불리.'],
    ['매혹', 'charmed', '매혹한 상대를 공격하거나 해로운 효과의 대상으로 삼을 수 없음. 상대는 나와의 사회적 판정에 유리.'],
    ['귀머거리', 'deafened', '들을 수 없음. 청각이 필요한 판정은 자동 실패.'],
    ['공포', 'frightened', '원인이 보이는 동안 능력 판정과 공격에 불리. 스스로 원인에게 다가갈 수 없음.'],
    ['붙잡힘', 'grappled', '이동 속도 0. 붙잡은 상대가 아닌 대상을 공격하면 불리. 운동 또는 곡예 판정으로 벗어남.'],
    ['행동불능', 'incapacitated', '행동, 추가 행동, 반응행동 불가. 말할 수 없고 집중이 끊김. 우선권 굴림에 불리.'],
    ['투명', 'invisible', '내 공격과 우선권에 유리. 나를 향한 공격은 불리. 나를 볼 수 있는 상대에게는 공격 이점이 없음.'],
    ['마비', 'paralyzed', '행동불능, 이동 속도 0. 근력·민첩 내성 자동 실패. 나를 향한 공격은 유리하고, 5피트 안에서 맞으면 치명타.'],
    ['석화', 'petrified', '돌로 변해 행동불능, 이동 속도 0. 근력·민첩 내성 자동 실패, 나를 향한 공격은 유리. 모든 피해에 저항, 중독 면역.'],
    ['중독', 'poisoned', '공격 굴림과 능력 판정에 불리.'],
    ['넘어짐', 'prone', '기어서만 이동하거나 이동 속도의 절반을 써서 일어남. 내 공격은 불리. 5피트 안의 공격은 유리, 더 멀면 불리.'],
    ['포박', 'restrained', '이동 속도 0. 내 공격과 민첩 내성에 불리, 나를 향한 공격은 유리.'],
    ['충격', 'stunned', '행동불능. 근력·민첩 내성 자동 실패. 나를 향한 공격은 유리.'],
    ['무의식', 'unconscious', '행동불능에 넘어짐, 든 것을 떨어뜨림. 근력·민첩 내성 자동 실패. 나를 향한 공격은 유리하고, 5피트 안에서 맞으면 치명타.'],
  ];
  const BUDGET = [[50, 75, 100], [100, 150, 200], [150, 225, 400], [250, 375, 500], [500, 750, 1100], [600, 1000, 1400], [750, 1300, 1700], [1000, 1700, 2100], [1300, 2000, 2600], [1600, 2300, 3100], [1900, 2900, 4100], [2200, 3700, 4700], [2600, 4200, 5400], [2900, 4900, 6200], [3300, 5400, 7800], [3800, 6100, 9800], [4500, 7200, 11700], [5000, 8700, 14200], [5500, 10700, 17200], [6400, 13200, 22000]];
  const CREDIT = 'This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.';
  // [열쇠, 이름, 키퍼만 보는지]
  const PARTS = [['player', '플레이어'], ['keeper', '키퍼'], ['monster', '몬스터', true]], KEEPER_ONLY = new Set(PARTS.filter(([, , keeperOnly]) => keeperOnly).map(([key]) => key));
  // 목차의 묶음: 어느 탭에 나오는지와 이름
  const GROUPS = [
    { id: 'play', part: 'player', name: '게임 진행' }, { id: 'create', part: 'player', name: '캐릭터 만들기' }, { id: 'classes', part: 'player', name: '캐릭터 클래스' }, { id: 'origins', part: 'player', name: '배경과 종족' }, { id: 'feats', part: 'player', name: '재주' },
    { id: 'gear', part: 'player', name: '장비' }, { id: 'spells', part: 'player', name: '주문' }, { id: 'glossary', part: 'player', name: '룰 용어집' }, { id: 'run', part: 'keeper', name: '진행과 준비' }, { id: 'magicItems', part: 'keeper', name: '마법 물품' }, { id: 'monsters', part: 'monster', name: '몬스터 능력치표' },
  ];
  const DATA_FILES = ['rules-play', 'rules-character', 'class-details', 'subclasses', 'spells', 'rule-details', 'item-details', 'book-only'].map(name => `js/data/${name}.js`);
  const RESULT_PAGE = 30, SEARCH_DELAY_MS = 150, WIDE_COLUMNS = 5;
  const CLASS_NAMES = ['바드', '클레릭', '드루이드', '팔라딘', '레인저', '소서러', '워록', '위저드'], RARITIES = ['일반', '고급', '희귀', '매우 희귀', '전설', '아티팩트', '종류마다 다름'], FRACTIONS = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' };
  const CHALLENGE_BANDS = [[0, 0.5, '도전 지수 0~1/2'], [1, 2, '도전 지수 1~2'], [3, 4, '도전 지수 3~4'], [5, 8, '도전 지수 5~8'], [9, 12, '도전 지수 9~12'], [13, 30, '도전 지수 13 이상']];
  const loadedChapters = new Map();

  // ---------- 자료를 장으로 바꾸기 ----------
  // 항목은 [제목, 내용, 검색어, { tags, open }]. 내용은 글, 표 { head, rows }, 작은 글 { note }, 능력치표 { block }이나 그 배열이다
  const spellChapters = () => Array.from({ length: 10 }, (_, level) => ({ id: 'spell-' + level, group: 'spells', name: level ? `${level}레벨 주문` : '소마법', filter: { name: '클래스', options: CLASS_NAMES }, items: TRPG.spells.filter(spell => spell.level === level).sort(byName).map(spell => [spell.name,
    [{ note: `${spell.english} · ${spell.school} · ${spell.classes.join(', ')}` }, !spell.bookOnly && { note: `시전 ${spell.time} · 사거리 ${spell.range} · 구성요소 ${spell.components} · 지속 ${spell.duration}` }, spell.text, spell.upgrade && `높은 레벨: ${spell.upgrade}`], `${level ? level + '레벨 주문' : '소마법 cantrip'}`, { tags: spell.classes, spell: spell.name, detail: TRPG.ruleDetails.spells[spell.english], ...(spell.bookOnly && { noteKey: 'spell/' + spell.english }) }]) }));
  const magicItemChapters = () => [...new Set(TRPG.magicItems.map(item => item.kind))].map((kind, index) => ({ id: 'magic-item-' + index, group: 'magicItems', name: kind, filter: { name: '등급', options: RARITIES }, items: TRPG.magicItems.filter(item => item.kind === kind).sort(byName).map(item => [item.name,
    [{ note: [item.english, item.rarity, item.attunement].filter(Boolean).join(' · ') }, item.text], '마법 물품', { tags: item.rarity.split(' / '), detail: TRPG.itemDetails[item.english] }]) }));
  const monsterChapters = () => CHALLENGE_BANDS.map(([low, high, name], index) => ({ id: 'monster-' + index, group: 'monsters', name, items: TRPG.monsters.filter(({ challenge }) => challenge >= low && challenge <= high).sort((a, b) => a.challenge - b.challenge || byName(a, b)).map(monster => [monster.name,
    [{ note: `${monster.english} · 도전 지수 ${FRACTIONS[monster.challenge] ?? monster.challenge} (경험치 ${monster.xp.toLocaleString('ko-KR')}) · 방어도 ${monster.ac} · HP ${monster.hp} · 우선권 ${TRPG.util.signed(monster.initiative)}` }, { block: monster.english }], '몬스터 ' + (TRPG.statBlocks[monster.english]?.type || '')]) }));
  // 아이템 도감의 물품을 장비 장으로 보여 준다. 수치는 도감 한 곳에만 둔다
  const gearChapters = () => [{ id: 'gear-terms', group: 'gear', name: '무기 속성과 숙달', items: Object.entries(TRPG.catalog.TERMS).map(([name, text]) => [name, text, 'property mastery']) },
    // 마법 물품은 따로 묶음이 있으므로 장비 장에는 넣지 않는다
    ...Object.entries(TRPG.catalog.CATEGORIES).filter(([category]) => category !== 'magic').map(([category, name]) => { const list = TRPG.catalog.list.filter(item => item.category === category), groups = [...new Set(list.map(item => TRPG.catalog.GROUPS[item.group]))]; return { id: 'gear-' + category, group: 'gear', name, filter: groups.length > 1 && { name: '종류', options: groups }, items: list.map(item => [item.name,
      [{ note: `${item.english} · ${TRPG.catalog.GROUPS[item.group]} · ${TRPG.util.money(item.price)}${item.weight ? ' · ' + TRPG.util.pounds(item.weight) : ''}` }, item.facts.map(([title, value]) => `${title} ${value}`).join(' · '), item.text], item.terms.join(' '), { tags: [TRPG.catalog.GROUPS[item.group]], open: item.id }]) }; })];
  const byName = (a, b) => a.name.localeCompare(b.name, 'ko');

  // 자료 파일을 불러와 목차 순서대로 장을 만든다. 몬스터 자료는 키퍼일 때만 불러온다
  async function load(forKeeper) {
    if (loadedChapters.has(forKeeper)) return loadedChapters.get(forKeeper);
    await Promise.all([...DATA_FILES.map(TRPG.util.loadScript), forKeeper && TRPG.statBlock.load()]); TRPG.bookOnly.merge();
    const all = [...TRPG.playRules, ...TRPG.characterRules, ...gearChapters(), ...spellChapters(), ...magicItemChapters(), ...(forKeeper ? monsterChapters() : [])];
    for (const chapter of all) chapter.entries = chapter.items.map(([title, body, words = '', extra = {}]) => { const parts = [body].flat().filter(Boolean), detail = extra.detail ?? (chapter.group === 'feats' || chapter.id.startsWith('species-') ? TRPG.ruleDetails.traits[`${chapter.group === 'feats' ? 'feat' : 'species'}/${title}`] : undefined); return { chapter, title, parts, ...extra, detail, name: title.toLowerCase(), search: `${title} ${plain(parts)} ${words} ${chapter.name} ${detail ?? ''}`.toLowerCase() }; });
    const chapters = GROUPS.flatMap(group => all.filter(chapter => chapter.group === group.id)); loadedChapters.set(forKeeper, chapters); return chapters;
  }
  // 내용을 채팅과 검색에 쓰는 글로 바꾼다
  const plain = parts => parts.map(part => typeof part === 'string' ? part : part.rows ? [part.head, ...part.rows].map(row => row.join(' / ')).join('\n') : part.note || '').filter(Boolean).join('\n');

  // ---------- 화면 ----------
  // 룰북 화면을 만든다. share는 채팅에 올리는 함수, openItem은 아이템 도감을 여는 함수이며 없으면 버튼도 없다. sheet는 { level(영문 클래스), openFeature(열쇠), hasSpell, addSpell }로 내 시트와 잇는다. isKeeper가 참일 때만 몬스터 자료가 나온다
  function render(box, { share = null, openItem = null, isKeeper = () => false, sheet = null } = {}) {
    const { make, segments, report } = TRPG.util, button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className });
    const parts = make('div', { className: 'segments', role: 'group', ariaLabel: '룰 나누기' }), toc = make('nav', { className: 'ruleToc', ariaLabel: '룰 목차' }), page = make('div', { className: 'ruleMain' }), body = make('div', { className: 'ruleBody' }, toc, page);
    const search = make('input', { type: 'search', placeholder: '모든 룰에서 찾기 (예: 집중, 화염구, fireball)', ariaLabel: '룰 찾기', maxLength: 60 }), tocToggle = button('목차', () => setToc(!body.classList.contains('tocOpen')), 'plain tocToggle');
    let part = 'player', current = null, tag = 'all', shown = RESULT_PAGE, timer = null, chapters = null, visible = false;
    const groupsOf = value => GROUPS.filter(group => group.part === value), inGroup = group => chapters.filter(chapter => chapter.group === group.id), groupOf = chapter => GROUPS.find(group => group.id === chapter.group);

    // 좁은 화면에서 목차를 펴고 접는다
    function setToc(open) { body.classList.toggle('tocOpen', open); tocToggle.setAttribute('aria-expanded', open); }
    function table({ head, rows }) { return make('div', { className: 'ruleTable' }, make('table', {}, make('thead', {}, make('tr', {}, ...head.map(text => make('th', { textContent: text })))), make('tbody', {}, ...rows.map(row => make('tr', {}, ...row.map(text => make('td', { textContent: text }))))))); }
    // 능력치표는 펼칠 때 그린다
    function blockView(english) {
      const view = make('details', { className: 'ruleBlock' }, make('summary', { textContent: '능력치표 보기' }));
      view.addEventListener('toggle', () => { const data = TRPG.statBlock.find(english); if (view.open && view.children.length === 1 && data) view.append(TRPG.statBlock.render(data)); }); return view;
    }
    // 클래스 성장 표. 주문 슬롯을 레벨별 칸으로 나누고, 새 특성과 내 현재 레벨을 함께 보여 준다
    function growthTable({ growth, head, rows }) {
      const info = TRPG.characterClasses.find(({ english }) => english === growth), mine = sheet?.level(growth) ?? null, columns = Object.keys(info.growth), spells = !!info.slots, th = (text, options = {}) => make('th', { textContent: text, ...options }), cell = (value, className = '') => make('td', { textContent: value === '-' || !value ? '·' : value, className: `${className}${value === '-' || !value ? ' none' : ''}`.trim() });
      const top = info.slots ? Math.max(...info.slots.map(text => text.split('/').length)) : 0, { gains } = info;
      return make('div', { className: 'ruleTable growthTable' }, make('table', {}, make('thead', {}, make('tr', {}, ...['레벨', '새로 얻는 특성', ...columns].map(text => th(text, spells ? { rowSpan: 2 } : {})), spells && th('주문 레벨별 슬롯 수', { colSpan: top, className: 'slotHead' })), spells && make('tr', {}, ...Array.from({ length: top }, (_, index) => th(String(index + 1), { className: index ? '' : 'slotHead' })))),
        make('tbody', {}, ...rows.map(([level]) => { const slots = info.slots?.[level - 1].split('/') ?? []; return make('tr', { className: level === mine ? 'nowLevel' : '' }, make('td', {}, make('b', { textContent: level }), level === mine && make('small', { textContent: '지금' })), make('td', { className: 'gains', textContent: gains[level - 1] }), ...columns.map(name => cell(info.growth[name][level - 1])), ...Array.from({ length: top }, (_, index) => cell(slots[index], index ? '' : 'slotHead'))); }))));
    }
    const partView = value => typeof value === 'string' ? TRPG.ruleText.brief(value) : value.growth ? growthTable(value) : value.rows ? table(value) : value.block ? blockView(value.block) : make('p', { className: 'ruleNote', textContent: value.note });
    // 내 시트에 주문을 넣는 버튼. 이미 있으면 눌리지 않는다
    function spellButton(name) { if (!sheet.canAddSpell()) return null; const has = sheet.hasSpell(name), node = button(has ? '시트에 있음' : '내 시트에 추가', () => { sheet.addSpell(name); node.textContent = '시트에 있음'; node.disabled = true; }, 'plain share'); node.disabled = has; return node; }
    // 클래스 특성을 카드로 만든다. 자세히 보기를 누르면 전체 설명이 펼쳐진다
    function featureArticle(entry, withChapter) {
      const { english, title, level, subclass } = entry.feature, detail = TRPG.classDetails[english]?.[title], view = detail && TRPG.ruleText.detailToggle(detail), key = `${english}/${title}`; if (view) view.button.classList.add('share');
      return make('article', { className: 'featureCard', dataset: { feature: key } }, withChapter && button(`${groupOf(entry.chapter).name} / ${entry.chapter.name}`, () => openChapter(entry.chapter), 'rulePath'), make('div', { className: 'featureTop' }, make('span', { className: 'levelTag', textContent: level + '레벨' }), make('h3', { textContent: title }), subclass && make('small', { textContent: subclass })), ...entry.parts.flatMap(partView),
        make('div', { className: 'ruleTools' }, view && view.button, sheet?.hasFeature(key) && button('시트에서 보기', () => sheet.openFeature(key), 'plain share'), share && button('채팅에 올리기', () => share(`[룰] ${entry.title}\n${plain(entry.parts)}`), 'plain share')), view && view.place);
    }
    // 항목 하나를 만든다. 찾기 결과에는 어느 장인지 함께 보여 준다
    function article(entry, withChapter = false) {
      if (entry.feature) return featureArticle(entry, withChapter);
      const view = entry.detail && TRPG.ruleText.detailToggle(entry.detail); if (view) view.button.classList.add('share');
      const wide = entry.parts.some(value => value.rows && value.head.length >= WIDE_COLUMNS);
      return make('article', { className: wide ? 'wideRule' : '' }, withChapter && button(`${groupOf(entry.chapter).name} / ${entry.chapter.name}`, () => openChapter(entry.chapter), 'rulePath'), make('h3', { textContent: entry.title }), ...(entry.noteKey ? [TRPG.bookNotes.panel(entry.noteKey, entry.title)] : entry.parts.flatMap(partView)),
        (view || share || (openItem && entry.open)) && make('div', { className: 'ruleTools' }, view && view.button, sheet && entry.spell && spellButton(entry.spell), share && !entry.noteKey && button('채팅에 올리기', () => share(`[룰] ${entry.title}\n${plain(entry.parts)}`), 'plain share'), openItem && entry.open && button('도감에서 보기', () => openItem(entry.open), 'plain share')), view && view.place);
    }
    // 장을 열고 맨 위로 옮긴다
    function openChapter(chapter) { current = chapter; part = groupOf(chapter).part; tag = 'all'; search.value = ''; paint(); setToc(false); body.scrollIntoView({ block: 'start' }); }
    function paintToc() {
      const link = chapter => { const node = button(chapter.name, () => openChapter(chapter), 'tocLink'); if (chapter === current) node.setAttribute('aria-current', 'page'); return node; };
      toc.replaceChildren(...groupsOf(part).map(group => { const list = inGroup(group); return make('details', { open: list.includes(current) || groupsOf(part).length === 1 }, make('summary', { textContent: group.name }), ...list.map(link)); }));
    }
    // 고른 장을 보여 준다. 앞뒤 장으로 넘길 수 있다
    function paintChapter() {
      const list = groupsOf(part).flatMap(inGroup), index = list.indexOf(current), { filter } = current, entries = current.entries.filter(entry => tag === 'all' || entry.tags?.includes(tag));
      const chip = (value, label) => { const node = button(label, () => { tag = value; paintChapter(); }, 'chipPick'); node.setAttribute('aria-pressed', value === tag); return node; }, step = (chapter, text) => chapter && button(text + chapter.name, () => openChapter(chapter));
      page.replaceChildren(make('p', { className: 'rulePathNow', textContent: groupOf(current).name }), make('h2', { textContent: current.name }), filter ? make('div', { className: 'chips', role: 'group', ariaLabel: filter.name + ' 고르기' }, chip('all', '전체'), ...filter.options.filter(value => current.entries.some(entry => entry.tags?.includes(value))).map(value => chip(value, value))) : '',
        entries.length > 12 ? make('p', { className: 'cap', textContent: `${entries.length}개` }) : '', make('div', { className: 'ruleItems' + (entries.some(entry => entry.feature) ? ' featureItems' : '') }, ...entries.map(entry => article(entry))), make('div', { className: 'ruleSteps' }, step(list[index - 1], '이전: '), step(list[index + 1], '다음: ')));
    }
    // 찾는 말이 제목에 있는 항목을 먼저 보여 준다. 탭과 상관없이 모든 장에서 찾는다
    function paintResults(words) {
      const found = chapters.flatMap(chapter => chapter.entries).filter(entry => words.every(word => entry.search.includes(word) || (entry.noteKey && TRPG.bookNotes.textOf(entry.noteKey).toLowerCase().includes(word)))), phrase = words.join(' '), rank = entry => entry.name === phrase ? 0 : words.every(word => entry.name.includes(word)) ? 1 : 2; found.sort((a, b) => rank(a) - rank(b));
      page.replaceChildren(make('h2', { textContent: found.length ? `찾은 룰 ${found.length}개` : '찾는 룰이 없습니다' }), found.length ? '' : make('p', { textContent: '다른 낱말이나 영어 이름으로 찾아 보세요.' }), make('div', { className: 'ruleItems' }, ...found.slice(0, shown).map(entry => article(entry, true))), found.length > shown ? button('더 보기', () => { shown += RESULT_PAGE; paintResults(words); }) : '');
    }
    function paint() {
      segments(parts, PARTS.filter(([key]) => isKeeper() || !KEEPER_ONLY.has(key)).map(([key, name]) => [key, name]), part, value => { part = value; current = groupsOf(value).flatMap(inGroup)[0]; tag = 'all'; search.value = ''; paint(); });
      if (!chapters) return;
      current ??= groupsOf(part).flatMap(inGroup)[0]; paintToc(); const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean); if (words.length) paintResults(words); else paintChapter();
    }
    search.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { shown = RESULT_PAGE; setToc(false); paint(); }, SEARCH_DELAY_MS); };
    // 룰 화면이 보일 때 부른다. 역할에 맞는 자료를 불러오며, 그 사이 역할이 바뀌었으면 버린다
    async function open() {
      visible = true; if (chapters) return; const forKeeper = isKeeper(); page.replaceChildren(make('p', { textContent: '룰을 불러오는 중입니다.' }));
      try { const list = await load(forKeeper); if (forKeeper !== isKeeper()) return; chapters = list; paint(); } catch (error) { page.replaceChildren(make('p', { textContent: '룰을 불러오지 못했습니다.' }), button('다시 시도', open)); report('Rulebook', error); }
    }
    // 역할이 바뀌면 그 역할에 맞는 탭과 자료로 새로 그린다
    function show(value) { part = value; current = chapters = null; tag = 'all'; search.value = ''; toc.replaceChildren(); page.replaceChildren(); paint(); if (visible) open(); }
    // 다른 화면에서 고른 특성이나 주문을 바로 연다. kind는 영문 클래스 이름이나 'spell'이다
    async function openEntry(kind, title) {
      await open(); if (!chapters) return; const entry = chapters.flatMap(chapter => chapter.entries).find(item => kind === 'spell' ? item.spell === title : item.feature?.english === kind && item.feature.title === title); if (!entry) return;
      openChapter(entry.chapter); const heading = [...page.querySelectorAll('h3')].find(node => node.textContent === entry.title || (entry.feature && node.textContent === title)), node = heading?.closest('article'); if (!node) return; node.classList.add('foundRule'); node.scrollIntoView({ block: 'center' });
    }
    setToc(false); box.replaceChildren(make('div', { className: 'ruleTop' }, parts, make('div', { className: 'ruleFind' }, tocToggle, search)), body, make('footer', {}, make('p', { textContent: '한국어 요약과 용어는 비공식 번역입니다. 세부 예외는 공식 룰을 확인해 주세요.' }), make('p', { textContent: CREDIT, lang: 'en' })));
    show('player'); return { show, open, openEntry };
  }

  return { CONDITIONS, BUDGET, render };
})();
