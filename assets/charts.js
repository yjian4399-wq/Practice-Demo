/* 烽火地带灵敏度实验室 - 结果图表（ECharts） */
(function () {
  'use strict';

  var css = getComputedStyle(document.documentElement);
  function v(name) { return css.getPropertyValue(name).trim(); }
  var accent = v('--accent'), accent2 = v('--accent2');
  var ink = v('--ink'), muted = v('--muted'), rule = v('--rule'), ok = v('--ok');

  var charts = {};
  function getChart(id) {
    var el = document.getElementById(id);
    if (!el || !window.echarts) return null;
    if (!charts[id]) charts[id] = echarts.init(el, null, { renderer: 'svg' });
    return charts[id];
  }
  window.addEventListener('resize', function () {
    Object.keys(charts).forEach(function (k) { charts[k].resize(); });
  });

  function baseAxis() {
    return {
      axisLine: { lineStyle: { color: rule } },
      axisLabel: { color: muted },
      splitLine: { lineStyle: { color: rule, opacity: 0.5 } }
    };
  }

  /* 甩枪误差柱状图（水平 / 垂直通用） */
  function flickChart(id, errors, targets) {
    var chart = getChart(id);
    if (!chart) return;
    chart.setOption({
      animation: false,
      grid: { left: 52, right: 20, top: 40, bottom: 44 },
      tooltip: {
        appendToBody: true,
        formatter: function (ps) {
          var p = ps[0];
          var i = p.dataIndex;
          return '第 ' + (i + 1) + ' 枪 &nbsp;目标 ' + targets[i] + '°<br>误差 <b>' + (errors[i] >= 0 ? '+' : '') + errors[i].toFixed(1) + '°</b>' +
            (errors[i] >= 0 ? '（过冲）' : '（欠到位）');
        }
      },
      xAxis: Object.assign({ type: 'category', data: errors.map(function (_, i) { return '第' + (i + 1) + '枪'; }) }, baseAxis()),
      yAxis: Object.assign({ type: 'value', name: '误差(°)', nameTextStyle: { color: muted } }, baseAxis()),
      series: [{
        type: 'bar',
        barWidth: '55%',
        data: errors.map(function (e) {
          return { value: e, itemStyle: { color: e >= 0 ? accent : accent2 } };
        }),
        markLine: {
          symbol: 'none', silent: true,
          lineStyle: { color: rule, type: 'solid' },
          data: [{ yAxis: 0 }]
        }
      }]
    }, true);
  }

  /* 跟枪误差曲线 */
  function trackChart(series) {
    var chart = getChart('chart-track');
    if (!chart) return;
    chart.setOption({
      animation: false,
      grid: { left: 52, right: 20, top: 40, bottom: 44 },
      tooltip: {
        appendToBody: true,
        trigger: 'axis',
        formatter: function (ps) {
          var p = ps[0];
          return p.value[0].toFixed(1) + 's &nbsp;误差 <b>' + (p.value[1] >= 0 ? '+' : '') + p.value[1].toFixed(1) + '°</b>' +
            (Math.abs(p.value[1]) <= 3 ? '（在靶）' : '（脱靶）');
        }
      },
      xAxis: Object.assign({
        type: 'value', min: 0, max: 15, name: '时间(s)', nameTextStyle: { color: muted }
      }, baseAxis()),
      yAxis: Object.assign({ type: 'value', name: '误差(°)', nameTextStyle: { color: muted } }, baseAxis()),
      series: [{
        type: 'line',
        data: series,
        showSymbol: false,
        lineStyle: { color: accent, width: 2 },
        areaStyle: { color: accent + '14' },
        markLine: { symbol: 'none', silent: true, lineStyle: { color: rule }, data: [{ yAxis: 0 }] },
        markArea: {
          silent: true,
          itemStyle: { color: ok + '1f' },
          data: [[{ xAxis: 0, yAxis: 3 }, { xAxis: 15, yAxis: -3 }]]
        }
      }]
    }, true);
  }

  window.SL_charts = { flick: flickChart, track: trackChart };
})();
