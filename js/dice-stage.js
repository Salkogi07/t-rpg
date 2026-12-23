'use strict';
// 주사위 3D 연출. 결과 값은 서버에서 받은 것만 사용하며 여기서는 그리기만 한다
TRPG.diceStage = (() => {
  const { byId, make, signed, remember } = TRPG.util;
  const COLORS = {
    wine: ['#8c1c42', '#ffd9e4', '#fff'], white: ['#e9e6e1', '#fff', '#24121a'], black: ['#2b2b33', '#8d8d9c', '#fff'], red: ['#c62828', '#ffc9c4', '#fff'],
    orange: ['#e0701a', '#ffe0c2', '#fff'], yellow: ['#e8b90c', '#fff4c2', '#2a2000'], green: ['#23803f', '#c4f0d0', '#fff'], sky: ['#3ba7dc', '#dcf3ff', '#06283a'], blue: ['#2450b8', '#c9d8ff', '#fff'], purple: ['#6a35b0', '#e2d0ff', '#fff'],
  };
  const COLOR_NAMES = { wine: '와인', white: '흰색', black: '검은색', red: '빨간색', orange: '오렌지', yellow: '노란색', green: '초록색', sky: '하늘색', blue: '파란색', purple: '보라색' };
  const ROLL_MS = 1500, HOLD_MS = 1900, FADE_MS = 400, QUEUE_LIMIT = 3;

  // ---------- 벡터 계산 ----------
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const unit = a => scale(a, 1 / Math.hypot(...a));
  const apply = (m, v) => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
  const multiply = (a, b) => { const columns = [0, 1, 2].map(i => [b[0][i], b[1][i], b[2][i]]); return a.map(row => columns.map(column => dot(row, column))); };
  // 축과 각도로 회전 행렬을 만든다
  function rotation([x, y, z], angle) {
    const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
    return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
  }

  // ---------- 주사위 모양 ----------
  const g = (1 + Math.sqrt(5)) / 2, signs = [-1, 1];
  const cyclic = make3 => signs.flatMap(a => signs.flatMap(b => { const [x, y, z] = make3(a, b); return [[x, y, z], [y, z, x], [z, x, y]]; }));
  const cube = signs.flatMap(x => signs.flatMap(y => signs.map(z => [x, y, z])));
  const VERTICES = {
    4: [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]], 6: cube,
    8: [0, 1, 2].flatMap(axis => signs.map(sign => [0, 1, 2].map(i => i === axis ? sign : 0))),
    10: [[0, 0, 1.15], [0, 0, -1.15], ...Array.from({ length: 10 }, (_, i) => [Math.cos(i * Math.PI / 5), Math.sin(i * Math.PI / 5), (i % 2 ? 1 : -1) * 1.15 * (1 - Math.cos(Math.PI / 5)) / (1 + Math.cos(Math.PI / 5))])],
    12: [...cube, ...cyclic((a, b) => [0, a / g, b * g])], 20: cyclic((a, b) => [0, a, b * g]),
  };
  const shapes = {};
  // 꼭짓점에서 바깥 면을 찾아 면 목록을 만든다 (종류마다 한 번만 계산)
  function shapeFor(sides) {
    const kind = VERTICES[sides] ? sides : sides === 100 ? 10 : 20;
    if (shapes[kind]) return shapes[kind];
    const longest = Math.max(...VERTICES[kind].map(v => Math.hypot(...v))), points = VERTICES[kind].map(v => scale(v, 1 / longest));
    const faces = [];
    for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) for (let k = j + 1; k < points.length; k++) {
      let normal = cross(minus(points[j], points[i]), minus(points[k], points[i]));
      if (Math.hypot(...normal) < 1e-6) continue;
      normal = unit(normal); let distance = dot(normal, points[i]);
      if (distance < 0) { normal = scale(normal, -1); distance = -distance; }
      if (points.some(p => dot(normal, p) > distance + 1e-6) || faces.some(face => dot(face.normal, normal) > 1 - 1e-6)) continue;
      const corners = points.filter(p => Math.abs(dot(normal, p) - distance) < 1e-6), center = scale(normal, distance);
      const top = corners.reduce((best, p) => Math.hypot(...minus(p, center)) > Math.hypot(...minus(best, center)) + 1e-6 ? p : best);
      const flat = kind === 6 ? minus(corners[1], corners[0]) : minus(top, center);
      const up = unit(minus(flat, scale(normal, dot(flat, normal)))), right = cross(up, normal);
      const angle = p => Math.atan2(dot(minus(p, center), up), dot(minus(p, center), right));
      faces.push({ normal, center, up, right, corners: corners.sort((a, b) => angle(a) - angle(b)) });
    }
    const textSize = { 4: .5, 6: .62, 8: .42, 10: .36, 12: .4, 20: .3 }[kind];
    return shapes[kind] = { kind, faces, textSize };
  }

  // 색을 밝기에 맞게 섞는다
  function shade(hex, amount) {
    const value = parseInt(hex.length === 4 ? hex.replace(/#(.)(.)(.)/, '$1$1$2$2$3$3') : hex.slice(1), 16);
    const mix = channel => Math.round(amount < 1 ? channel * amount : channel + (255 - channel) * (amount - 1));
    return `rgb(${mix(value >> 16)},${mix(value >> 8 & 255)},${mix(value & 255)})`;
  }

  const canvas = byId('diceStage'), context = canvas.getContext('2d'), banner = byId('diceBanner');
  const light = unit([-.45, .65, .8]);
  let pixelRatio = 1;

  // 주사위 하나를 주어진 방향과 위치로 그린다
  function drawDie(die, matrix, x, y, size, alpha) {
    const [base, edge, ink] = die.colors;
    context.globalAlpha = alpha; context.lineJoin = 'round';
    die.shape.faces.forEach((face, index) => {
      const normal = apply(matrix, face.normal);
      if (normal[2] <= 0.01) return;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.beginPath();
      face.corners.forEach((corner, i) => { const p = apply(matrix, corner); context[i ? 'lineTo' : 'moveTo'](x + p[0] * size, y - p[1] * size); });
      context.closePath();
      const glow = Math.max(0, dot(normal, light));
      context.fillStyle = shade(base, .42 + glow * .62 + Math.pow(glow, 14) * .35); context.fill();
      context.strokeStyle = edge; context.lineWidth = Math.max(1, size * .022); context.stroke();
      if (normal[2] < .25) return;
      const center = apply(matrix, face.center), right = apply(matrix, face.right), up = apply(matrix, face.up);
      context.setTransform(right[0] * pixelRatio, -right[1] * pixelRatio, -up[0] * pixelRatio, up[1] * pixelRatio, (x + center[0] * size) * pixelRatio, (y - center[1] * size) * pixelRatio);
      const label = die.labels[index];
      context.fillStyle = ink; context.font = `800 ${size * die.shape.textSize * (label.length > 2 ? .72 : 1)}px Hahmlet, serif`;
      context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText(label, 0, size * .02);
    });
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0); context.globalAlpha = 1;
  }

  // 결과가 정면에 오도록 면마다 숫자를 붙인다
  function prepareDie(roll, value, index, layout) {
    const shape = shapeFor(roll.sides), count = shape.faces.length;
    const resultFace = shape.kind === roll.sides ? (value - 1) % count : 0;
    const mark = number => (roll.sides > 8 && (number === 6 || number === 9) ? number + '.' : String(number));
    const labels = shape.faces.map((_, i) => mark(shape.kind === roll.sides ? i + 1 : i === resultFace ? value : (value + i * 7 - 1) % roll.sides + 1));
    const face = shape.faces[resultFace], column = index % layout.columns, row = Math.floor(index / layout.columns);
    const inRow = Math.min(layout.columns, roll.results.length - row * layout.columns), side = index % 2 ? 1 : -1;
    return {
      shape, labels, colors: COLORS[roll.color] || COLORS.wine,
      rest: multiply(rotation(unit([1, .8, 0]), .3), [face.right, face.up, face.normal]),
      axis: unit([Math.random() - .5, Math.random() - .5, (Math.random() - .5) * .6]), spin: (12 + Math.random() * 8) * side,
      x: innerWidth / 2 + (column - (inRow - 1) / 2) * layout.gap, y: innerHeight * .44 + (row - (layout.rows - 1) / 2) * layout.gap,
      startX: innerWidth / 2 + side * innerWidth * (.55 + Math.random() * .2), startY: innerHeight * (.7 + Math.random() * .25),
      delay: Math.min(.25, index * .02), landed: false,
    };
  }

  // 특별한 결과(대성공, 대실패, 모두 최댓값)를 판정한다
  function outcomeOf(roll) {
    const kept = roll.total - roll.modifier;
    if (roll.sides === 20 && (roll.mode !== 'normal' || roll.results.length === 1)) return kept === 20 ? 'critical' : kept === 1 ? 'fumble' : '';
    return roll.results.length > 1 && roll.results.every(value => value === roll.sides) ? 'critical' : '';
  }
  // 유리/불리에서 버려진 주사위의 순번을 돌려준다
  const droppedIndex = roll => roll.mode === 'normal' ? -1 : roll.results[0] === roll.total - roll.modifier ? 1 : 0;

  // 굴림 식을 글자로 만든다
  function describe(roll) {
    const mode = { advantage: ' 유리', disadvantage: ' 불리' }[roll.mode] || '';
    return `${mode ? 1 : roll.results.length}d${roll.sides}${roll.modifier ? signed(roll.modifier) : ''}${mode}`;
  }

  // 결과 안내판을 채운다
  function showBanner(roll, who, outcome) {
    const title = { critical: roll.sides === 20 ? '대성공' : '최댓값', fumble: '대실패' }[outcome];
    banner.className = outcome;
    banner.replaceChildren(make('span', { textContent: `${who}${roll.label ? ' · ' + roll.label : ''}` }), make('strong', { textContent: roll.total }),
      make('span', { textContent: `${title ? title + ' · ' : ''}${describe(roll)}` }));
    banner.hidden = false;
  }

  const queue = [];
  let playing = false;
  // 굴림을 순서대로 보여 준다. finished는 결과를 기록에 드러내도 될 때 불린다
  function play(roll, who, finished) {
    if (document.hidden || !remember.get('effects', true) || queue.length >= QUEUE_LIMIT) { finished(); return; }
    queue.push({ roll, who, finished });
    if (!playing) next();
  }
  // 대기 중인 다음 굴림을 시작한다
  function next() {
    const item = queue.shift();
    playing = !!item;
    if (item) animate(item);
  }

  // 한 번의 굴림을 처음부터 끝까지 그린다
  function animate({ roll, who, finished }) {
    pixelRatio = Math.min(2, devicePixelRatio || 1);
    canvas.width = innerWidth * pixelRatio; canvas.height = innerHeight * pixelRatio; canvas.classList.add('on');
    const total = roll.results.length, wide = Math.max(.4, innerWidth / innerHeight);
    const columns = Math.min(total, Math.max(1, Math.ceil(Math.sqrt(total * wide * 1.3)))), rows = Math.ceil(total / columns);
    const gap = Math.min(innerWidth * .86 / columns, innerHeight * .52 / rows, 230), size = gap * .43;
    const dice = roll.results.map((value, index) => prepareDie(roll, value, index, { columns, rows, gap }));
    const outcome = outcomeOf(roll), dropped = droppedIndex(roll), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const particles = [], started = performance.now(), rollTime = calm ? 0 : ROLL_MS;
    let revealed = false, previous = started, closed = false;

    // 불꽃 조각을 뿌린다
    const burst = (x, y, count, power, colors) => { for (let i = 0; i < count; i++) { const angle = Math.random() * 6.283, speed = power * (.3 + Math.random()); particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - power * .3, life: 1, size: 2 + Math.random() * 4, color: colors[i % colors.length] }); } };
    // 연출을 끝내고 다음 굴림으로 넘어간다
    const finish = () => {
      if (closed) return; closed = true; clearTimeout(safety); document.removeEventListener('visibilitychange', onHide);
      if (!revealed) finished();
      context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, canvas.width, canvas.height);
      canvas.classList.remove('on'); banner.hidden = true; next();
    };
    const onHide = () => { if (document.hidden) finish(); };
    const safety = setTimeout(finish, rollTime + HOLD_MS + FADE_MS + 3000);
    document.addEventListener('visibilitychange', onHide);

    // 한 장면을 그린다
    function frame(now) {
      if (closed) return;
      const elapsed = now - started, step = Math.min(.05, (now - previous) / 1000); previous = now;
      const fade = Math.max(0, Math.min(1, (rollTime + HOLD_MS + FADE_MS - elapsed) / FADE_MS)), settle = Math.max(0, elapsed - rollTime) / 1000;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0); context.clearRect(0, 0, innerWidth, innerHeight);
      const glow = context.createRadialGradient(innerWidth / 2, innerHeight * .46, 0, innerWidth / 2, innerHeight * .46, Math.max(innerWidth, innerHeight) * .7);
      const tint = revealed && outcome === 'critical' ? '92,62,0' : revealed && outcome === 'fumble' ? '70,0,8' : '10,14,30';
      const dim = fade * Math.min(1, elapsed / 200);
      glow.addColorStop(0, `rgba(${tint},${.9 * dim})`); glow.addColorStop(1, `rgba(6,9,20,${.72 * dim})`);
      context.fillStyle = glow; context.fillRect(0, 0, innerWidth, innerHeight);
      const shake = revealed && outcome === 'fumble' && !calm ? Math.max(0, .5 - settle) * 26 * Math.sin(settle * 70) : 0;
      if (revealed && outcome === 'critical' && !calm && settle < .8) {
        context.strokeStyle = `rgba(255,214,102,${(1 - settle / .8) * fade})`; context.lineWidth = 10 * (1 - settle / .8) + 1;
        context.beginPath(); context.arc(innerWidth / 2, innerHeight * .44, 60 + settle * 900, 0, 6.283); context.stroke();
      }
      dice.forEach((die, index) => {
        const time = rollTime ? Math.max(0, Math.min(1, (elapsed / rollTime - die.delay) / (1 - die.delay))) : 1;
        const eased = 1 - Math.pow(1 - time, 3), hop = Math.abs(Math.cos(time * Math.PI * 2.5)) * Math.pow(1 - time, 1.4) * innerHeight * .32;
        if (!die.landed && time >= .98) { die.landed = true; if (!calm && total <= 12) burst(die.x, die.y + size * .8, 7, 130, [die.colors[1]]); }
        const x = die.startX + (die.x - die.startX) * eased + shake, y = die.startY + (die.y - die.startY) * eased, lost = revealed && index === dropped;
        const alpha = fade * (lost ? .35 : 1), pop = revealed && !lost && !calm ? 1 + .1 * Math.sin(Math.min(1, settle / .3) * Math.PI) : 1;
        context.globalAlpha = alpha * .45 / (1 + hop / 160); context.fillStyle = '#000';
        context.beginPath(); context.ellipse(x, y + size * .95, size * (.75 + hop / 700), size * .17, 0, 0, 6.283); context.fill();
        drawDie(die, multiply(rotation(die.axis, die.spin * (1 - eased)), die.rest), x, y - hop, size * pop, alpha);
      });
      for (const spark of particles) {
        spark.life -= step * 1.1; if (spark.life <= 0) continue;
        spark.vy += 520 * step; spark.x += spark.vx * step; spark.y += spark.vy * step;
        context.globalAlpha = spark.life * fade; context.fillStyle = spark.color; context.fillRect(spark.x, spark.y, spark.size, spark.size);
      }
      context.globalAlpha = 1;
      if (!revealed && elapsed >= rollTime) {
        revealed = true; showBanner(roll, who, outcome); finished();
        if (outcome && !calm) burst(innerWidth / 2, innerHeight * .44, outcome === 'critical' ? 170 : 60, outcome === 'critical' ? 620 : 260, outcome === 'critical' ? ['#ffd666', '#fff3c4', '#ff9f1c'] : ['#7a0014', '#c62828', '#2b0a10']);
      }
      if (fade <= 0) finish(); else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  return { play, describe, outcomeOf, droppedIndex, COLORS, COLOR_NAMES };
})();
