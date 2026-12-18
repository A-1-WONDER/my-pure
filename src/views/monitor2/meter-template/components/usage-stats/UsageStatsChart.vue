<script setup lang="ts">
import * as echarts from "echarts";
import {
  onMounted,
  onUnmounted,
  ref,
  watch,
  nextTick,
  type PropType
} from "vue";
import type { UsageSeriesPoint } from "../../../utils/meter-usage-stats";

const props = defineProps({
  title: { type: String, default: "正向有功总电能(kWh)" },
  series: {
    type: Array as PropType<UsageSeriesPoint[]>,
    default: () => []
  },
  loading: { type: Boolean, default: false },
  error: { type: String, default: "" },
  unit: { type: String, default: "kWh" }
});

const chartRef = ref<HTMLElement | null>(null);
let chart: echarts.ECharts | null = null;

const render = async () => {
  await nextTick();
  if (!chartRef.value || props.error) return;
  if (chart && chart.getDom() !== chartRef.value) {
    chart.dispose();
    chart = null;
  }
  if (!chart) {
    chart = echarts.init(chartRef.value);
  }
  chart.setOption(
    {
      title: {
        text: props.title,
        left: 0,
        textStyle: { fontSize: 13, fontWeight: 500 }
      },
      tooltip: {
        trigger: "axis",
        formatter: (params: any) => {
          const first = Array.isArray(params) ? params[0] : params;
          return `${first.axisValue}<br/>总: ${Number(first.data || 0).toFixed(2)} ${props.unit}`;
        }
      },
      legend: { data: ["总"], right: 80, top: 0 },
      toolbox: {
        right: 8,
        feature: {
          magicType: { type: ["line", "bar"] },
          saveAsImage: { title: "下载" }
        }
      },
      grid: {
        left: "3%",
        right: "3%",
        bottom: "8%",
        top: 48,
        containLabel: true
      },
      xAxis: {
        type: "category",
        data: props.series.map(p => p.label),
        axisLabel: { rotate: props.series.length > 20 ? 45 : 0 }
      },
      yAxis: { type: "value", name: props.unit },
      series: [
        {
          name: "总",
          type: "bar",
          data: props.series.map(p => p.power),
          itemStyle: { color: "#14b8a6" },
          barMaxWidth: 28
        }
      ]
    },
    true
  );
};

watch(
  () => [props.series, props.error] as const,
  () => {
    void render();
  },
  { deep: true }
);

onMounted(() => {
  void render();
  window.addEventListener("resize", onResize);
});

onUnmounted(() => {
  window.removeEventListener("resize", onResize);
  chart?.dispose();
  chart = null;
});

function onResize() {
  chart?.resize();
}
</script>

<template>
  <div class="relative min-h-[280px] rounded border bg-white p-3">
    <div v-if="error" class="py-16 text-center text-sm text-red-500">
      {{ error }}
    </div>
    <template v-else>
      <div
        v-if="loading"
        class="absolute inset-0 z-10 flex items-center justify-center bg-white/70 text-sm text-gray-400"
      >
        图表加载中...
      </div>
      <div ref="chartRef" class="h-[280px] w-full" />
    </template>
  </div>
</template>
