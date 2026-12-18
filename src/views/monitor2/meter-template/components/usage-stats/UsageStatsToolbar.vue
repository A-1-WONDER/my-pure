<script setup lang="ts">
import type { UsageDimension } from "../../../utils/meter-usage-stats";

const dimension = defineModel<UsageDimension>("dimension", {
  default: "day"
});
const dateRange = defineModel<[string, string] | null>("dateRange", {
  default: null
});
const energyType = defineModel<string>("energyType", {
  default: "forward_active"
});

defineProps<{
  loading?: boolean;
  exporting?: boolean;
}>();

const emit = defineEmits<{
  query: [];
  export: [];
  "dimension-change": [UsageDimension];
}>();

const energyTypeOptions = [
  { label: "正向有功总电能", value: "forward_active" }
];

function onDimensionChange(value: UsageDimension | string | number | boolean) {
  emit("dimension-change", value as UsageDimension);
}
</script>

<template>
  <div class="usage-toolbar space-y-3">
    <el-radio-group
      v-model="dimension"
      size="small"
      @change="onDimensionChange"
    >
      <el-radio-button value="hour">小时</el-radio-button>
      <el-radio-button value="day">日</el-radio-button>
      <el-radio-button value="month">月</el-radio-button>
      <el-radio-button value="year">年</el-radio-button>
    </el-radio-group>

    <div
      class="flex flex-wrap items-center gap-3 rounded border border-gray-100 bg-gray-50 px-3 py-2"
    >
      <span class="text-sm text-gray-600">日期范围</span>
      <el-date-picker
        v-model="dateRange"
        type="daterange"
        range-separator="~"
        start-placeholder="开始日期"
        end-placeholder="结束日期"
        value-format="YYYY-MM-DD"
        :clearable="false"
        class="w-[280px]!"
      />
      <span class="text-sm text-gray-600">电量类型</span>
      <el-select v-model="energyType" class="w-[180px]!">
        <el-option
          v-for="opt in energyTypeOptions"
          :key="opt.value"
          :label="opt.label"
          :value="opt.value"
        />
      </el-select>
      <el-button type="primary" :loading="loading" @click="emit('query')">
        查询
      </el-button>
      <el-button type="warning" :loading="exporting" @click="emit('export')">
        导出到Excel
      </el-button>
    </div>
  </div>
</template>
