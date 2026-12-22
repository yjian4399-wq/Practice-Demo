/* 烽火地带灵敏度实验室 - 交互逻辑 */
(function () {
  'use strict';

  /* ---------- 主题色（读自 CSS 变量） ---------- */
  var css = getComputedStyle(document.documentElement);
  function v(name) { return css.getPropertyValue(name).trim(); }
  var C = {
    bg: v('--bg3'), ink: v('--ink'), muted: v('--muted'), rule: v('--rule'),
    accent: v('--accent'), accent2: v('--accent2'), ok: v('--ok'), warn: v('--warn')
  };

  /* ---------- 工具 ---------- */
  function $(id) { return document.getElementById(id); }
  function fmt(x, d) { return (Math.round(x * Math.pow(10, d || 0)) / Math.pow(10, d || 0)).toFixed(d || 0); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function norm360(a) { return ((a % 360) + 360) % 360; }
  var MONO = '"JetBrainsMono", Consolas, monospace';

  /* ---------- 状态 ---------- */
  var SL = { dpi: 800, padW: 40, turns: 1, cm360: 40, measured: false, vertFactor: 1 };
  var STORE_KEY = 'senslab_v1';
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(SL)); } catch (e) { }
  }
  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var s = JSON.parse(raw);
      ['dpi', 'padW', 'turns', 'cm360', 'measured', 'vertFactor'].forEach(function (k) {
        if (typeof s[k] === 'number' && isFinite(s[k]) && s[k] > 0) SL[k] = s[k];
      });
      if (typeof s.measured === 'boolean') SL.measured = s.measured;
    } catch (e) { }
  }
  function countsPer360() { return SL.cm360 / 2.54 * SL.dpi; }
  function degPerCount() { return 360 / countsPer360(); }
  function degPerPad() { return 360 * SL.padW / SL.cm360; }

  /* ---------- 全景视角画布 ---------- */
  function Panorama(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.yaw = 0;
    this.target = null;   // {deg, radius}
    this.flash = null;     // {until, err}
    this.info = null;      // 右上角文本 {t1,t2}
    this.span = 90;        // 水平可视角度
    this.vSpan = 40;       // 垂直可视角度
    this.pitch = 0;        // 俯仰（度，正 = 抬头）
    this.vruler = false;   // 垂直测试时画俯仰刻度尺
    this.resize();
  }
  Panorama.prototype.setZoom = function (m) {
    this.span = 90 / m; this.vSpan = 40 / m;
  };
  Panorama.prototype.resize = function () {
    var r = this.cv.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    this.cv.width = Math.max(10, Math.round(r.width * dpr));
    this.cv.height = Math.max(10, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = r.width; this.h = r.height;
  };
  Panorama.prototype.draw = function () {
    var ctx = this.ctx, w = this.w, h = this.h, mid = h / 2;
    var ppd = w / this.span, vppd = h / this.vSpan, x0 = w / 2;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);

    // 水平刻度：5° 小格 / 15° 中格 / 45° 大格+读数
    var t = Math.ceil((this.yaw - this.span / 2) / 5) * 5;
    for (; t <= this.yaw + this.span / 2; t += 5) {
      var x = x0 + (t - this.yaw) * ppd;
      if (x < -30 || x > w + 30) continue;
      var is45 = norm360(t) % 45 === 0;
      var is15 = !is45 && norm360(t) % 15 === 0;
      ctx.strokeStyle = is45 ? C.muted : C.rule;
      ctx.lineWidth = is45 ? 2 : 1;
      var len = is45 ? 34 : (is15 ? 22 : 12);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, len); ctx.stroke();
      if (is45) {
        ctx.fillStyle = C.muted;
        ctx.font = '12px ' + MONO;
        ctx.textAlign = 'center';
        ctx.fillText(fmt(norm360(t), 0) + '°', x, 50);
      }
    }
    // 俯仰刻度尺（垂直测试用）：5° 一格 / 15° 标注 / 0° 地平线
    if (this.vruler) {
      var p = Math.ceil((this.pitch - this.vSpan / 2) / 5) * 5;
      for (; p <= this.pitch + this.vSpan / 2; p += 5) {
        var py = mid + (this.pitch - p) * vppd;
        if (py < -8 || py > h + 8) continue;
        ctx.strokeStyle = p === 0 ? C.muted : C.rule;
        ctx.lineWidth = p === 0 ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(w, py); ctx.stroke();
        if (((p % 15) + 15) % 15 === 0) {
          ctx.fillStyle = C.muted; ctx.font = '12px ' + MONO; ctx.textAlign = 'left';
          ctx.fillText((p > 0 ? '+' : p < 0 ? '−' : '') + fmt(Math.abs(p), 0) + '°', 10, py - 5);
        }
      }
    }
    // 地平线（随俯仰上下移动）
    var horizonY = mid + this.pitch * vppd;
    ctx.strokeStyle = C.rule; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, horizonY); ctx.lineTo(w, horizonY); ctx.stroke();

    // 目标（deg = 水平方位，pitch = 俯仰；axis 决定判定轴）
    if (this.target) {
      var tg = this.target;
      var tp = tg.pitch || 0;
      var axis = tg.axis || 'h';
      var tx = x0 + (tg.deg - this.yaw) * ppd;
      var ty = mid + (this.pitch - tp) * vppd;
      var locked = axis === 'v'
        ? Math.abs(this.pitch - tp) <= tg.radius
        : Math.abs(this.yaw - tg.deg) <= tg.radius;
      var col = locked ? C.ok : C.accent2;
      var r = Math.max(9, tg.radius * (axis === 'v' ? vppd : ppd));
      if (axis === 'v' && ty > -r - 20 && ty < h + r + 20) {
        this.drawTarget(ctx, tx, ty, r, col);
        ctx.fillStyle = C.muted; ctx.font = '12px ' + MONO; ctx.textAlign = 'center';
        var vlabel = (tp > 0 ? '+' : tp < 0 ? '−' : '') + fmt(Math.abs(tp), 0) + '°';
        ctx.fillText(vlabel, tx, ty < mid ? ty + r + 16 : ty - r - 8);
      } else if (axis === 'h' && tx > -r - 40 && tx < w + r + 40) {
        this.drawTarget(ctx, tx, mid, r, col);
        ctx.fillStyle = C.muted; ctx.font = '12px ' + MONO; ctx.textAlign = 'center';
        ctx.fillText(fmt(tg.deg, 0) + '°', tx, mid + r + 18);
      } else if (axis === 'v') {
        ctx.fillStyle = C.accent2; ctx.font = '12px ' + MONO; ctx.textAlign = 'center';
        ctx.fillText(ty <= 0 ? '↑目标' : '↓目标', x0, ty <= 0 ? 24 : h - 14);
      } else {
        // 屏外指示
        var side = tx > w ? 1 : -1;
        ctx.fillStyle = C.accent2; ctx.font = '12px ' + MONO; ctx.textAlign = side > 0 ? 'right' : 'left';
        ctx.fillText(side > 0 ? '目标→' : '←目标', side > 0 ? w - 14 : 14, mid);
      }
    }

    // 准星（固定屏幕中心）
    ctx.strokeStyle = C.accent; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x0 - 11, mid); ctx.lineTo(x0 - 4, mid);
    ctx.moveTo(x0 + 4, mid); ctx.lineTo(x0 + 11, mid);
    ctx.moveTo(x0, mid - 11); ctx.lineTo(x0, mid - 4);
    ctx.moveTo(x0, mid + 4); ctx.lineTo(x0, mid + 11);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(x0, mid, 1.8, 0, Math.PI * 2);
    ctx.fillStyle = C.accent; ctx.fill();

    // 开火反馈浮字
    var now = performance.now();
    if (this.flash && now < this.flash.until) {
      var e = this.flash.err;
      ctx.font = '700 15px ' + MONO; ctx.textAlign = 'center';
      ctx.fillStyle = e >= 0 ? C.accent : C.accent2;
      ctx.fillText((e >= 0 ? '+' : '−') + fmt(Math.abs(e), 1) + '° ' + (e >= 0 ? '过冲' : '欠到位'), x0, mid - 30);
    }

    // 右上角信息
    if (this.info) {
      ctx.font = '12px ' + MONO; ctx.textAlign = 'right';
      ctx.fillStyle = C.muted;
      ctx.fillText(this.info.t1, w - 14, 22);
      ctx.fillStyle = C.accent2;
      ctx.fillText(this.info.t2, w - 14, 40);
    }
  };
  Panorama.prototype.drawTarget = function (ctx, tx, ty, r, col) {
    ctx.beginPath(); ctx.arc(tx, ty, r, 0, Math.PI * 2);
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
    ctx.globalAlpha = 0.16; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(tx, ty, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = col; ctx.fill();
  };

  /* ---------- 指针锁定管理 ---------- */
  function LockMgr(canvas) {
    this.canvas = canvas;
    this.locked = false;
    this.onLock = null; this.onMove = null; this.onDown = null; this.onKey = null; this.onUnlock = null;
    var self = this;
    document.addEventListener('mousemove', function (e) {
      if (self.locked && self.onMove) self.onMove(e.movementX || 0, e.movementY || 0);
    });
    document.addEventListener('mousedown', function (e) {
      if (self.locked && self.onDown) self.onDown();
    });
    document.addEventListener('keydown', function (e) {
      if (self.locked && self.onKey) self.onKey(e);
    });
    document.addEventListener('pointerlockchange', function () {
      var nowLocked = document.pointerLockElement === self.canvas;
      if (nowLocked && !self.locked) {
        self.locked = true;
        if (self.onLock) self.onLock();
      } else if (!nowLocked && self.locked) {
        self.locked = false;
        if (self.onUnlock) self.onUnlock('user');
      }
    });
  }
  LockMgr.prototype.request = function () {
    if (this.locked) return;
    try { this.canvas.requestPointerLock(); } catch (e) { }
  };
  LockMgr.prototype.exit = function () {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  };

  /* ---------- 读数联动 ---------- */
  function bandOf(cm) {
    if (cm < 25) return { name: '极高灵敏', tip: '准星很"飘"：远点点枪和跟枪都难稳。除非你是纯近战腰射流，建议向 35–50 靠拢。' };
    if (cm < 35) return { name: '偏高', tip: '转身灵活但爆头线难稳。可以接受；如果甩枪测试持续过冲，就往上调。' };
    if (cm <= 50) return { name: '均衡 · 推荐区间', tip: '烽火地带中距离交火 + 稳定爆头线的甜点区，建议先固定在这里练。' };
    if (cm <= 65) return { name: '偏低', tip: '远点很稳，但近战吃亏。需要 ≥45cm 大鼠标垫；枪法不稳的新手可以暂时待在这里。' };
    return { name: '极低', tip: '贴身基本转不动。除非纯架枪流，不建议普通玩家。' };
  }
  function refreshReadouts() {
    var cmTxt = fmt(SL.cm360, 1);
    $('hudCm').textContent = 'cm/360 ' + cmTxt + (SL.measured ? ' · 实测' : ' · 估计');
    var pill = $('flickCalPill');
    pill.className = 'pill ' + (SL.measured ? 'live' : 'guess');
    pill.textContent = SL.measured ? '实测灵敏度' : '估计灵敏度';
    $('flickCalCm').textContent = cmTxt + ' cm/360';
    // 04 面板
    $('calcCurCm').textContent = cmTxt + ' cm';
    $('calcCounts').textContent = Math.round(countsPer360()).toLocaleString();
    $('calcDegPad').textContent = fmt(degPerPad(), 0) + '°';
    calcUpdate();
    // 倍镜面板
    scopeStats();
    // 01 结果区（若已算过）
    if ($('calResultBox').classList.contains('show')) calShow();
  }
  function calShow() {
    $('calResultBox').classList.add('show');
    $('calCm').textContent = fmt(SL.cm360, 1);
    $('calDeg').textContent = fmt(360 / SL.turns, 0) + '°';
    $('calCpi').textContent = SL.dpi;
    var b = bandOf(SL.cm360);
    $('calVerdict').innerHTML =
      '你现在一次整垫滑扫转 <b>' + fmt(360 / SL.turns, 0) + '°</b>，灵敏度档位属于 <b>' + b.name + '</b>。' +
      (SL.measured ? '' : '<span class="pill guess">估计值</span> 建议按 01 的整垫 360 法实测一遍。') +
      '<br>' + b.tip;
  }

  /* ---------- 01 校准 ---------- */
  var calPan = new Panorama($('calCanvas'));
  var calLock = new LockMgr($('calCanvas'));
  var calSwipe = { counting: false, counts: 0 };

  calLock.onMove = function (dx) {
    if (calSwipe.counting) {
      calSwipe.counts += Math.abs(dx);
      calPan.yaw += dx * degPerCount();
      $('swipeCounts').textContent = Math.round(calSwipe.counts);
      $('swipeDeg').textContent = fmt(calPan.yaw, 1) + '°';
    }
  };
  calLock.onKey = function (e) {
    if (e.code === 'Space') { e.preventDefault(); finishSwipe(); }
  };
  calLock.onUnlock = function () { if (calSwipe.counting) finishSwipe(); };

  var lastSwipeCounts = 0;
  function swipeCalc() {
    var counts = lastSwipeCounts;
    var dist = parseFloat($('swipeDist').value) || 0;
    if (counts < 50 || dist < 1) { $('derivedCpi').textContent = '—'; return; }
    var cpi = counts * 2.54 / dist;
    $('derivedCpi').textContent = Math.round(cpi).toLocaleString();
    var off = Math.abs(cpi - SL.dpi) / SL.dpi;
    $('accelWarn').style.display = off > 0.08 ? 'block' : 'none';
    $('cpiOk').style.display = off <= 0.08 ? 'block' : 'none';
  }
  $('swipeDist').addEventListener('input', swipeCalc);

  function calLoop() {
    calPan.draw();
    if (calSwipe.counting) requestAnimationFrame(calLoop);
  }
  $('btnSwipe').addEventListener('click', function () {
    calSwipe.counting = true; calSwipe.counts = 0; calPan.yaw = 0;
    $('swipeCounts').textContent = '0'; $('swipeDeg').textContent = '0.0°';
    $('calOverlay').classList.add('hidden');
    calLock.request();
    calLoop();
    setTimeout(function () {
      if (!calLock.locked && calSwipe.counting) {
        calSwipe.counting = false;
        $('calOverlay').classList.remove('hidden');
      }
    }, 900);
  });
  function finishSwipe() {
    calSwipe.counting = false;
    calLock.exit();
    $('calOverlay').classList.remove('hidden');
    lastSwipeCounts = Math.round(calSwipe.counts);
    if (lastSwipeCounts < 50) return;
    $('swipeDist').value = clamp(SL.padW, 5, 120);
    $('swipeResultBox').classList.add('show');
    swipeCalc();
  }

  $('btnCal').addEventListener('click', function () {
    var turns = parseFloat($('turnsPer360').value);
    var padW = parseFloat($('padW').value);
    var dpi = parseFloat($('dpi').value);
    if (!(turns > 0) || !(padW > 0) || !(dpi > 0)) return;
    SL.turns = turns; SL.padW = padW; SL.dpi = dpi;
    SL.cm360 = turns * padW;
    SL.measured = true;
    save(); calShow(); refreshReadouts();
  });
  ['dpi', 'padW'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      var x = parseFloat($(id).value);
      if (x > 0) { SL[id === 'dpi' ? 'dpi' : 'padW'] = x; save(); refreshReadouts(); }
    });
  });

  /* ---------- 02 甩枪测试 ---------- */
  var flickPan = new Panorama($('flickCanvas'));
  var flickLock = new LockMgr($('flickCanvas'));
  var FLICK_N = 10;
  var flick = { state: 'idle', trials: [], cur: 0, nextTimer: null };

  flickLock.onMove = function (dx) {
    if (flick.state !== 'run') return;
    flickPan.yaw += dx * degPerCount();
  };
  flickLock.onDown = flickFire;
  flickLock.onUnlock = function () {
    if (flick.state === 'run') { // 用户按 ESC / 失焦 → 中止
      flick.state = 'idle';
      clearTimeout(flick.nextTimer);
      flickPan.target = null; flickPan.flash = null;
      flickShowOverlay('已中止', '随时重新点击「开始 10 连甩」再试。');
      $('flickProg').textContent = '0 / 10'; $('flickLast').textContent = '—';
    }
  };
  flickLock.onLock = function () {
    flick.state = 'run';
    flickNewTrial();
    flickLoop();
  };
  function flickShowOverlay(big, sm) {
    var ov = $('flickOverlay');
    ov.querySelector('.big').textContent = big;
    ov.querySelector('.sm').textContent = sm;
    ov.classList.remove('hidden');
  }
  function flickNewTrial() {
    flickPan.yaw = 0;
    // 左右各半，打乱顺序，目标 12°–35°
    var signs = [];
    for (var i = 0; i < FLICK_N; i++) signs.push(i % 2 ? -1 : 1);
    signs.sort(function () { return Math.random() - 0.5; });
    var sign = signs[flick.cur] || 1;
    flickPan.target = { deg: sign * (12 + Math.random() * 23), radius: 3 };
    flickPan.flash = null;
  }
  $('btnFlick').addEventListener('click', function () {
    if (flick.state !== 'idle') return;
    flick.trials = []; flick.cur = 0;
    $('flickOverlay').classList.add('hidden');
    $('flickResultBox').classList.remove('show');
    $('flickProg').textContent = '0 / 10'; $('flickLast').textContent = '—';
    flickLock.request();
    setTimeout(function () {
      if (!flickLock.locked && flick.state === 'idle') {
        flickShowOverlay('未能锁定鼠标', '浏览器拦截了鼠标锁定；换个位置再点一次「开始 10 连甩」。');
      }
    }, 900);
  });
  function flickLoop() {
    if (flick.state !== 'run') return;
    flickPan.info = { t1: (flick.cur + 1) + ' / ' + FLICK_N, t2: fmt(flickPan.yaw, 1) + '°' };
    flickPan.draw();
    requestAnimationFrame(flickLoop);
  }
  function flickFire() {
    if (flick.state !== 'run' || !flickPan.target) return;
    var err = flickPan.yaw - flickPan.target.deg;
    flick.trials.push({ err: err, target: flickPan.target.deg });
    flickPan.target = null;
    flickPan.flash = { until: performance.now() + 480, err: err };
    $('flickLast').textContent = (err >= 0 ? '+' : '−') + fmt(Math.abs(err), 1) + '°';
    $('flickProg').textContent = flick.trials.length + ' / ' + FLICK_N;
    flick.cur++;
    if (flick.cur >= FLICK_N) {
      flick.state = 'done';
      flickLock.exit();
      setTimeout(flickResult, 250);
    } else {
      flick.nextTimer = setTimeout(flickNewTrial, 480);
    }
  }
  function flickResult() {
    var es = flick.trials.map(function (t) { return t.err; });
    var ts = flick.trials.map(function (t) { return t.target; });
    var n = es.length; if (!n) return;
    var mean = es.reduce(function (a, b) { return a + b; }, 0) / n;
    var std = Math.sqrt(es.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / n);
    var meanAbs = es.reduce(function (a, b) { return a + Math.abs(b); }, 0) / n;
    var meanTarget = ts.reduce(function (a, b) { return a + Math.abs(b); }, 0) / n;
    var sameSign = es.filter(function (e) { return Math.sign(e) === Math.sign(mean) && Math.abs(e) > 0.5; }).length;

    $('flickMean').textContent = (mean >= 0 ? '+' : '−') + fmt(Math.abs(mean), 1) + '°';
    $('flickStd').textContent = '±' + fmt(std, 1) + '°';
    $('flickMeanAbs').textContent = fmt(meanAbs, 1) + '°';
    var verdictEl = $('flickVerdict');
    var suggestedCm = null;

    if (Math.abs(mean) >= 2.5 && sameSign / n >= 0.6) {
      var factor = clamp(1 + mean / meanTarget, 0.65, 1.5);
      suggestedCm = clamp(SL.cm360 * factor, 10, 100);
      if (mean > 0) {
        verdictEl.innerHTML = '<b>持续过冲 ' + fmt(mean, 1) + '°</b>（10 枪里 ' + sameSign + ' 枪冲过头）：你的灵敏度对现在的你来说<b>偏高</b>，手腕/手臂"刹不住"。' +
          '建议把目标调到 <b>' + fmt(suggestedCm, 0) + ' cm/360</b>（已自动填入 04 换算器），调完先适应 3 天再评价。';
      } else {
        verdictEl.innerHTML = '<b>持续欠到位 ' + fmt(Math.abs(mean), 1) + '°</b>（10 枪里 ' + sameSign + ' 枪没甩够）：你的灵敏度<b>偏低</b>，发力"够不着"。' +
          '建议把目标调到 <b>' + fmt(suggestedCm, 0) + ' cm/360</b>（已自动填入 04 换算器），调完先适应 3 天再评价。';
      }
      $('calcTargetCm').value = Math.round(suggestedCm);
    } else if (std >= 5) {
      verdictEl.innerHTML = '<b>误差忽左忽右（波动 ±' + fmt(std, 1) + '°）</b>——方向不稳定，这不是灵敏度问题，是肌肉记忆还没定型。<b>先固定当前灵敏度练两周</b>，别急着调。';
    } else if (meanAbs <= 2.5) {
      verdictEl.innerHTML = '<b>控制得很好</b>（平均绝对误差 ' + fmt(meanAbs, 1) + '°）：当前灵敏度对你合适，<b>保持不动</b>，接下来练跟枪和实战节奏。';
    } else {
      verdictEl.innerHTML = '平均偏差 ' + fmt(meanAbs, 1) + '°、无固定方向：在可接受范围。想更准就把 <b>03 跟枪</b> 和每天 50 甩安排上；不急着动灵敏度。';
    }

    $('flickResultBox').classList.add('show');
    if (window.SL_charts) window.SL_charts.flick('chart-flick', es, ts);
    flickShowOverlay('完成 10 连甩', '成绩已在下方；想再测一遍点「开始 10 连甩」。');
    calcUpdate();
    flick.state = 'idle';
  }

  /* ---------- 02b 垂直甩枪测试 ---------- */
  var vertPan = new Panorama($('vertCanvas'));
  vertPan.vruler = true;
  var vertLock = new LockMgr($('vertCanvas'));
  var VERT_N = 10;
  var vert = { state: 'idle', trials: [], cur: 0, nextTimer: null };
  function degPerCountV() { return degPerCount() * (SL.vertFactor || 1); }

  vertLock.onMove = function (dx, dy) {
    if (vert.state !== 'run') return;
    vertPan.pitch -= dy * degPerCountV(); // 只取垂直分量，水平位移忽略
  };
  vertLock.onDown = vertFire;
  vertLock.onUnlock = function () {
    if (vert.state === 'run') {
      vert.state = 'idle';
      clearTimeout(vert.nextTimer);
      vertPan.target = null; vertPan.flash = null;
      vertShowOverlay('已中止', '随时重新点击「开始垂直 10 连甩」再试。');
      $('vertProg').textContent = '0 / 10'; $('vertLast').textContent = '—';
    }
  };
  vertLock.onLock = function () { vert.state = 'run'; vertNewTrial(); vertLoop(); };
  function vertShowOverlay(big, sm) {
    var ov = $('vertOverlay');
    ov.querySelector('.big').textContent = big;
    ov.querySelector('.sm').textContent = sm;
    ov.classList.remove('hidden');
  }
  function vertNewTrial() {
    vertPan.pitch = 0;
    // 上下各半，打乱顺序，目标 ±5°–15°
    var signs = [];
    for (var i = 0; i < VERT_N; i++) signs.push(i % 2 ? -1 : 1);
    signs.sort(function () { return Math.random() - 0.5; });
    var sign = signs[vert.cur] || 1;
    vertPan.target = { deg: 0, pitch: sign * (5 + Math.random() * 10), radius: 3, axis: 'v' };
    vertPan.flash = null;
  }
  $('btnVert').addEventListener('click', function () {
    if (vert.state !== 'idle') return;
    vert.trials = []; vert.cur = 0;
    $('vertOverlay').classList.add('hidden');
    $('vertResultBox').classList.remove('show');
    $('vertProg').textContent = '0 / 10'; $('vertLast').textContent = '—';
    vertLock.request();
    setTimeout(function () {
      if (!vertLock.locked && vert.state === 'idle') {
        vertShowOverlay('未能锁定鼠标', '浏览器拦截了鼠标锁定；换个位置再点一次「开始垂直 10 连甩」。');
      }
    }, 900);
  });
  function vertLoop() {
    if (vert.state !== 'run') return;
    vertPan.info = { t1: (vert.cur + 1) + ' / ' + VERT_N, t2: fmt(vertPan.pitch, 1) + '°' };
    vertPan.draw();
    requestAnimationFrame(vertLoop);
  }
  function vertFire() {
    if (vert.state !== 'run' || !vertPan.target) return;
    var err = vertPan.pitch - vertPan.target.pitch;
    vert.trials.push({ err: err, target: vertPan.target.pitch });
    vertPan.target = null;
    vertPan.flash = { until: performance.now() + 480, err: err };
    $('vertLast').textContent = (err >= 0 ? '+' : '−') + fmt(Math.abs(err), 1) + '°';
    $('vertProg').textContent = vert.trials.length + ' / ' + VERT_N;
    vert.cur++;
    if (vert.cur >= VERT_N) {
      vert.state = 'done';
      vertLock.exit();
      setTimeout(vertResult, 250);
    } else {
      vert.nextTimer = setTimeout(vertNewTrial, 480);
    }
  }
  function vertResult() {
    var es = vert.trials.map(function (t) { return t.err; });
    var ts = vert.trials.map(function (t) { return t.target; });
    var n = es.length; if (!n) { vert.state = 'idle'; return; }
    var mean = es.reduce(function (a, b) { return a + b; }, 0) / n;
    var std = Math.sqrt(es.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / n);
    var meanAbs = es.reduce(function (a, b) { return a + Math.abs(b); }, 0) / n;
    var meanTarget = ts.reduce(function (a, b) { return a + Math.abs(b); }, 0) / n;
    var sameSign = es.filter(function (e) { return Math.sign(e) === Math.sign(mean) && Math.abs(e) > 0.5; }).length;

    $('vertMean').textContent = (mean >= 0 ? '+' : '−') + fmt(Math.abs(mean), 1) + '°';
    $('vertStd').textContent = '±' + fmt(std, 1) + '°';
    $('vertMeanAbs').textContent = fmt(meanAbs, 1) + '°';

    var verdictEl = $('vertVerdict');
    var factor = SL.vertFactor || 1;
    if (Math.abs(mean) >= 2 && sameSign / n >= 0.6) {
      var adj = clamp(factor * meanTarget / (meanTarget + mean), 0.4, 2.5);
      if (mean > 0) {
        verdictEl.innerHTML = '<b>持续过冲 ' + fmt(mean, 1) + '°</b>（10 枪里 ' + sameSign + ' 枪冲过头）：垂直方向对你来说<b>偏快</b>，抬手总是"顶过头"。建议垂直系数 → <b>' + fmt(adj, 2) + '</b>（多数人 0.8–1.2 之间最舒服），改完用压枪实战感受验证。';
      } else {
        verdictEl.innerHTML = '<b>持续欠到位 ' + fmt(Math.abs(mean), 1) + '°</b>（10 枪里 ' + sameSign + ' 枪没甩够）：垂直方向<b>偏慢</b>。建议垂直系数 → <b>' + fmt(adj, 2) + '</b>，改完先适应 3 天再评价。';
      }
    } else if (std >= 4.5) {
      verdictEl.innerHTML = '<b>上下忽过忽欠（波动 ±' + fmt(std, 1) + '°）</b>：垂直的肌肉记忆没定型，常见于上下发力紧张。先把系数固定在 1.0 练两周，别来回调。';
    } else if (meanAbs <= 2.5) {
      verdictEl.innerHTML = '<b>垂直控制良好</b>（平均绝对误差 ' + fmt(meanAbs, 1) + '°）：垂直系数保持 ' + fmt(factor, 2) + ' 即可，重点去练压枪节奏。';
    } else {
      verdictEl.innerHTML = '平均偏差 ' + fmt(meanAbs, 1) + '°、无固定方向：可接受范围，垂直系数不用动，多练。';
    }

    $('vertResultBox').classList.add('show');
    if (window.SL_charts) window.SL_charts.flick('chart-vert', es, ts);
    vertShowOverlay('完成垂直 10 连甩', '成绩已在下方；想再测一遍点「开始垂直 10 连甩」。');
    vert.state = 'idle';
  }
  $('vertFactor').addEventListener('change', function () {
    var x = parseFloat($('vertFactor').value);
    if (x > 0 && x <= 5) { SL.vertFactor = x; save(); }
  });

  /* ---------- 02c 倍镜模拟测试 ---------- */
  var scopePan = new Panorama($('scopeCanvas'));
  scopePan.setZoom(2);
  var scopeLock = new LockMgr($('scopeCanvas'));
  var SCOPE_N = 10;
  var scope = { state: 'idle', trials: [], cur: 0, nextTimer: null, m: 2, curEdited: false };

  function scopeVals() {
    var hip = parseFloat($('scopeHip').value);
    var cur = parseFloat($('scopeCur').value);
    return { hip: hip > 0 ? hip : 0, cur: cur > 0 ? cur : 0 };
  }
  function scopeCm() {
    var v = scopeVals();
    if (!(v.hip > 0 && v.cur > 0)) return SL.cm360; // 档位没填全时按与腰射相同模拟
    return SL.cm360 * v.hip / v.cur;
  }
  function scopeDegPerCount() { return 360 / (scopeCm() / 2.54 * SL.dpi); }
  function scopeStats() {
    var v = scopeVals();
    $('scopeTargetCm').textContent = fmt(SL.cm360 * scope.m, 1);
    $('scopeCurCm').textContent = (v.hip > 0 && v.cur > 0) ? fmt(SL.cm360 * v.hip / v.cur, 1) : '—';
  }
  Array.prototype.forEach.call(document.querySelectorAll('#scopeMGroup button'), function (b) {
    b.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('#scopeMGroup button'), function (x) { x.classList.remove('active'); });
      b.classList.add('active');
      scope.m = parseFloat(b.getAttribute('data-m'));
      scopePan.setZoom(scope.m);
      if (!scope.curEdited) {
        var hip = parseFloat($('scopeHip').value);
        if (hip > 0) $('scopeCur').value = fmt(hip / scope.m, 2);
      }
      scopeStats();
    });
  });
  $('scopeHip').addEventListener('input', function () {
    if (!scope.curEdited) {
      var hip = parseFloat($('scopeHip').value);
      if (hip > 0) $('scopeCur').value = fmt(hip / scope.m, 2);
    }
    scopeStats();
  });
  $('scopeCur').addEventListener('input', function () { scope.curEdited = true; scopeStats(); });

  scopeLock.onMove = function (dx) {
    if (scope.state !== 'run') return;
    scopePan.yaw += dx * scopeDegPerCount();
  };
  scopeLock.onDown = scopeFire;
  scopeLock.onUnlock = function () {
    if (scope.state === 'run') {
      scope.state = 'idle';
      clearTimeout(scope.nextTimer);
      scopePan.target = null; scopePan.flash = null;
      scopeShowOverlay('已中止', '随时重新点击「开始倍镜 10 连甩」再试。');
      $('scopeProg').textContent = '0 / 10'; $('scopeLast').textContent = '—';
    }
  };
  scopeLock.onLock = function () { scope.state = 'run'; scopeNewTrial(); scopeLoop(); };
  function scopeShowOverlay(big, sm) {
    var ov = $('scopeOverlay');
    ov.querySelector('.big').textContent = big;
    ov.querySelector('.sm').textContent = sm;
    ov.classList.remove('hidden');
  }
  function scopeNewTrial() {
    scopePan.yaw = 0;
    // 左右各半，打乱顺序，目标 12°–35°（开镜后的世界角度）
    var signs = [];
    for (var i = 0; i < SCOPE_N; i++) signs.push(i % 2 ? -1 : 1);
    signs.sort(function () { return Math.random() - 0.5; });
    var sign = signs[scope.cur] || 1;
    scopePan.target = { deg: sign * (12 + Math.random() * 23), pitch: 0, radius: 3, axis: 'h' };
    scopePan.flash = null;
  }
  $('btnScope').addEventListener('click', function () {
    if (scope.state !== 'idle') return;
    scope.trials = []; scope.cur = 0;
    $('scopeOverlay').classList.add('hidden');
    $('scopeResultBox').classList.remove('show');
    $('scopeProg').textContent = '0 / 10'; $('scopeLast').textContent = '—';
    scopeLock.request();
    setTimeout(function () {
      if (!scopeLock.locked && scope.state === 'idle') {
        scopeShowOverlay('未能锁定鼠标', '浏览器拦截了鼠标锁定；换个位置再点一次「开始倍镜 10 连甩」。');
      }
    }, 900);
  });
  function scopeLoop() {
    if (scope.state !== 'run') return;
    scopePan.info = { t1: (scope.cur + 1) + ' / ' + SCOPE_N, t2: scope.m + 'x · ' + fmt(scopePan.yaw, 1) + '°' };
    scopePan.draw();
    requestAnimationFrame(scopeLoop);
  }
  function scopeFire() {
    if (scope.state !== 'run' || !scopePan.target) return;
    var err = scopePan.yaw - scopePan.target.deg;
    scope.trials.push({ err: err, target: scopePan.target.deg });
    scopePan.target = null;
    scopePan.flash = { until: performance.now() + 480, err: err };
    $('scopeLast').textContent = (err >= 0 ? '+' : '−') + fmt(Math.abs(err), 1) + '°';
    $('scopeProg').textContent = scope.trials.length + ' / ' + SCOPE_N;
    scope.cur++;
    if (scope.cur >= SCOPE_N) {
      scope.state = 'done';
      scopeLock.exit();
      setTimeout(scopeResult, 250);
    } else {
      scope.nextTimer = setTimeout(scopeNewTrial, 480);
    }
  }
  function scopeResult() {
    var v = scopeVals();
    if (!(v.hip > 0 && v.cur > 0)) {
      $('scopeVerdict').innerHTML = '请先把<strong>腰射基准档位</strong>和<strong>该倍镜当前档位</strong>填完整再测，否则模拟不出你在游戏里的手感。';
      $('scopeResultBox').classList.add('show');
      scope.state = 'idle';
      return;
    }
    var es = scope.trials.map(function (t) { return t.err; });
    var n = es.length; if (!n) { scope.state = 'idle'; return; }
    var mean = es.reduce(function (a, b) { return a + b; }, 0) / n;
    var std = Math.sqrt(es.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / n);
    var meanTarget = scope.trials.reduce(function (a, t) { return a + Math.abs(t.target); }, 0) / n;
    var sameSign = es.filter(function (e) { return Math.sign(e) === Math.sign(mean) && Math.abs(e) > 0.5; }).length;

    var stdSlider = v.hip / scope.m;
    var cmCur = scopeCm(), cmTgt = SL.cm360 * scope.m;
    var diff = cmCur / cmTgt;
    var spd = diff < 0.92 ? '<b>比标准快约 ' + fmt((1 - diff) * 100, 0) + '%</b>'
      : diff > 1.08 ? '<b>比标准慢约 ' + fmt((diff - 1) * 100, 0) + '%</b>'
        : '与标准接近';
    var head = '当前该倍镜 cm/360 = <b>' + fmt(cmCur, 1) + '</b>，目标 = <b>' + fmt(cmTgt, 1) + '</b>（腰射 ' + fmt(SL.cm360, 1) + ' × ' + scope.m + '）——' + spd + '。';
    var tail;
    if (Math.abs(mean) >= 2.5 && sameSign / n >= 0.6) {
      var adj = clamp(v.cur * meanTarget / (meanTarget + mean), v.cur * 0.5, v.cur * 2);
      tail = '<br>10 枪<b>' + (mean > 0 ? '持续过冲' : '持续欠到位') + ' ' + fmt(Math.abs(mean), 1) + '°</b>：先按标准把该倍镜档位设为 <b>' + fmt(stdSlider, 2) + '</b>（腰射 ÷ 倍率）；若想按现有发力习惯修正，可试 <b>' + fmt(adj, 2) + '</b>。';
    } else if (std >= 5) {
      tail = '<br>误差方向不稳定（±' + fmt(std, 1) + '°）：先把档位固定在标准 <b>' + fmt(stdSlider, 2) + '</b>（腰射 ÷ 倍率），这是肌肉记忆问题，靠固定+练习解决。';
    } else {
      tail = '<br>控制稳定：标准一致手感档位 ≈ <b>' + fmt(stdSlider, 2) + '</b>（腰射 ÷ 倍率）。设好后在游戏靶场开这个倍镜做一次整垫滑扫，放大画面里的转角应该约为腰射的 1/' + scope.m + '。';
    }
    $('scopeVerdict').innerHTML = head + tail;
    $('scopeResultBox').classList.add('show');
    scopeShowOverlay('完成倍镜 10 连甩', '成绩已在下方；想再测一遍点「开始倍镜 10 连甩」。');
    scope.state = 'idle';
  }

  /* ---------- 03 跟枪测试 ---------- */
  var trackPan = new Panorama($('trackCanvas'));
  var trackLock = new LockMgr($('trackCanvas'));
  var TRACK_DUR = 15, TRACK_AMP = 32, TRACK_T = 4.0;
  var track = { state: 'idle', t0: 0, series: [], onCount: 0, frames: 0, sampleSkip: 0 };

  trackLock.onMove = function (dx) {
    if (track.state !== 'run') return;
    trackPan.yaw += dx * degPerCount();
  };
  trackLock.onUnlock = function () {
    if (track.state === 'run') {
      track.state = 'idle';
      trackShowOverlay('已中止', '随时重新点击「开始 15 秒跟枪」再试。');
      $('trackLeft').textContent = '15.0s'; $('trackLive').textContent = '0%';
    }
  };
  trackLock.onLock = function () {
    track.state = 'run';
    track.t0 = performance.now();
    trackLoop();
  };
  function trackShowOverlay(big, sm) {
    var ov = $('trackOverlay');
    ov.querySelector('.big').textContent = big;
    ov.querySelector('.sm').textContent = sm;
    ov.classList.remove('hidden');
  }
  $('btnTrack').addEventListener('click', function () {
    if (track.state !== 'idle') return;
    track.series = []; track.onCount = 0; track.frames = 0;
    trackPan.yaw = 0; trackPan.target = { deg: 0, radius: 3 };
    $('trackOverlay').classList.add('hidden');
    $('trackResultBox').classList.remove('show');
    $('trackLeft').textContent = '15.0s'; $('trackLive').textContent = '0%';
    trackLock.request();
    setTimeout(function () {
      if (!trackLock.locked && track.state === 'idle') {
        trackShowOverlay('未能锁定鼠标', '浏览器拦截了鼠标锁定；换个位置再点一次「开始 15 秒跟枪」。');
      }
    }, 900);
  });
  function trackLoop() {
    if (track.state !== 'run') return;
    var t = (performance.now() - track.t0) / 1000;
    var targetYaw = TRACK_AMP * Math.sin(2 * Math.PI * t / TRACK_T);
    trackPan.target.deg = targetYaw;
    var err = trackPan.yaw - targetYaw;
    var on = Math.abs(err) <= 3;
    track.frames++;
    if (on) track.onCount++;
    if (track.frames % 2 === 0) track.series.push([Math.round(t * 10) / 10, Math.round(err * 10) / 10]);
    var left = Math.max(0, TRACK_DUR - t);
    $('trackLeft').textContent = fmt(left, 1) + 's';
    $('trackLive').textContent = Math.round(100 * track.onCount / track.frames) + '%';
    trackPan.info = { t1: fmt(left, 1) + 's', t2: fmt(err, 1) + '° ' + (on ? '在靶' : '脱靶') };
    trackPan.draw();
    if (t >= TRACK_DUR) {
      track.state = 'done';
      trackLock.exit();
      setTimeout(trackResult, 250);
      return;
    }
    requestAnimationFrame(trackLoop);
  }
  function trackResult() {
    var s = track.series, n = s.length; if (!n) { track.state = 'idle'; return; }
    var errs = s.map(function (d) { return d[1]; });
    var mean = errs.reduce(function (a, b) { return a + b; }, 0) / n;
    var meanAbs = errs.reduce(function (a, b) { return a + Math.abs(b); }, 0) / n;
    var std = Math.sqrt(errs.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / n);
    var pct = Math.round(100 * track.onCount / Math.max(1, track.frames));

    $('trackOnTarget').textContent = pct + '%';
    $('trackMeanAbs').textContent = fmt(meanAbs, 1) + '°';
    $('trackJitter').textContent = '±' + fmt(std, 1) + '°';

    var v = $('trackVerdict');
    var flickMean = flick.trials.length ? flick.trials.reduce(function (a, t) { return a + t.err; }, 0) / flick.trials.length : null;
    if (pct >= 70) {
      v.innerHTML = '<b>优秀</b>：在靶 ' + pct + '%，你的跟枪已经能支撑中距离对枪。保持每天 3 轮巩固即可。';
    } else if (pct >= 50) {
      v.innerHTML = '<b>良好</b>：在靶 ' + pct + '%。注意平滑——准星应该"贴"着靶子走，而不是追上又滑过。';
    } else {
      var why;
      if (flickMean !== null && flickMean > 2.5) why = '结合 02 的持续过冲，你的<b>灵敏度可能偏高</b>：跟枪来回修正、越修越抖。优先按 04 的建议降灵敏。';
      else if (flickMean !== null && flickMean < -2.5) why = '结合 02 的持续欠到位，你的<b>灵敏度可能偏低</b>：手臂行程不够、总慢半拍。优先按 04 的建议升灵敏。';
      else if (std > meanAbs * 1.1) why = '误差来回抖（±' + fmt(std, 1) + '°）：典型的"追-过-回"循环。把灵敏度<b>微降 10%</b>，或专注放慢手腕让准星"滑"过去。';
      else why = '整体滞后：跟枪速度跟不上目标。这是练习量的问题——每天 3 轮，两周见效，先别动灵敏度。';
      v.innerHTML = '<b>偏弱</b>（在靶 ' + pct + '%）：' + why;
    }

    $('trackResultBox').classList.add('show');
    if (window.SL_charts) window.SL_charts.track(s);
    trackShowOverlay('完成 15 秒跟枪', '成绩已在下方；想再测一遍点「开始 15 秒跟枪」。');
    track.state = 'idle';
  }

  /* ---------- 04 换算器 ---------- */
  function calcUpdate() {
    var slider = parseFloat($('calcSliderCur').value);
    var target = parseFloat($('calcTargetCm').value);
    if (!(slider > 0) || !(target > 0) || !(SL.cm360 > 0)) {
      $('calcNewSlider').textContent = '—'; $('calcRatio').textContent = '—';
      return;
    }
    var ratio = SL.cm360 / target;
    $('calcNewSlider').textContent = fmt(slider * ratio, 2);
    $('calcRatio').textContent = '× ' + fmt(ratio, 2);
  }
  $('calcSliderCur').addEventListener('input', calcUpdate);
  $('calcTargetCm').addEventListener('input', calcUpdate);
  Array.prototype.forEach.call(document.querySelectorAll('#targetPresets button'), function (b) {
    b.addEventListener('click', function () {
      $('calcTargetCm').value = b.getAttribute('data-cm');
      calcUpdate();
    });
  });

  /* ---------- 重置 ---------- */
  $('btnReset').addEventListener('click', function () {
    try { localStorage.removeItem(STORE_KEY); } catch (e) { }
    location.reload();
  });

  /* ---------- 窗口尺寸变化 ---------- */
  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      calPan.resize(); flickPan.resize(); trackPan.resize(); vertPan.resize(); scopePan.resize();
      calPan.draw(); flickPan.draw(); trackPan.draw(); vertPan.draw(); scopePan.draw();
    }, 150);
  });

  /* ---------- 初始化 ---------- */
  load();
  $('dpi').value = SL.dpi;
  $('padW').value = SL.padW;
  $('turnsPer360').value = SL.turns;
  $('vertFactor').value = SL.vertFactor;
  refreshReadouts();
  if (SL.measured) calShow();
  // 初始静态画面
  var initialDraw = function () { calPan.draw(); flickPan.draw(); trackPan.draw(); vertPan.draw(); scopePan.draw(); };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(initialDraw); else initialDraw();
})();
