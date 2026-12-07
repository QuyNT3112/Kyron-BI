import React, { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts';
import { AgGridReact } from 'ag-grid-react';
import 'ag-grid-community/styles/ag-grid.css';
import 'ag-grid-community/styles/ag-theme-quartz.css';
import { Download } from 'lucide-react';
import { useAppStore } from '../../store/appStore';

export interface ChartProps {
  visual: any;
  rows: Record<string, any>[];
  loading?: boolean;
  error?: string | null;
  onCrossFilter?: (dimension: string, value: any) => void;
}

const DEFAULT_PALETTE = ['#2563eb', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] !== undefined
    ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
    : sorted[base];
}

export const EChartRenderer: React.FC<ChartProps> = ({
  visual,
  rows,
  loading,
  error,
  onCrossFilter,
}) => {
  const chartRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);
  const theme = useAppStore((s) => s.theme);

  const type = visual.type || 'bar';
  const dim = visual.dimension || (rows[0] ? Object.keys(rows[0])[0] : 'dimension');
  const met = visual.metric || (rows[0] ? Object.keys(rows[0])[1] || Object.keys(rows[0])[0] : 'metric_value');
  const showLegend = visual.showLegend !== false;
  const showLabels = !!visual.showLabels;
  const customColor = visual.color || null;
  const refLine = visual.referenceLine !== undefined && visual.referenceLine !== '' ? Number(visual.referenceLine) : null;

  const option = useMemo(() => {
    if (!rows || rows.length === 0 || ['kpi', 'scorecard', 'table', 'matrix'].includes(type)) return null;

    const categories = rows.map((r) => String(r[dim] ?? 'N/A'));
    const values = rows.map((r) => Number(r[met] ?? r.metric_value ?? 0));
    const isDark = theme === 'dark';
    const textColor = isDark ? '#cbd5e1' : '#334155';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.15)' : 'rgba(15, 23, 42, 0.08)';
    const palette = customColor ? [customColor, ...DEFAULT_PALETTE] : DEFAULT_PALETTE;

    const markLineOpt =
      refLine !== null && Number.isFinite(refLine)
        ? { data: [{ yAxis: refLine, name: 'Target' }], lineStyle: { color: '#ef4444', type: 'dashed' } }
        : undefined;

    const base: any = {
      color: palette,
      backgroundColor: 'transparent',
      tooltip: { trigger: ['pie', 'donut', 'funnel', 'heatmap', 'boxplot'].includes(type) ? 'item' : 'axis' },
      grid: { left: 52, right: 24, top: 24, bottom: showLegend ? 42 : 32, containLabel: true },
    };

    if (type === 'pie' || type === 'donut') {
      return {
        ...base,
        legend: showLegend ? { bottom: 0, textStyle: { color: textColor, fontSize: 11 } } : undefined,
        series: [
          {
            type: 'pie',
            radius: type === 'donut' ? ['44%', '72%'] : '70%',
            center: ['50%', '45%'],
            data: categories.map((name, i) => ({ name, value: values[i] })),
            label: { show: showLabels || true, color: textColor, fontSize: 11 },
          },
        ],
      };
    }

    if (type === 'treemap') {
      return {
        ...base,
        series: [{ type: 'treemap', data: categories.map((name, i) => ({ name, value: values[i] })) }],
      };
    }

    if (type === 'funnel') {
      return {
        ...base,
        series: [{ type: 'funnel', left: '10%', width: '80%', data: categories.map((name, i) => ({ name, value: values[i] })) }],
      };
    }

    if (type === 'gauge') {
      const val = values[0] ?? 0;
      return {
        ...base,
        series: [
          {
            type: 'gauge',
            progress: { show: true },
            detail: { valueAnimation: true, formatter: '{value}', color: textColor, fontSize: 18 },
            data: [{ value: Math.round(val * 100) / 100, name: visual.title || met }],
          },
        ],
      };
    }

    if (type === 'waterfall') {
      const helpers: number[] = [];
      let running = 0;
      for (const v of values) {
        helpers.push(v >= 0 ? running : running + v);
        running += v;
      }
      return {
        ...base,
        xAxis: { type: 'category', data: [...categories, 'Total'], axisLabel: { color: textColor } },
        yAxis: { type: 'value', axisLabel: { color: textColor }, splitLine: { lineStyle: { color: gridColor } } },
        series: [
          {
            name: 'Base',
            type: 'bar',
            stack: 'total',
            itemStyle: { borderColor: 'transparent', color: 'transparent' },
            emphasis: { itemStyle: { borderColor: 'transparent', color: 'transparent' } },
            data: [...helpers, 0],
          },
          {
            name: met,
            type: 'bar',
            stack: 'total',
            label: { show: showLabels, position: 'top', color: textColor },
            data: [...values, running],
            markLine: markLineOpt,
          },
        ],
      };
    }

    if (type === 'histogram') {
      const min = Math.min(...values);
      const max = Math.max(...values);
      const bins = 8;
      const step = max > min ? (max - min) / bins : 1;
      const counts = new Array(bins).fill(0);
      for (const v of values) {
        const idx = Math.min(bins - 1, Math.floor((v - min) / step));
        counts[idx] += 1;
      }
      const binLabels = counts.map((_, i) => `${(min + i * step).toFixed(0)}-${(min + (i + 1) * step).toFixed(0)}`);
      return {
        ...base,
        xAxis: { type: 'category', data: binLabels, axisLabel: { color: textColor, rotate: 20 } },
        yAxis: { type: 'value', axisLabel: { color: textColor }, splitLine: { lineStyle: { color: gridColor } } },
        series: [{ type: 'bar', barWidth: '92%', data: counts, label: { show: showLabels, position: 'top' } }],
      };
    }

    if (type === 'boxplot') {
      const sorted = [...values].sort((a, b) => a - b);
      const box = [
        sorted[0] ?? 0,
        quantile(sorted, 0.25),
        quantile(sorted, 0.5),
        quantile(sorted, 0.75),
        sorted[sorted.length - 1] ?? 0,
      ];
      return {
        ...base,
        xAxis: { type: 'category', data: [met], axisLabel: { color: textColor } },
        yAxis: { type: 'value', axisLabel: { color: textColor }, splitLine: { lineStyle: { color: gridColor } } },
        series: [{ type: 'boxplot', data: [box] }],
      };
    }

    if (type === 'heatmap') {
      const min = Math.min(...values);
      const max = Math.max(...values);
      return {
        ...base,
        xAxis: { type: 'category', data: categories, axisLabel: { color: textColor, rotate: categories.length > 6 ? 25 : 0 } },
        yAxis: { type: 'category', data: [met], axisLabel: { color: textColor } },
        visualMap: { min, max: max === min ? min + 1 : max, calculable: true, orient: 'horizontal', left: 'center', bottom: 0 },
        series: [{ type: 'heatmap', data: categories.map((_, i) => [i, 0, values[i]]), label: { show: true } }],
      };
    }

    if (type === 'bubble') {
      const maxV = Math.max(...values.map(Math.abs), 1);
      return {
        ...base,
        xAxis: { type: 'category', data: categories, axisLabel: { color: textColor } },
        yAxis: { type: 'value', axisLabel: { color: textColor }, splitLine: { lineStyle: { color: gridColor } } },
        series: [
          {
            type: 'scatter',
            data: values,
            symbolSize: (val: number) => Math.max(10, Math.min(48, (Math.abs(val) / maxV) * 44)),
          },
        ],
      };
    }

    if (type === 'horizontal_bar') {
      return {
        ...base,
        xAxis: { type: 'value', axisLabel: { color: textColor }, splitLine: { lineStyle: { color: gridColor } } },
        yAxis: { type: 'category', data: categories, axisLabel: { color: textColor } },
        series: [
          {
            type: 'bar',
            data: values,
            label: { show: showLabels, position: 'right', color: textColor },
            itemStyle: { borderRadius: [0, 4, 4, 0] },
          },
        ],
      };
    }

    if (type === 'scatter') {
      return {
        ...base,
        xAxis: { type: 'category', data: categories, axisLabel: { color: textColor } },
        yAxis: { type: 'value', axisLabel: { color: textColor }, splitLine: { lineStyle: { color: gridColor } } },
        series: [{ type: 'scatter', symbolSize: 12, data: values, markLine: markLineOpt }],
      };
    }

    return {
      ...base,
      legend: showLegend ? { bottom: 0, textStyle: { color: textColor, fontSize: 11 } } : undefined,
      xAxis: { type: 'category', data: categories, axisLabel: { color: textColor, rotate: categories.length > 8 ? 25 : 0 } },
      yAxis: { type: 'value', axisLabel: { color: textColor }, splitLine: { lineStyle: { color: gridColor } } },
      series: [
        {
          name: met,
          type: type === 'area' ? 'line' : type === 'line' ? 'line' : 'bar',
          smooth: type === 'line' || type === 'area',
          areaStyle: type === 'area' ? { opacity: 0.25 } : undefined,
          data: values,
          label: { show: showLabels, position: 'top', color: textColor },
          markLine: markLineOpt,
          itemStyle: type === 'bar' || type === 'stacked_bar' ? { borderRadius: [4, 4, 0, 0] } : undefined,
        },
      ],
    };
  }, [rows, type, dim, met, theme, visual.title, showLegend, showLabels, customColor, refLine]);

  useEffect(() => {
    if (!chartRef.current || !option) return;
    if (!instanceRef.current) {
      instanceRef.current = echarts.init(chartRef.current, undefined, { renderer: 'svg' });
      instanceRef.current.on('click', (params: any) => {
        if (onCrossFilter && params?.name) {
          onCrossFilter(dim, params.name);
        }
      });
    }
    instanceRef.current.setOption(option, true);
    const ro = new ResizeObserver(() => instanceRef.current?.resize());
    ro.observe(chartRef.current);
    return () => {
      ro.disconnect();
    };
  }, [option, dim, onCrossFilter]);

  useEffect(() => {
    return () => {
      instanceRef.current?.dispose();
      instanceRef.current = null;
    };
  }, []);

  const exportSvg = () => {
    if (!instanceRef.current) return;
    const url = instanceRef.current.getDataURL({ type: 'svg' });
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(visual.title || 'chart').replace(/\s+/g, '_')}.svg`;
    a.click();
  };

  if (loading) {
    return <div className="flex h-full items-center justify-center text-xs text-slate-400">Executing DuckDB query...</div>;
  }

  if (error) {
    return <div className="flex h-full items-center justify-center p-3 text-xs text-rose-500">{error}</div>;
  }

  if (type === 'kpi' || type === 'scorecard') {
    const firstRow = rows[0] || {};
    const rawVal = Object.values(firstRow)[0];
    const numVal = typeof rawVal === 'number' ? rawVal : Number(rawVal ?? 0);
    const formatted = Number.isFinite(numVal)
      ? numVal >= 1_000_000
        ? `${(numVal / 1_000_000).toFixed(2)}M`
        : numVal.toLocaleString(undefined, { maximumFractionDigits: 2 })
      : String(rawVal ?? '—');

    const pctTarget = refLine && refLine > 0 ? Math.min(100, Math.round((numVal / refLine) * 100)) : null;

    return (
      <div className="flex h-full flex-col justify-center px-4">
        <div className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">{formatted}</div>
        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {visual.aggregation || 'SUM'}({visual.metric}) · Live Query
        </div>
        {type === 'scorecard' && pctTarget !== null && (
          <div className="mt-2.5">
            <div className="mb-1 flex justify-between text-[10px] text-slate-500">
              <span>Target: {refLine?.toLocaleString()}</span>
              <span>{pctTarget}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div className="h-full bg-blue-600" style={{ width: `${pctTarget}%` }} />
            </div>
          </div>
        )}
      </div>
    );
  }

  if (type === 'table' || type === 'matrix') {
    const colDefs = rows[0]
      ? Object.keys(rows[0]).map((k) => ({
          field: k,
          sortable: true,
          filter: true,
          resizable: true,
          flex: 1,
          minWidth: 110,
        }))
      : [];
    return (
      <div className={`h-full w-full ${theme === 'dark' ? 'ag-theme-quartz-dark' : 'ag-theme-quartz'}`}>
        <AgGridReact rowData={rows} columnDefs={colDefs} pagination paginationPageSize={15} />
      </div>
    );
  }

  if (!rows || rows.length === 0) {
    return <div className="flex h-full items-center justify-center text-xs text-slate-400">No rows returned</div>;
  }

  return (
    <div className="relative h-full w-full">
      <button
        onClick={exportSvg}
        title="Export SVG"
        className="absolute right-1 top-1 z-10 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
      >
        <Download className="h-3.5 w-3.5" />
      </button>
      <div ref={chartRef} className="h-full w-full" />
    </div>
  );
};
