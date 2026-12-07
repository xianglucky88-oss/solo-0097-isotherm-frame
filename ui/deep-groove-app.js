import {
  analyzeOrder,
  normalizeOrder,
  createTwoCellOrder,
  runAcceptance,
  buildDownloadReport,
  buildCsvReport,
  LABEL,
} from '../domain/reflection.js';

const $ = id => document.getElementById(id);

const state = {
  view: 'wall',
  source: null,
  normalized: null,
  result: null,
  closed: new Set(),
  acceptance: null,
};

function el(tag, attributes = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'checked') node.checked = true;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function clear(node) {
  node.replaceChildren();
}

function fmt(value, digits = 3) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const normalized = Math.abs(value) < 1e-10 ? 0 : value;
  return Number(normalized.toFixed(digits)).toString();
}

function intervalText(range, digits = 3) {
  if (!range) return '—';
  return `${fmt(range.min, digits)} ~ ${fmt(range.max, digits)}`;
}

function setNotice(message, kind = '') {
  const notice = $('notice');
  notice.textContent = message;
  notice.className = kind;
}

function badge(code, label) {
  return el('span', {
    class: `badge ${code}`,
    title: LABEL[code] ?? label ?? code,
    text: label ?? LABEL[code] ?? code,
  });
}

function reshootBadge(cell) {
  const status = cell.reshoot?.status;
  const map = {
    'always-measurable': ['good', '始终可量'],
    'always-low-saturation': ['cold', '必然低饱和'],
    'always-high-saturation': ['hot', '必然高饱和'],
    'conditional-out-of-range': ['pending', '可能越界'],
  };
  const [className, text] = map[status] ?? ['revoked', '无结论'];
  return el('span', { class: `badge ${className}`, title: cell.reshoot?.label ?? '', text });
}

function rangeBar(range, domain, options = {}) {
  const [domainLow, domainHigh] = domain;
  const span = domainHigh - domainLow || 1;
  const percent = value => Math.max(-2, Math.min(102, ((value - domainLow) / span) * 100));
  const track = el('div', { class: 'range-track', 'aria-hidden': 'true' });

  for (const band of options.bands ?? []) {
    const left = percent(band.min);
    const width = Math.max(0, percent(band.max) - left);
    track.append(el('div', {
      class: `range-band ${band.className ?? ''}`,
      style: { left: `${left}%`, width: `${width}%` },
    }));
  }

  const left = percent(range.min);
  const width = Math.max(1.2, percent(range.max) - left);
  track.append(el('div', {
    class: `range-seg ${options.kind ?? ''}`,
    style: { left: `${left}%`, width: `${width}%` },
  }));

  for (const marker of options.markers ?? []) {
    track.append(el('div', {
      class: 'range-marker',
      title: marker.label ?? '',
      style: { left: `${percent(marker.value)}%` },
    }));
  }
  return track;
}

function observationShort(observation) {
  if (!observation) return '无观测';
  if (observation.kind === 'exact') return `实测亮度 ${fmt(observation.value, 4)}`;
  if (observation.kind === 'range') return `亮度范围 ${fmt(observation.min, 4)}~${fmt(observation.max, 4)}`;
  if (observation.kind === 'low-bound') return `低端饱和≤${fmt(observation.bound, 4)}`;
  if (observation.kind === 'high-bound') return `高端饱和≥${fmt(observation.bound, 4)}`;
  return observation.status === 'masked' ? '遮罩（仍参与反射）' : '缺测（仍参与反射）';
}

function currentDomains(result) {
  const wallValues = result.cells.flatMap(cell => cell.temperatureRange
    ? [cell.temperatureRange.min, cell.temperatureRange.max]
    : []);
  wallValues.push(result.threshold);
  const wallLow = Math.min(...wallValues);
  const wallHigh = Math.max(...wallValues);
  const wallPad = (wallHigh - wallLow) * 0.12 || 1;

  const changeMagnitudes = result.cells
    .filter(cell => cell.changeRange)
    .map(cell => Math.max(Math.abs(cell.changeRange.min), Math.abs(cell.changeRange.max), 1));
  const changeLimit = Math.max(1, ...changeMagnitudes) * 1.12;

  return {
    wall: [wallLow - wallPad, wallHigh + wallPad],
    change: [-changeLimit, changeLimit],
  };
}

function renderViewSwitch() {
  document.querySelectorAll('.view-switch [data-view]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.view === state.view));
  });
}

function renderBanner(result) {
  const box = $('banner');
  clear(box);
  if (result.feasible) {
    const hot = result.cells.filter(cell => cell.verdict === 'hot').length;
    const cold = result.cells.filter(cell => cell.verdict === 'cold').length;
    const pending = result.cells.filter(cell => cell.verdict === 'pending').length;
    box.append(el('div', { class: 'banner compatible' }, [
      el('div', { class: 'banner-icon', text: '✓' }),
      el('div', {}, [
        el('h2', { text: '全片存在相容温场，区间已由同一温场集合求出' }),
        el('p', {
          text: `${result.cells.length} 格全部参与约束与反射传递；热 ${hot} 格、冷 ${cold} 格、待补证 ${pending} 格。当前挡片关闭：${result.closedPathLabels.length ? result.closedPathLabels.join('、') : '无'}。`,
        }),
      ]),
    ]));
  } else {
    box.append(el('div', { class: 'banner infeasible' }, [
      el('div', { class: 'banner-icon', text: '!' }),
      el('div', {}, [
        el('h2', { text: '全片无解，工单扣签' }),
        el('p', { text: result.diagnosis ?? '观测、标定、反射通路与壁温范围不能同时满足。' }),
      ]),
    ]));
  }
}

function renderSummary(result) {
  const box = $('summary');
  clear(box);
  const primary = result.regions[0];
  const wallCounts = {
    hot: result.cells.filter(cell => cell.verdict === 'hot').length,
    cold: result.cells.filter(cell => cell.verdict === 'cold').length,
    pending: result.cells.filter(cell => cell.verdict === 'pending').length,
  };
  const reshootCounts = {
    measurable: result.cells.filter(cell => cell.reshoot?.status === 'always-measurable').length,
    low: result.cells.filter(cell => cell.reshoot?.status === 'always-low-saturation').length,
    high: result.cells.filter(cell => cell.reshoot?.status === 'always-high-saturation').length,
    conditional: result.cells.filter(cell => cell.reshoot?.status === 'conditional-out-of-range').length,
  };

  box.append(
    el('div', { class: 'metric' }, [
      el('div', { class: 'label', text: '判热阈值' }),
      el('div', { class: 'value', text: `${fmt(result.threshold)} ℃` }),
      el('div', { class: 'sub', text: '下界达阈签热；上界低于阈签冷' }),
    ]),
    el('div', { class: 'metric' }, [
      el('div', { class: 'label', text: '原相机档可量量程' }),
      el('div', { class: 'value', text: `[${fmt(result.camera.min)}, ${fmt(result.camera.max)}]` }),
      el('div', { class: 'sub', text: '重拍不改变相机档位和端点' }),
    ]),
    el('div', { class: 'metric' }, [
      el('div', { class: 'label', text: `主测区 · ${primary.name} 平均壁温` }),
      el('div', { class: 'value', text: primary.averageTemperatureRange ? intervalText(primary.averageTemperatureRange, 2) + ' ℃' : '无解' }),
      el('div', { class: 'sub' }, [
        primary ? badge(primary.verdict) : null,
        document.createTextNode(` ${primary.cellCount} 格全格平均`),
      ]),
    ]),
    el('div', { class: 'metric' }, [
      el('div', { class: 'label', text: '当前清样概览' }),
      el('div', { class: 'value', text: state.view === 'wall'
        ? `热 ${wallCounts.hot} / 冷 ${wallCounts.cold} / 待证 ${wallCounts.pending}`
        : state.view === 'after'
          ? `可量 ${reshootCounts.measurable} · 越界可能 ${reshootCounts.conditional}`
          : `变化格 ${result.cells.filter(cell => cell.changeRange && (cell.changeRange.min !== 0 || cell.changeRange.max !== 0)).length}` }),
      el('div', { class: 'sub', text: state.view === 'wall'
        ? '各格区间均来自全片相容场'
        : state.view === 'after'
          ? `必然低饱和 ${reshootCounts.low}、必然高饱和 ${reshootCounts.high}`
          : '变化按装后减装前直接求极值' }),
    ]),
  );
}

function renderPathToggles(result) {
  const box = $('path-toggles');
  clear(box);
  for (const link of result.links) {
    const closed = state.closed.has(link.id);
    const input = el('input', {
      type: 'checkbox',
      'data-link': link.id,
      'aria-label': `关闭反射通路 ${link.label}`,
      ...(closed ? { checked: true } : {}),
    });
    box.append(el('label', { class: `path-toggle ${closed ? 'closed' : ''}` }, [
      input,
      el('span', { class: 'path-label', text: link.label }),
      el('span', { class: 'path-ratio', text: `r=${fmt(link.ratio, 4)}` }),
      el('span', { class: 'path-state', text: closed ? '挡片关闭' : '反射开通' }),
    ]));
  }
  if (result.links.length === 0) {
    box.append(el('span', { class: 'hint', text: '工单没有登记反射通路；挡片模拟下所有格均为自身发光。' }));
  }
}

function changeBadge(cell) {
  const range = cell.changeRange;
  if (!range) return badge('revoked');
  if (range.min === 0 && range.max === 0) return el('span', { class: 'badge good', text: '恒无变化' });
  if (range.max < 0) return el('span', { class: 'badge cold', text: '亮度降低' });
  if (range.min > 0) return el('span', { class: 'badge hot', text: '亮度升高' });
  return el('span', { class: 'badge pending', text: '可能增减' });
}

function renderTile(cell, domains) {
  const view = state.view;
  let tileClass = 'tile';
  tileClass += ` verdict-${cell.verdict}`;
  if (view === 'wall') tileClass += ' verdict-view';
  else if (view === 'after') tileClass += ` status-${cell.reshoot?.status ?? 'revoked'}`;
  else tileClass += ` change-${cell.changeRange && cell.changeRange.max < 0 ? 'down' : cell.changeRange && cell.changeRange.min > 0 ? 'up' : 'cross'}`;

  const tile = el('article', {
    class: tileClass,
    title: `${cell.id} · ${view === 'wall' ? '壁温' : view === 'after' ? '装后亮度' : '变化'}区间`,
    style: { gridRowStart: cell.row + 1, gridColumnStart: cell.col + 1 },
  });

  const head = el('div', { class: 'tile-head' }, [
    el('span', { class: 'tile-id', text: cell.id }),
    view === 'wall' ? badge(cell.verdict) : view === 'after' ? reshootBadge(cell) : changeBadge(cell),
  ]);
  tile.append(head);

  if (!state.result.feasible || !cell.temperatureRange) {
    tile.append(el('div', { class: 'tile-value', text: '无相容场' }));
    tile.append(el('div', { class: 'tile-foot', text: observationShort(cell.observation) }));
    return tile;
  }

  if (view === 'wall') {
    tile.append(el('div', { class: 'tile-value', text: intervalText(cell.temperatureRange, 2) }));
    tile.append(el('div', { class: 'tile-unit', text: '壁温 ℃' }));
    tile.append(rangeBar(cell.temperatureRange, domains.wall, {
      kind: 'wall',
      markers: [{ value: state.result.threshold, label: `阈值 ${state.result.threshold}` }],
    }));
    tile.append(el('div', {
      class: 'tile-foot',
      text: `工单允许 ${intervalText(cell.allowedTemperatureRange, 2)} · ${observationShort(cell.observation)}`,
    }));
  } else if (view === 'after') {
    tile.append(el('div', { class: 'tile-value', text: intervalText(cell.afterBrightnessRange, 2) }));
    tile.append(el('div', { class: 'tile-unit', text: '装后相机亮度' }));
    tile.append(rangeBar(cell.afterBrightnessRange, [
      Math.min(state.result.camera.min, cell.afterBrightnessRange.min),
      Math.max(state.result.camera.max, cell.afterBrightnessRange.max),
    ], {
      kind: 'after',
      bands: [{ min: state.result.camera.min, max: state.result.camera.max, className: 'camera-band' }],
    }));
    tile.append(el('div', {
      class: 'tile-foot',
      text: `相机可量 [${fmt(state.result.camera.min)}, ${fmt(state.result.camera.max)}] · ${cell.reshoot.label}`,
    }));
  } else {
    tile.append(el('div', { class: 'tile-value', text: intervalText(cell.changeRange, 2) }));
    tile.append(el('div', { class: 'tile-unit', text: '装后 − 装前' }));
    tile.append(rangeBar(cell.changeRange, domains.change, {
      kind: 'change',
      markers: [{ value: 0, label: '零变化' }],
    }));
    tile.append(el('div', {
      class: 'tile-foot',
      text: `装前 ${intervalText(cell.beforeBrightnessRange, 2)} → 装后 ${intervalText(cell.afterBrightnessRange, 2)}`,
    }));
  }
  return tile;
}

function renderGrid(result) {
  const titles = {
    wall: ['全片壁温相容区间', '每个格的区间是全片所有观测共同约束下的壁温极值；阈值线为白色标记。'],
    after: ['装挡片后各格相机亮度区间', '使用与壁温反演相同的相容温场，仅把勾选通路从反射算子中关闭；绿色带是原相机可量量程。'],
    change: ['装片前后逐格亮度变化区间', '变化量直接在同一相容温场集合上取极值，因此保留温场耦合，不能用两个独立区间逐端相减。'],
  };
  $('grid-title').textContent = titles[state.view][0];
  $('grid-description').textContent = titles[state.view][1];

  const grid = $('cell-grid');
  clear(grid);
  grid.style.gridTemplateColumns = `repeat(${result.grid.cols}, minmax(104px, 1fr))`;
  grid.style.minWidth = result.grid.cols > 8 ? `${result.grid.cols * 112}px` : '0';
  const domains = currentDomains(result);
  for (const cell of result.cells) grid.append(renderTile(cell, domains));

  const legend = $('grid-legend');
  clear(legend);
  if (state.view === 'wall') {
    legend.append(
      legendItem('var(--hot)', '签热：下界 ≥ 阈值'),
      legendItem('var(--cold)', '签冷：上界 < 阈值'),
      legendItem('var(--pending)', '待补证：区间跨阈或触阈'),
      legendItem('#ffffff', '白色竖线 = 判热阈值'),
    );
  } else if (state.view === 'after') {
    legend.append(
      legendItem('rgba(101,214,164,.55)', '绿色带 = 相机始终可量范围'),
      legendItem('var(--good)', '始终可量'),
      legendItem('var(--cold)', '必然低端饱和'),
      legendItem('var(--hot)', '必然高端饱和'),
      legendItem('var(--pending)', '随温场可能越界'),
    );
  } else {
    legend.append(
      legendItem('var(--cold)', '负值：挡片使亮度降低'),
      legendItem('var(--hot)', '正值：挡片使亮度升高'),
      legendItem('#ffffff', '白色竖线 = 零变化'),
    );
  }
}

function legendItem(color, text) {
  return el('span', {}, [el('i', { style: { background: color } }), document.createTextNode(text)]);
}

function renderRegions(result) {
  const box = $('regions');
  clear(box);
  const domains = currentDomains(result);
  for (const region of result.regions) {
    const card = el('div', { class: 'region-card' });
    card.append(el('div', { class: 'region-title' }, [
      el('span', { text: region.name }),
      badge(region.verdict),
    ]));
    if (region.averageTemperatureRange) {
      card.append(el('div', {
        class: 'region-range',
        text: `${intervalText(region.averageTemperatureRange, 2)} ℃`,
      }));
      card.append(rangeBar(region.averageTemperatureRange, domains.wall, {
        kind: 'wall',
        markers: [{ value: result.threshold, label: '阈值' }],
      }));
      card.append(el('div', {
        class: 'region-meta',
        text: `${region.cellCount} 格全格平均 · 阈值 ${fmt(result.threshold)} ℃ · ${LABEL[region.verdict]}`,
      }));
    } else {
      card.append(el('div', { class: 'region-range', text: '扣签' }));
      card.append(el('div', { class: 'region-meta', text: result.diagnosis ?? '无相容测区' }));
    }
    box.append(card);
  }
}

function renderTable(result) {
  const table = $('detail-table');
  const thead = table.querySelector('thead');
  const tbody = table.querySelector('tbody');
  clear(thead);
  clear(tbody);

  let headers = [];
  let rows = [];
  if (state.view === 'wall') {
    $('table-title').textContent = '壁温区间与判签明细';
    $('table-description').textContent = '“相容反演区间”是全片观测约束下的各格壁温范围；工单允许范围用于核对输入边界。';
    headers = ['格号', '位置', '工单允许壁温', '相容壁温区间', '结论', '原始观测'];
    rows = result.cells.map(cell => [
      el('strong', { text: cell.id }),
      `${cell.row + 1} 行 / ${cell.col + 1} 列`,
      intervalText(cell.allowedTemperatureRange, 2),
      cell.temperatureRange ? intervalText(cell.temperatureRange, 3) + ' ℃' : '—',
      badge(cell.verdict),
      observationShort(cell.observation),
    ]);
  } else if (state.view === 'after') {
    $('table-title').textContent = '装后亮度区间与重拍量程状态';
    $('table-description').textContent = '重拍沿用原相机档；端点包含在可量区间内时视为端点可量。';
    headers = ['格号', '装前亮度区间', '装后亮度区间', '相机量程', '重拍状态', '越界可能性'];
    rows = result.cells.map(cell => [
      el('strong', { text: cell.id }),
      intervalText(cell.beforeBrightnessRange, 3),
      intervalText(cell.afterBrightnessRange, 3),
      `[${fmt(result.camera.min)}, ${fmt(result.camera.max)}]`,
      reshootBadge(cell),
      cell.reshoot ? `${cell.reshoot.label}；可量=${cell.reshoot.canMeasure ? '是' : '否'}，低饱和可能=${cell.reshoot.possibleLowSaturation ? '是' : '否'}，高饱和可能=${cell.reshoot.possibleHighSaturation ? '是' : '否'}` : '—',
    ]);
  } else {
    $('table-title').textContent = '逐格亮度变化明细';
    $('table-description').textContent = '变化区间基于同一个相容壁温场集合；乙格在样例中装前后均为自身发光，因此区间恒为 [0,0]。';
    headers = ['格号', '装前亮度区间', '装后亮度区间', '变化区间（后−前）', '变化性质'];
    rows = result.cells.map(cell => [
      el('strong', { text: cell.id }),
      intervalText(cell.beforeBrightnessRange, 3),
      intervalText(cell.afterBrightnessRange, 3),
      intervalText(cell.changeRange, 3),
      changeBadge(cell),
    ]);
  }

  const headerRow = el('tr', {}, headers.map(header => el('th', { scope: 'col', text: header })));
  thead.append(headerRow);
  for (const row of rows) {
    const tr = el('tr');
    for (const value of row) {
      tr.append(el('td', {}, [value instanceof Node ? value : document.createTextNode(String(value))]));
    }
    tbody.append(tr);
  }
}

function renderAcceptance() {
  const box = $('acceptance');
  clear(box);
  if (state.acceptance?.ok) {
    box.append(el('p', { class: 'acceptance-pass', text: `✓ ${state.acceptance.checks.length} 项内置验收全部通过` }));
    box.append(el('ul', {}, state.acceptance.checks.map(check => el('li', { text: check }))));
  } else {
    box.append(el('p', { class: 'badge revoked', text: '验收自检失败' }));
  }
}

function render() {
  if (!state.result) return;
  renderViewSwitch();
  renderBanner(state.result);
  renderSummary(state.result);
  renderPathToggles(state.result);
  renderGrid(state.result);
  renderRegions(state.result);
  renderTable(state.result);
}

function analyzeCurrentSource(notice = true) {
  state.result = analyzeOrder(state.source, { closedPaths: [...state.closed] });
  if (notice) {
    setNotice(state.result.feasible
      ? `已重算：${state.result.title} 全片相容；当前关闭通路 ${state.closed.size} 条。`
      : `已重算：${state.result.diagnosis}`, state.result.feasible ? 'success' : 'error');
  }
  render();
}

function applyText(text) {
  const parsed = JSON.parse(text);
  const normalized = normalizeOrder(parsed);
  const closed = new Set();
  const declared = parsed.shutter?.closedPaths ?? parsed.shutter?.closedLinks
    ?? parsed.options?.closedPaths ?? parsed.options?.closedLinks ?? [];
  for (const value of Array.isArray(declared) ? declared : []) {
    const link = normalized.links.find(item => item.id === String(value)
      || item.label === value
      || item.index === Number(value)
      || `${item.fromId}→${item.toId}` === String(value));
    if (link) closed.add(link.id);
  }
  state.source = parsed;
  state.normalized = normalized;
  state.closed = closed;
  analyzeCurrentSource(false);
  setNotice(`已应用工单“${normalized.title}”：${normalized.cells.length} 格、${normalized.links.length} 条反射通路；${state.result.feasible ? '全片相容。' : '全片无解，已扣签。'}`,
    state.result.feasible ? 'success' : 'error');
}

function loadSource(source) {
  $('source-text').value = JSON.stringify(source, null, 2);
  applyText($('source-text').value);
}

function download(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bindEvents() {
  document.querySelectorAll('.view-switch [data-view]').forEach(button => {
    button.addEventListener('click', () => {
      state.view = button.dataset.view;
      render();
    });
  });

  $('load-ok').addEventListener('click', () => loadSource(createTwoCellOrder(8)));
  $('load-bad').addEventListener('click', () => loadSource(createTwoCellOrder(14)));
  $('apply').addEventListener('click', () => {
    try { applyText($('source-text').value); }
    catch (error) { setNotice(error.message, 'error'); }
  });
  $('format-json').addEventListener('click', () => {
    try {
      const parsed = JSON.parse($('source-text').value);
      $('source-text').value = JSON.stringify(parsed, null, 2);
      setNotice('JSON 已格式化；点击“应用 JSON”后重新求解。', 'success');
    } catch (error) {
      setNotice(`JSON 格式化失败：${error.message}`, 'error');
    }
  });

  $('source-file').addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      $('source-text').value = text;
      applyText(text);
    } catch (error) {
      setNotice(error.message, 'error');
    } finally {
      event.target.value = '';
    }
  });

  $('path-toggles').addEventListener('change', event => {
    const input = event.target.closest('input[data-link]');
    if (!input) return;
    const id = input.dataset.link;
    if (input.checked) state.closed.add(id);
    else state.closed.delete(id);
    try { analyzeCurrentSource(true); }
    catch (error) { setNotice(error.message, 'error'); }
  });

  $('close-all').addEventListener('click', () => {
    state.result.links.forEach(link => state.closed.add(link.id));
    analyzeCurrentSource(true);
  });
  $('open-all').addEventListener('click', () => {
    state.closed.clear();
    analyzeCurrentSource(true);
  });

  $('download-json').addEventListener('click', () => {
    const report = buildDownloadReport(state.result, { view: state.view });
    download(`deep-groove-${state.result.orderId}-${state.view}.json`,
      JSON.stringify(report, null, 2), 'application/json;charset=utf-8');
    setNotice('JSON 报告已下载：含壁温/装后/变化区间、重拍状态与测区结论。', 'success');
  });
  $('download-csv').addEventListener('click', () => {
    const csv = '﻿' + buildCsvReport(state.result);
    download(`deep-groove-${state.result.orderId}-${state.view}.csv`, csv, 'text/csv;charset=utf-8');
    setNotice('CSV 清样已下载：保留全部区间、重拍量程状态和测区结论。', 'success');
  });
}

try {
  state.acceptance = runAcceptance();
  renderAcceptance();
} catch (error) {
  $('acceptance').textContent = `内置验收失败：${error.message}`;
}

bindEvents();
loadSource(createTwoCellOrder(8));
