'use strict';
// 클래스 특성 계산: 시트의 클래스와 레벨로 가진 특성, 남은 횟수, 주사위, 주문 슬롯을 구한다. 화면은 만들지 않는다
// 새 횟수나 주사위는 아래 표에 한 줄만 더하면 된다
TRPG.classFeatures = (() => {
  const { rules } = TRPG, { signed, loadScript } = TRPG.util;
  const DATA_FILES = ['rules-character', 'class-details', 'subclasses', 'spells', 'rule-details', 'book-only'].map(name => `js/data/${name}.js`), LAST_LEVEL = 20;
  const POINTS = '점', EPIC_LEVEL = 19, SUBCLASS_LEVEL = 3;
  let ready = false;

  // 룰 자료를 한 번만 불러온다
  async function load() { await Promise.all(DATA_FILES.map(loadScript)); TRPG.bookOnly.merge(); ready = true; }

  // 시트에 적힌 클래스를 찾는다. 두 클래스가 함께 적혀 있으면(멀티클래스) 알 수 없으므로 null
  function classOf(data) {
    const written = String(data?.class ?? '').toLowerCase(), found = ready ? TRPG.characterClasses.filter(({ name, english }) => written.includes(name) || written.includes(english.toLowerCase())) : [];
    return found.length === 1 ? found[0] : null;
  }
  const levelOf = data => { const level = rules.toNumber(data?.level); return level >= 1 && level <= LAST_LEVEL ? level : null; };
  // 성장 표의 숫자를 읽는다. 없으면 0
  const growthOf = (info, column, level) => { const value = info.growth[column]?.[level - 1]; return value === undefined || value === '-' ? 0 : rules.toNumber(value) ?? value; };
  // 계산에 자주 쓰는 값을 모은다
  function contextOf(data) { const { final } = rules.derive(data), info = classOf(data), level = levelOf(data) ?? 1; return { data, info, level, prof: final.prof ?? 2, mod: key => final[key + 'Mod'] ?? 0, column: name => info ? growthOf(info, name, level) : 0 }; }

  // ---------- 횟수 ----------
  const once = () => 1, atLeastOne = key => context => Math.max(1, context.mod(key)), all = max => max;
  // 특성마다 { max: 최대 횟수, short: 짧은 휴식에 회복하는 수, unit: 단위, name: 여러 개일 때 이름 }. 긴 휴식에는 모두 회복한다
  const USES = {
    'Barbarian/분노': [{ max: context => context.column('분노'), short: () => 1 }], 'Barbarian/지속되는 분노': [{ max: once }], 'Barbarian/위협적인 존재감': [{ max: once }],
    'Bard/바드의 영감': [{ max: atLeastOne('cha'), short: (max, { level }) => level >= 5 ? max : 0 }],
    'Cleric/신성 변환': [{ max: context => context.column('신성 변환'), short: () => 1 }], 'Cleric/신의 개입': [{ max: once }],
    'Druid/야생 변신': [{ max: context => context.column('야생 변신'), short: () => 1 }], 'Druid/야생의 부활': [{ max: once, name: '1레벨 슬롯 얻기' }], 'Druid/대드루이드': [{ max: once, name: '자연의 마법사' }], 'Druid/자연의 회복': [{ max: once, name: '슬롯 없이 시전' }, { max: once, name: '슬롯 회복' }],
    'Fighter/재기': [{ max: context => context.column('재기'), short: () => 1 }], 'Fighter/행동 연쇄': [{ max: ({ level }) => level >= 17 ? 2 : 1, short: all }], 'Fighter/불굴': [{ max: ({ level }) => level >= 17 ? 3 : level >= 13 ? 2 : 1 }],
    'Monk/몽크의 집중': [{ max: ({ level }) => level, short: all, unit: POINTS }], 'Monk/신비한 대사': [{ max: once }], 'Monk/온전한 몸': [{ max: atLeastOne('wis') }],
    'Paladin/치유의 손길': [{ max: ({ level }) => level * 5, unit: POINTS }], 'Paladin/팔라딘의 강타': [{ max: once, name: '슬롯 없이 시전' }], 'Paladin/신성 변환': [{ max: context => context.column('신성 변환'), short: () => 1 }], 'Paladin/충직한 군마': [{ max: once, name: '슬롯 없이 시전' }], 'Paladin/신성한 후광': [{ max: once }],
    'Ranger/숙적': [{ max: context => context.column('숙적 횟수'), name: '슬롯 없이 시전' }], 'Ranger/지치지 않음': [{ max: atLeastOne('wis') }], 'Ranger/자연의 장막': [{ max: atLeastOne('wis') }],
    'Rogue/행운의 일격': [{ max: once, short: all }],
    'Sorcerer/타고난 마법': [{ max: () => 2 }], 'Sorcerer/마법의 샘': [{ max: context => context.column('마법 점수'), unit: POINTS }], 'Sorcerer/마법 회복': [{ max: once }], 'Sorcerer/용의 날개': [{ max: once }], 'Sorcerer/용의 동료': [{ max: once, name: '슬롯 없이 시전' }],
    'Warlock/마법의 교활함': [{ max: once }], 'Warlock/후원자와 접촉': [{ max: once }], 'Warlock/신비한 비전': [[11, 6], [13, 7], [15, 8], [17, 9]].map(([from, spell]) => ({ max: ({ level }) => level >= from ? 1 : 0, name: `${spell}레벨 주문` })), 'Warlock/어둠의 행운': [{ max: atLeastOne('cha') }], 'Warlock/지옥 관통': [{ max: once }],
    'Wizard/비전 회복': [{ max: once }], 'Wizard/대표 주문': [{ max: once, short: all, name: '첫 번째 주문' }, { max: once, short: all, name: '두 번째 주문' }],
    'species/숨결 무기': [{ max: ({ prof }) => prof }], 'species/돌 감각': [{ max: ({ prof }) => prof }], 'species/거인의 혈통': [{ max: ({ prof }) => prof }], 'species/아드레날린': [{ max: ({ prof }) => prof, short: all }], 'species/끈질긴 인내': [{ max: once }], 'species/용의 비행': [{ max: ({ level }) => level >= 5 ? 1 : 0 }], 'species/거대한 모습': [{ max: ({ level }) => level >= 5 ? 1 : 0 }],
  };

  // ---------- 주사위 ----------
  const steps = (level, ...pairs) => pairs.reduce((value, [from, next]) => level >= from ? next : value, null), dice = (count, sides, bonus = 0) => `${count}d${sides}${bonus ? signed(bonus) : ''}`;
  const sidesOf = die => Number(String(die).replace(/^\d*d/, '')) || 6, countOf = value => Math.max(1, Math.min(30, value));
  // 특성마다 [굴림 이름, 굴림 식을 만드는 함수] 목록
  const ROLLS = {
    'Barbarian/잔혹한 일격': [['추가 피해', ({ level }) => dice(level >= 17 ? 2 : 1, 10)]], 'Barbarian/광란': [['추가 피해', context => dice(countOf(Number(context.column('분노 피해')) || 2), 6)]],
    'Bard/바드의 영감': [['영감 주사위', context => dice(1, sidesOf(context.column('영감 주사위')))]],
    'Cleric/신성 변환': [['신성한 불씨', context => dice(steps(context.level, [1, 1], [7, 2], [13, 3], [18, 4]), 8, context.mod('wis'))]], 'Cleric/언데드 그슬리기': [['광휘 피해', context => dice(countOf(context.mod('wis')), 8)]], 'Cleric/축복받은 일격': [['신성한 일격', ({ level }) => dice(level >= 14 ? 2 : 1, 8)]],
    'Druid/원소의 분노': [['원초의 일격', ({ level }) => dice(level >= 15 ? 2 : 1, 8)]], 'Druid/대지의 도움': [['피해와 회복', ({ level }) => dice(steps(level, [1, 2], [10, 3], [14, 4]), 6)]],
    'Fighter/재기': [['재기 회복', ({ level }) => dice(1, 10, level)]], 'Fighter/전술적 사고': [['전술적 사고', () => dice(1, 10)]],
    'Monk/무술': [['맨손 피해', context => dice(1, sidesOf(context.column('무술 주사위')), context.mod('dex'))]], 'Monk/신비한 대사': [['회복', context => dice(1, sidesOf(context.column('무술 주사위')), context.level)]], 'Monk/공격 비껴내기': [['줄이는 피해', context => dice(1, 10, context.mod('dex') + context.level)], ['되돌린 피해', context => dice(2, sidesOf(context.column('무술 주사위')), context.mod('dex'))]], 'Monk/온전한 몸': [['회복', context => dice(1, sidesOf(context.column('무술 주사위')), context.mod('wis'))]], 'Monk/떨리는 손': [['역장 피해', () => dice(10, 12)]],
    'Paladin/광휘의 일격': [['광휘 피해', () => dice(1, 8)]],
    'Ranger/지치지 않음': [['임시 HP', context => dice(1, 8, context.mod('wis'))]], 'Ranger/사냥꾼의 먹이': [['거인 살해자', () => dice(1, 8)]],
    'Rogue/기습 공격': [['기습 공격 피해', context => String(context.column('기습 공격'))]],
    'Warlock/어둠의 행운': [['더하는 값', () => dice(1, 10)]], 'Warlock/지옥 관통': [['정신 피해', () => dice(8, 10)]],
    'species/숨결 무기': [['숨결 피해', ({ level }) => dice(steps(level, [1, 1], [5, 2], [11, 3], [17, 4]), 10)]],
  };
  // 지금 능력치로 계산한 값. 시트의 특성 목록에 함께 보여 준다
  const atLeast = (value, low) => Math.max(low, value);
  const NOW = {
    'Barbarian/분노': context => ['분노 피해', signed(Number(context.column('분노 피해')) || 2)], 'Barbarian/위협적인 존재감': context => ['내성 DC', String(8 + context.mod('str') + context.prof)], 'Cleric/신성한 직분': context => ['기적술사 보너스', signed(atLeast(context.mod('wis'), 1))], 'Cleric/생명 보존': ({ level }) => ['나눠 줄 HP', String(level * 5)], 'Druid/원초의 직분': context => ['마법사 보너스', signed(atLeast(context.mod('wis'), 1))],
    'Druid/야생 변신': ({ level }) => ['지금 변신', `도전 지수 ${level >= 8 ? '1' : level >= 4 ? '1/2' : '1/4'} 이하, ${Math.floor(level / 2)}시간`], 'Monk/몽크의 집중': context => ['내성 DC', String(8 + context.mod('wis') + context.prof)], 'Paladin/보호의 오라': context => ['내성 보너스', signed(atLeast(context.mod('cha'), 1))], 'Paladin/신성한 무기': context => ['명중 보너스', signed(atLeast(context.mod('cha'), 1))],
    'Rogue/교활한 일격': context => ['내성 DC', String(8 + context.mod('dex') + context.prof)], 'Sorcerer/마법 회복': ({ level }) => ['회복 한도', `${Math.floor(level / 2)}점`], 'Wizard/비전 회복': ({ level }) => ['회복 한도', `슬롯 레벨 합 ${Math.ceil(level / 2)}`], 'Warlock/어둠의 축복': context => ['임시 HP', String(atLeast(context.mod('cha') + context.level, 1))], 'species/숨결 무기': context => ['내성 DC', String(8 + context.mod('con') + context.prof)],
  };

  // ---------- 특성 목록 ----------
  const customOf = data => Array.isArray(data?.customFeatures) ? data.customFeatures.filter(item => item && typeof item.name === 'string') : [];
  const usedMap = data => data?.featureUses && typeof data.featureUses === 'object' && !Array.isArray(data.featureUses) ? data.featureUses : {};
  const squeeze = text => String(text ?? '').toLowerCase().replace(/\s+/g, '');
  // 이 클래스의 서브클래스를 { name, english, isFree }로 돌려준다. 첫 번째만 무료 룰에 특성이 있다
  const subclassesOf = info => (TRPG.subclasses[info.english] ?? [[info.subclass, '']]).map(([name, english, ...others], index) => ({ name, english, isFree: index === 0, labels: [name, english, ...others].map(squeeze).filter(Boolean) }));
  // 적힌 이름이 어느 서브클래스인지 찾는다. "생명영역"처럼 다르게 적어도 가장 길게 맞는 것을 고른다
  function subclassOf(info, written) {
    const text = squeeze(written), best = subclassesOf(info).map(option => ({ option, size: Math.max(0, ...option.labels.filter(label => text.includes(label)).map(label => label.length)) })).sort((a, b) => b.size - a.size)[0];
    return text && best.size ? best.option : null;
  }
  const isFreeSubclass = (info, written) => subclassOf(info, written)?.isFree === true;
  const hasSubclass = (data, info) => isFreeSubclass(info, data?.subclass);
  // 서브클래스 특성을 얻는 레벨
  const subclassLevels = info => [...new Set(info.features.filter(({ subclass }) => subclass).map(({ level }) => level))];
  // 남은 횟수를 계산한다
  function usesOf(key, data, context) {
    return (USES[key] ?? []).map((rule, index) => { const max = Number(rule.max(context)) || 0, id = `${key}#${index}`; return { id, max, name: rule.name ?? '', unit: rule.unit ?? '회', left: Math.max(0, max - (Number(usedMap(data)[id]) || 0)), short: rule.short ? rule.short(max, context) : 0 }; }).filter(({ max }) => max > 0);
  }
  // 특성 하나에 횟수, 주사위, 지금 수치를 붙인다
  function enrich(feature, data, context) { return { ...feature, uses: usesOf(feature.key, data, context), rolls: (ROLLS[feature.key] ?? []).map(([name, formula]) => ({ name, formula: formula(context) })), now: NOW[feature.key]?.(context) ?? null }; }
  // 클래스와 서브클래스 특성 중 이 레벨까지 얻은 것
  function classList(info, level, withSubclass) { return info.features.filter(feature => feature.level <= level && (withSubclass || !feature.subclass)).map(feature => ({ key: `${info.english}/${feature.title}`, title: feature.title, level: feature.level, text: feature.text, detail: TRPG.classDetails[info.english]?.[feature.title] ?? '', source: feature.subclass ? 'subclass' : 'class' })); }
  // 종족 이름과 재주 칸에 적힌 이름으로 룰 자료를 찾는다. 표로 된 내용은 parts에 그대로 둔다
  function originList(data) {
    const species = String(data.species ?? '').trim(), written = String(data.feats ?? '').split(/[\n,·]/).map(line => line.trim()).filter(Boolean), chapters = TRPG.characterRules;
    const traits = species ? chapters.find(({ id, name }) => id.startsWith('species-') && species.includes(name))?.items.slice(1) ?? [] : [], feats = chapters.filter(({ group }) => group === 'feats').flatMap(({ items }) => items), found = written.map(line => feats.filter(([title]) => line.startsWith(title)).sort(([one], [two]) => two.length - one.length)[0]).filter(Boolean);
    const convert = (kind, [title, body, , extra]) => ({ bookOnly: !!extra?.bookOnly, key: extra?.noteKey ?? `${kind}/${title}`, title, level: null, text: typeof body === 'string' ? body : '', table: typeof body === 'string' ? null : body, detail: TRPG.ruleDetails.traits[`${kind}/${title}`] ?? '', source: 'origin' });
    return [...traits.map(item => convert('species', item)), ...[...new Set(found)].map(item => convert('feat', item))];
  }
  // 무료 룰에 없는 서브클래스는 얻은 레벨마다 책을 보고 적을 칸을 만든다
  function bookSubclassList(data, info, level) {
    const written = String(data.subclass ?? '').trim(); if (!written || isFreeSubclass(info, written)) return []; const known = subclassOf(info, written);
    return subclassLevels(info).filter(from => from <= level).map(from => ({ key: `subclass/${known?.english ?? written.slice(0, 60)}/${from}`, title: `${known?.name ?? written.slice(0, 40)} ${from}레벨 특성`, level: from, text: '', detail: '', source: 'subclass', bookOnly: true }));
  }
  // 시트의 모든 특성을 모은다: 클래스, 서브클래스, 종족과 재주, 직접 적은 것
  function listFor(data) {
    if (!ready) return []; const context = contextOf(data), { info } = context, level = levelOf(data);
    const own = customOf(data).map(item => { const max = Math.max(0, Math.min(99, Number(item.max) || 0)), id = `custom/${item.id}#0`; return { key: `custom/${item.id}`, title: item.name, level: rules.toNumber(item.level), text: String(item.text ?? ''), detail: '', source: 'custom', custom: item, rolls: [], now: null, uses: max ? [{ id, max, name: '', unit: '회', left: Math.max(0, max - (Number(usedMap(data)[id]) || 0)), short: item.recover === 'short' ? max : 0 }] : [] }; });
    return [...(info && level ? [...classList(info, level, hasSubclass(data, info)), ...bookSubclassList(data, info, level)] : []), ...originList(data)].map(feature => enrich(feature, data, context)).concat(own);
  }

  // ---------- 바꾸기 ----------
  // 횟수를 쓰거나(음수) 되돌린(양수) 저장 내용을 만든다
  function spend(data, use, amount) { const left = Math.max(0, Math.min(use.max, use.left + amount)); return { featureUses: { ...usedMap(data), [use.id]: use.max - left } }; }
  // 짧은 휴식으로 회복하는 횟수를 모은다. 워록은 계약 슬롯도 회복한다
  function shortRest(data) {
    const used = { ...usedMap(data) }, patch = {};
    for (const use of listFor(data).flatMap(({ uses }) => uses)) if (use.short) used[use.id] = Math.max(0, use.max - use.left - use.short);
    patch.featureUses = used; if (classOf(data)?.english === 'Warlock') for (const key in data) if (/^slot\dused\d$/.test(key) && data[key] === true) patch[key] = false;
    return patch;
  }

  // ---------- 주문 ----------
  // 이 레벨의 주문 슬롯 수를 1~9레벨 순서로 돌려준다. 주문을 쓰지 않는 클래스면 null
  function slotsOf(info, level) {
    if (info.english === 'Warlock') { const slots = Array(9).fill(0); slots[growthOf(info, '슬롯 레벨', level) - 1] = growthOf(info, '계약 슬롯', level); return slots; }
    if (!info.slots) return null; const counts = info.slots[level - 1].split('/').map(Number); return Array.from({ length: 9 }, (_, index) => counts[index] ?? 0);
  }
  // 슬롯이 있는 가장 높은 주문 레벨
  const topSpellLevel = (info, level) => (slotsOf(info, level) ?? []).reduce((top, count, index) => count ? index + 1 : top, 0);
  const FIXED_GRANTS = { 'Druid/드루이드어': [['동물과 대화', 1]], 'Paladin/팔라딘의 강타': [['신성한 강타', 2]], 'Paladin/충직한 군마': [['군마 찾기', 5]], 'Ranger/숙적': [['사냥꾼의 징표', 1]], 'Warlock/후원자와 접촉': [['이계 접촉', 9]], 'Bard/창조의 말': [['권능의 말: 치유', 20], ['권능의 말: 죽음', 20]] };
  // 특성 때문에 항상 준비되는 주문을 [이름, 얻는 레벨]로 모은다. 준비 주문 수에는 넣지 않는다
  function grantedSpells(info, level, withSubclass) {
    return classList(info, level, withSubclass).flatMap(({ key, title, detail }) => [...(FIXED_GRANTS[key] ?? []), ...(/주문$/.test(title) ? [...detail.matchAll(/^- (\d+)레벨: (.+)$/gm)].flatMap(([, from, names]) => names.split(', ').map(name => [name, Number(from)])) : [])]).filter(([, from]) => from <= level);
  }

  return { load, isReady: () => ready, classOf, levelOf, growthOf, contextOf, listFor, classList, hasSubclass, subclassesOf, isFreeSubclass, subclassLevels, customOf, spend, shortRest, slotsOf, topSpellLevel, grantedSpells, LAST_LEVEL, SUBCLASS_LEVEL, EPIC_LEVEL };
})();
