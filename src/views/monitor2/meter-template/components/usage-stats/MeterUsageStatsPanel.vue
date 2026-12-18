<script setup lang="ts">
import dayjs from "dayjs";
import { computed, onMounted, ref, watch } from "vue";
import { utils, writeFile } from "xlsx";
import { message } from "@/utils/message";
import type { UsageDimension } from "../../../utils/meter-usage-stats";
import {
  defaultUsageDateRange,
  getCachedUsageRange,
  loadUsageRange,
  type UsageDetailRow,
  type UsageRangeQuery,
  type UsageSeriesPoint
} from "../../../utils/meter-usage-range";
import UsageStatsToolbar from "./UsageStatsToolbar.vue";
import UsageStatsChart from "./UsageStatsChart.vue";
import UsageStatsTable from "./UsageStatsTable.vue";

const props = defineProps({
  meterId: { type: Number, required: true },
  meterNo: { type: String, default: "—" },
  collectorNo: { type: String, default: "—" },
  unit: { type: String, default: "kWh" }
});

const dimension = ref<UsageDimension>("day");
const dateRange = ref<[string, string] | null>(defaultUsageDateRange());
const energyType = ref("forward_active");
/** 仅查询按钮转圈，不挡图表/表格 */
const querying = ref(false);
const exporting = ref(false);
const series = ref<UsageSeriesPoint[]>([]);
const rows = ref<UsageDetailRow[]>([]);
const titleRange = ref("");
const chartError = ref("");
const notice = ref(
  "说明：采集失败的周期不更新统计；近 2 个周期以 T+2 结算结果为准。"
);
const partialHint = ref("");
const fetchedAt = ref("");

const energyTypeLabel = computed(() =>
  energyType.value === "forward_active" ? "正向有功总电能" : "用电量"
);

const dimensionLabel = computed(() => {
  if (dimension.value === "hour") return "小时";
  if (dimension.value === "day") return "日";
  if (dimension.value === "month") return "月";
  return "年";
});

const chartTitle = computed(
  () =>
    `${energyTypeLabel.value}·${dimensionLabel.value}(${props.unit || "kWh"})`
);

const tableTitle = computed(() => {
  const range = titleRange.value || "— ~ —";
  return `${range} ${energyTypeLabel.value} ${dimensionLabel.value}用量统计`;
});

function buildQuery(): UsageRangeQuery | null {
  if (props.meterId == null || !Number.isFinite(props.meterId)) return null;
  const range = dateRange.value;
  if (!range || range.length < 2) return null;
  return {
    meterId: props.meterId,
    dimension: dimension.value,
    startDate: range[0],
    endDate: range[1],
    ignoreRadio: 1,
    transformerRatio: 1,
    unit: props.unit || "kWh"
  };
}

function applyResult(result: {
  series: UsageSeriesPoint[];
  rows: UsageDetailRow[];
  titleRange: string;
  partialFailures: number;
  fetchedAt: string;
}) {
  series.value = result.series;
  rows.value = result.rows;
  titleRange.value = result.titleRange;
  fetchedAt.value = result.fetchedAt;
  partialHint.value =
    result.partialFailures > 0
      ? `部分周期加载失败（${result.partialFailures}），已按 0 / — 占位`
      : "";
}

function hydrateFromCache() {
  const query = buildQuery();
  if (!query) return false;
  const cached = getCachedUsageRange(query);
  if (!cached) return false;
  applyResult(cached);
  chartError.value = "";
  return true;
}

async function runQuery(opts?: { silent?: boolean }) {
  const query = buildQuery();
  if (!query) {
    if (props.meterId == null || !Number.isFinite(props.meterId)) {
      chartError.value = "缺少电表ID";
      series.value = [];
      rows.value = [];
    } else {
      message("请选择日期范围", { type: "warning" });
    }
    return;
  }

  // 有缓存先铺屏；无缓存则清空旧维度数据，避免串图
  const hadCache = hydrateFromCache();
  if (!hadCache) {
    series.value = [];
    rows.value = [];
    titleRange.value = `${query.startDate} ~ ${query.endDate}`;
    partialHint.value = "";
  }
  if (!opts?.silent) {
    querying.value = true;
  }
  chartError.value = "";

  const pollCache = window.setInterval(() => {
    const latest = getCachedUsageRange(query);
    if (latest) applyResult(latest);
  }, 120);

  try {
    const result = await loadUsageRange(query, {
      onProgress: partial => {
        applyResult(partial);
      }
    });
    applyResult(result);
  } catch (error) {
    console.error("用量范围查询失败:", error);
    if (!series.value.length) {
      chartError.value = "用量数据加载失败";
      series.value = [];
      rows.value = [];
    } else {
      partialHint.value = "后台刷新失败，仍显示上次结果";
    }
  } finally {
    window.clearInterval(pollCache);
    querying.value = false;
  }
}

function onDimensionChange() {
  void runQuery({ silent: true });
}

function exportExcel() {
  if (!rows.value.length) {
    message("没有可导出的明细数据，请先查询", { type: "warning" });
    return;
  }
  exporting.value = true;
  try {
    const unit = props.unit || "kWh";
    const sheetData: (string | number)[][] = [
      ["电表编号", props.meterNo],
      ["采集器号", props.collectorNo],
      ["日期范围", titleRange.value],
      ["统计维度", dimensionLabel.value],
      ["电量类型", energyTypeLabel.value],
      [],
      [
        "序号",
        "日期",
        "开始时间",
        "开始总",
        "结束时间",
        "结束总",
        "统计值(总)",
        "单位"
      ],
      ...rows.value.map(r => [
        r.index,
        r.dateLabel,
        r.startTime ?? "—",
        r.startValue != null ? Number(r.startValue) : "—",
        r.endTime ?? "—",
        r.endValue != null ? Number(r.endValue) : "—",
        Number(r.statValue || 0),
        r.unit || unit
      ])
    ];
    const workSheet = utils.aoa_to_sheet(sheetData);
    const workBook = utils.book_new();
    utils.book_append_sheet(workBook, workSheet, "用量明细");
    const fileName = `电表用量_${props.meterNo}_${dimensionLabel.value}_${dayjs().format("YYYYMMDD_HHmmss")}.xlsx`;
    writeFile(workBook, fileName);
    message("导出成功", { type: "success" });
  } catch (error) {
    console.error("导出用量失败:", error);
    message("导出失败，请重试", { type: "error" });
  } finally {
    exporting.value = false;
  }
}

onMounted(() => {
  hydrateFromCache();
  void runQuery({ silent: true });
});

watch(
  () => props.meterId,
  (id, prev) => {
    if (id === prev) return;
    hydrateFromCache();
    void runQuery({ silent: true });
  }
);

defineExpose({
  refresh: () => runQuery({ silent: true })
});
</script>

<template>
  <div class="meter-usage-stats-panel space-y-3">
    <UsageStatsToolbar
      v-model:dimension="dimension"
      v-model:date-range="dateRange"
      v-model:energy-type="energyType"
      :loading="querying"
      :exporting="exporting"
      @query="() => runQuery()"
      @export="exportExcel"
      @dimension-change="onDimensionChange"
    />

    <el-alert
      type="info"
      :closable="false"
      show-icon
      class="!py-2"
      :title="notice"
    />
    <div v-if="partialHint" class="text-xs text-orange-500">
      {{ partialHint }}
    </div>
    <div v-if="fetchedAt" class="text-xs text-gray-400">
      更新于 {{ fetchedAt }}
    </div>

    <UsageStatsChart
      :title="chartTitle"
      :series="series"
      :loading="false"
      :error="chartError"
      :unit="unit"
    />

    <UsageStatsTable
      :title="tableTitle"
      :collector-no="collectorNo"
      :meter-no="meterNo"
      :rows="rows"
      :loading="false"
    />
  </div>
</template>
