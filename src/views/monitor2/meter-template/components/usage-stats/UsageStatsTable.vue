<script setup lang="ts">
import type { PropType } from "vue";
import type { UsageDetailRow } from "../../../utils/meter-usage-range";

defineProps({
  title: { type: String, default: "" },
  collectorNo: { type: String, default: "—" },
  meterNo: { type: String, default: "—" },
  rows: {
    type: Array as PropType<UsageDetailRow[]>,
    default: () => []
  },
  loading: { type: Boolean, default: false }
});

const dash = (v: string | number | null | undefined) =>
  v == null || v === "" ? "—" : String(v);

const fmtNum = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : Number(v).toFixed(2);

const rowClassName = ({ row }: { row: UsageDetailRow }) =>
  row.isTotal ? "usage-total-row" : "";
</script>

<template>
  <div class="usage-detail mt-3">
    <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
      <h4 class="text-sm font-medium text-gray-800">{{ title }}</h4>
      <div class="text-xs text-gray-500">
        采集器号：{{ collectorNo }}　表号：{{ meterNo }}
      </div>
    </div>
    <el-table
      v-loading="loading"
      :data="rows"
      border
      stripe
      size="small"
      style="width: 100%"
      empty-text="暂无明细数据"
      :row-class-name="rowClassName"
    >
      <el-table-column prop="index" label="序号" width="64" align="center" />
      <el-table-column
        prop="dateLabel"
        label="日期"
        min-width="140"
        show-overflow-tooltip
      />
      <el-table-column label="正向有功总电能开始" align="center">
        <el-table-column label="时间" min-width="150">
          <template #default="{ row }">
            {{ dash(row.startTime) }}
          </template>
        </el-table-column>
        <el-table-column label="总" min-width="90" align="right">
          <template #default="{ row }">
            {{ fmtNum(row.startValue) }}
          </template>
        </el-table-column>
      </el-table-column>
      <el-table-column label="正向有功总电能结束" align="center">
        <el-table-column label="时间" min-width="150">
          <template #default="{ row }">
            {{ dash(row.endTime) }}
          </template>
        </el-table-column>
        <el-table-column label="总" min-width="90" align="right">
          <template #default="{ row }">
            {{ fmtNum(row.endValue) }}
          </template>
        </el-table-column>
      </el-table-column>
      <el-table-column label="统计值" align="center">
        <el-table-column
          label="总"
          min-width="100"
          align="right"
          class-name="stat-col"
        >
          <template #default="{ row }">
            <span class="font-semibold text-teal-700">
              {{ Number(row.statValue || 0).toFixed(2) }}
            </span>
          </template>
        </el-table-column>
      </el-table-column>
      <el-table-column prop="unit" label="单位" width="72" align="center" />
    </el-table>
  </div>
</template>

<style scoped>
.usage-detail :deep(.stat-col) {
  background-color: #fff8dc;
}
.usage-detail :deep(.usage-total-row) {
  font-weight: 600;
  background-color: #fafafa;
}
</style>
