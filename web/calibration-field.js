import {CalibrationField} from '../core/calibration.js';
import {createShortTransitionCalibrationSample} from '../core/calibration-sample.js';
import {createCalibrationTiersFromChart, createTransitionZones, createCalibrationPrompts, normalizeCalibration} from '../core/calibration.js';
import {beginClock, chartTime} from '../core/clock.js';

const STORAGE_KEY = 'beat-relay-calibration-v1';
const KEY_NAMES = ['D', 'F', 'J', 'K'];

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

function readStoredCalibration() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeCalibration(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeStoredCalibration(calibration) {
  try {
    if (calibration) localStorage.setItem(STORAGE_KEY, JSON.stringify(calibration));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 隐私模式或存储不可用时，当前页面仍保留内存中的校准。
  }
}

function reasonText(reason) {
  return ({
    'wrong-lane': '按键轨道与提示指定键不符',
    'outside-window': '按下时间不在提示窗口内',
    'missing-time': '缺少物理按下时间',
    'marked-mispress': '校准员标记为误按',
    'unknown-prompt': '找不到对应提示',
  })[reason] ?? reason;
}

function createDisputeSample() {
  const lanes = [0, 1, 2, 3, 0, 1, 2];
  const slowTargets = [500, 1000, 1500, 2000, 2500, 3200, 3800];
  const fastTargets = [4200, 4800, 5400, 6000, 6600, 7200, 7800];
  const tiers = [
    {id: 'slow', index: 0, label: '低速档', start: 0, end: 4000, boundary: 4000, previousCorrection: 40},
    {id: 'fast', index: 1, label: '高速档', start: 4000, end: 8000, boundary: 4000, previousCorrection: -80},
  ];
  const transitionZones = [{id: 'short-switch', fromTierId: 'slow', toTierId: 'fast', start: 3900, end: 4100}];
  const prompts = [
    ...slowTargets.map((at, i) => ({id: `slow-p${i}`, tierId: 'slow', index: i, lane: lanes[i], at, windowStart: at - 80, windowEnd: at + 80})),
    ...fastTargets.map((at, i) => ({id: `fast-p${i}`, tierId: 'fast', index: i, lane: lanes[i], at, windowStart: at - 80, windowEnd: at + 80})),
  ];
  const observations = [
    ...slowTargets.slice(0, 5).map((at, i) => ({id: `slow-q40-${i}`, promptId: `slow-p${i}`, pressId: `slow-press-${i}`, lane: lanes[i], at: at - 40})),
    ...fastTargets.slice(0, 5).map((at, i) => ({id: `fast-q-80-${i}`, promptId: `fast-p${i}`, pressId: `fast-press-${i}`, lane: lanes[i], at: at + 80})),
  ];
  const trial = {
    chart: {tempo: [], end: 3990, notes: [
      {id: 0, lane: 0, start: 3970, end: 3970},
      {id: 1, lane: 0, start: 3990, end: 3990},
    ]},
    events: [{type: 'down', lane: 0, time: 4000}, {type: 'up', lane: 0, time: 4010}],
  };
  return {tiers, prompts, transitionZones, observations, correctionRange: {min: -160, max: 160}, measurementError: 20, trial};
}

export function createCalibrationField(initialOptions = {}) {
  const ui = {
    min: document.getElementById('cal-min'),
    max: document.getElementById('cal-max'),
    error: document.getElementById('cal-error'),
    width: document.getElementById('cal-width'),
    generate: document.getElementById('cal-generate'),
    start: document.getElementById('cal-start'),
    stop: document.getElementById('cal-stop'),
    solve: document.getElementById('cal-solve'),
    sample: document.getElementById('cal-sample'),
    disputeSample: document.getElementById('cal-dispute-sample'),
    apply: document.getElementById('cal-apply'),
    clear: document.getElementById('cal-clear'),
    status: document.getElementById('cal-status'),
    prompts: document.getElementById('cal-prompts'),
    report: document.getElementById('cal-report'),
  };
  let chart = initialOptions.chart ?? null;
  let field = null;
  let result = null;
  let pendingPlan = null;
  let activeCalibration = readStoredCalibration() ?? initialOptions.initialCalibration ?? null;
  let clock = null;
  let rafId = 0;

  function setStatus(message, kind = '') {
    ui.status.textContent = message;
    ui.status.className = `cal-status${kind ? ` ${kind}` : ''}`;
  }

  function readConfig() {
    const min = Number(ui.min.value);
    const max = Number(ui.max.value);
    const measurementError = Number(ui.error.value);
    const transitionWidth = Number(ui.width.value);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min > max)
      throw new Error('修正范围必须是整数毫秒，且最小值不大于最大值。');
    if (!Number.isFinite(measurementError) || measurementError < 0)
      throw new Error('单次测量误差上限必须是非负毫秒数。');
    if (!Number.isFinite(transitionWidth) || transitionWidth <= 0)
      throw new Error('过渡区宽度必须是正数。');
    return {range: {min, max}, measurementError, transitionWidth};
  }

  function renderPrompts(activeTime = null) {
    if (!field) {
      ui.prompts.innerHTML = '<p>生成校准场后，这里会列出每档提示窗口。</p>';
      return;
    }
    ui.prompts.innerHTML = field.tiers.map(tier => {
      const prompts = field.prompts.filter(p => p.tierId === tier.id);
      const rows = prompts.map(prompt => {
        const records = field.observations.filter(o => o.promptId === prompt.id && o.valid);
        const classes = ['cal-prompt'];
        if (activeTime !== null && activeTime >= prompt.windowStart && activeTime <= prompt.windowEnd) classes.push('active');
        if (records.length) classes.push('done');
        return `<div class="${classes.join(' ')}" data-prompt="${escapeHtml(prompt.id)}">
          <span class="cal-key">${KEY_NAMES[prompt.lane]}</span>
          <span>${Math.round(prompt.at)} ms<br><small>窗口 ${Math.round(prompt.windowStart)}–${Math.round(prompt.windowEnd)}</small></span>
          <span>${records.length ? `${records.length} 次取证` : '待敲击'}</span>
        </div>`;
      }).join('');
      return `<div class="cal-tier-title">${escapeHtml(tier.label)} · ${prompts.length} 个不重叠窗口</div>${rows}`;
    }).join('');
  }

  function renderReport() {
    if (!result) {
      ui.report.innerHTML = activeCalibration
        ? `<h3>当前已生效校准</h3><table><tbody>${activeCalibration.tiers.map(t =>
          `<tr><td>${escapeHtml(t.label)}</td><td><strong>${t.correction} ms</strong></td></tr>`).join('')}</tbody></table>
           <p>新对局会使用这份快照；旧回放仍按其自身版本与记录复算。</p>`
        : '<p>求解后，这里会显示各档整毫秒修正、采信测量数、冲突测量和争议档位。</p>';
      return;
    }
    const conflictIds = [...new Set(result.conflicts?.flatMap(c => c.observationIds ?? []) ?? [])];
    let html = `<h3>结果：${escapeHtml(result.status)}</h3>`;
    if (result.plan) {
      html += `<table><thead><tr><th>档位</th><th>修正</th><th>采信测量</th></tr></thead><tbody>` +
        result.plan.tiers.map((tier, i) => {
          const accepted = result.acceptedMeasurements.filter(a => a.tierId === tier.id).length;
          return `<tr><td>${escapeHtml(tier.label)}</td><td>${tier.correction} ms</td><td>${accepted}</td></tr>`;
        }).join('') + `</tbody></table>`;
      html += `<p>优先采信 ${result.objective.accepted} 次测量；与上次修正的绝对差总和 ${result.objective.distance} ms；并列方案 ${result.optimalVectors.length} 个。</p>`;
      if (result.trial) html += `<p class="${result.trial.consistent ? '' : 'dispute'}">试打判定${result.trial.consistent ? '一致，已按档位次序选择较小修正。' : '存在目标归属分歧。'}</p>`;
    }
    if (result.status === 'mapping-infeasible') {
      html += `<table><thead><tr><th>过渡区</th><th>宽度</th><th>修正差</th><th>所需宽度</th></tr></thead><tbody>` +
        (result.mappingViolations ?? []).map(v => `<tr><td>${escapeHtml(v.zoneId)}</td><td>${v.width}ms</td><td>${v.correctionDelta}ms</td><td class="conflict">${v.requiredWidth}ms</td></tr>`).join('') +
        `</tbody></table><p class="conflict">短过渡放不下两档各自修正；请补录切档附近测量或调整标出的过渡区。原校准保持不变。</p>`;
    }
    if (result.status === 'insufficient-evidence') {
      html += `<ul>${result.warnings.map(w => `<li class="conflict">${escapeHtml(w.label)}：仅 ${w.bestSupport} 次可支持测量，至少需要 ${w.required} 次。</li>`).join('')}</ul>`;
    }
    if (result.status === 'disputed' && result.dispute) {
      html += `<table><thead><tr><th>争议档位</th><th>候选修正</th><th>试打影响</th></tr></thead><tbody>` +
        result.dispute.disputedTiers.map(t => `<tr><td class="dispute">${escapeHtml(t.label)}</td><td>${t.corrections.join(' / ')} ms</td><td>${t.affectedByTrial ? '改变目标归属' : '方案不同'}</td></tr>`).join('') +
        `</tbody></table><p class="dispute">已展示争议档位并保留原校准；补录更多互支持测量后再求解。</p>`;
    }
    if (conflictIds.length) {
      html += `<details open><summary>可辨认的冲突测量（${conflictIds.length}）</summary><p class="conflict">${conflictIds.slice(0, 24).map(escapeHtml).join('、')}${conflictIds.length > 24 ? ' …' : ''}</p></details>`;
    }
    if (result.rejectedMeasurements?.length)
      html += `<p>未采信误按/窗口外/错键记录 ${result.rejectedMeasurements.length} 条。</p>`;
    ui.report.innerHTML = html;
  }

  function stopLoop() {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function startLoop() {
    stopLoop();
    const frame = () => {
      if (!field?.active) return;
      const at = chartTime(clock, performance.now());
      renderPrompts(at);
      const current = field.prompts.find(p => at >= p.windowStart && at <= p.windowEnd);
      if (current) setStatus(`请按 ${KEY_NAMES[current.lane]}：${current.id}，窗口 ${Math.round(current.windowStart)}–${Math.round(current.windowEnd)} ms`, '');
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);
  }

  function generateFromChart() {
    const config = readConfig();
    if (!chart) throw new Error('请先载入变速谱，或使用内置样例。');
    const mappingTiers = createCalibrationTiersFromChart(chart, {
      previousCorrections: activeCalibration?.tiers?.map(t => t.correction) ?? [],
    });
    const transitionZones = createTransitionZones(mappingTiers, config.transitionWidth);
    // 校准场是独立取样场：每档分配足够宽的专用提示块；谱面自身的切档位置仍只
    // 用于生成映射过渡区，避免短速度段放不下七个提示。
    const sampleBlockMs = 5000;
    const promptTiers = mappingTiers.map((tier, index) => ({
      ...tier,
      sampleStart: index * sampleBlockMs,
      sampleEnd: (index + 1) * sampleBlockMs,
    }));
    const prompts = createCalibrationPrompts(promptTiers, {windowRadius: 80, promptsPerTier: 7});
    field = new CalibrationField({
      tiers: mappingTiers, transitionZones, prompts,
      correctionRange: config.range,
      measurementError: config.measurementError,
    });
    result = null;
    pendingPlan = null;
    ui.apply.disabled = true;
    renderPrompts();
    renderReport();
    setStatus(`已生成 ${mappingTiers.length} 档 × 7 个窗口；每档有独立取样块，点击“开始敲击”。`);
  }

  function loadScenario(scenario, {solveNow = true} = {}) {
    ui.min.value = scenario.correctionRange.min;
    ui.max.value = scenario.correctionRange.max;
    ui.error.value = scenario.measurementError;
    ui.width.value = 200;
    field = new CalibrationField({...scenario, correctionRange: scenario.correctionRange, measurementError: scenario.measurementError});
    result = null;
    pendingPlan = null;
    ui.apply.disabled = true;
    renderPrompts();
    renderReport();
    setStatus(`已载入“${scenario.title ?? '争议试打'}”：可直接求解，也可开始敲击补录。`);
    if (solveNow) solve();
  }

  function solve() {
    if (!field) {
      try { generateFromChart(); } catch (error) { setStatus(error.message, 'bad'); return; }
    }
    const config = readConfig();
    try {
      result = field.solve({
        correctionRange: config.range,
        measurementError: config.measurementError,
        previousCalibration: activeCalibration,
      });
      renderReport();
      if (result.status === 'accepted') {
        pendingPlan = result.plan;
        ui.apply.disabled = false;
        setStatus(`最优方案：${result.selectedCorrections.join(' / ')} ms；采信 ${result.objective.accepted} 次测量。确认后应用。`, '');
      } else if (result.status === 'disputed') {
        pendingPlan = null;
        ui.apply.disabled = true;
        setStatus('方案会改变试打目标归属；已保留原校准并列出争议档位。', 'bad');
      } else {
        pendingPlan = null;
        ui.apply.disabled = true;
        setStatus(result.message ?? `校准未通过（${result.status}），原校准保持不变。`, 'warn');
      }
    } catch (error) {
      setStatus(error.message, 'bad');
    }
  }

  ui.generate.addEventListener('click', () => {
    try { generateFromChart(); } catch (error) { setStatus(error.message, 'bad'); }
  });
  ui.start.addEventListener('click', () => {
    try {
      if (!field) generateFromChart();
      field.start();
      clock = beginClock(performance.now(), 1000, 1);
      ui.start.disabled = true;
      ui.stop.disabled = false;
      startLoop();
      setStatus('校准进行中：在高亮窗口内按指定键。');
    } catch (error) { setStatus(error.message, 'bad'); }
  });
  ui.stop.addEventListener('click', () => {
    field?.stop();
    stopLoop();
    ui.start.disabled = false;
    ui.stop.disabled = true;
    renderPrompts();
    setStatus('已停止敲击；可以求解，或再次开始补录。');
  });
  ui.solve.addEventListener('click', solve);
  ui.apply.addEventListener('click', () => {
    if (!pendingPlan) return;
    activeCalibration = pendingPlan;
    writeStoredCalibration(activeCalibration);
    pendingPlan = null;
    ui.apply.disabled = true;
    initialOptions.onApply?.(activeCalibration);
    renderReport();
    setStatus('校准已生效；新开始的对局和新回放将保存这份校准快照。');
  });
  ui.clear.addEventListener('click', () => {
    activeCalibration = null;
    pendingPlan = null;
    writeStoredCalibration(null);
    initialOptions.onApply?.(null);
    ui.apply.disabled = true;
    renderReport();
    setStatus('已清除已生效校准；新对局使用原始时间。');
  });
  ui.sample.addEventListener('click', () => loadScenario(createShortTransitionCalibrationSample()));
  ui.disputeSample.addEventListener('click', () => loadScenario(createDisputeSample()));

  renderPrompts();
  renderReport();

  return {
    isActive: () => Boolean(field?.active),
    handleKey(type, lane) {
      if (!field?.active || type !== 'down') return;
      const wallTime = performance.now();
      const at = chartTime(clock, wallTime);
      const observation = field.recordPress({lane, at, physicalAt: wallTime});
      renderPrompts(at);
      if (!observation.valid) setStatus(`未采信：${reasonText(observation.invalidReason)}（${KEY_NAMES[lane]} @ ${Math.round(at)} ms）`, 'warn');
      else setStatus(`已记录 ${observation.promptId} 的 ${KEY_NAMES[lane]} 按下 @ ${Math.round(at)} ms。`);
    },
    setChart(nextChart) { chart = nextChart; },
    getCalibration: () => activeCalibration,
    adoptSnapshot(snapshot) {
      activeCalibration = snapshot ? normalizeCalibration(snapshot) : null;
      writeStoredCalibration(activeCalibration);
      renderReport();
    },
  };
}
