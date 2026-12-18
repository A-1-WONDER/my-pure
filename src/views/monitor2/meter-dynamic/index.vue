<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { useRoute } from "vue-router";
import { getMeterTypeConfig } from "@/config/meter-types";
import { useMeterTemplate } from "../meter-template/hook";
import { PureTableBar } from "@/components/RePureTableBar";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";

import Edit from "~icons/ep/edit";
import Refresh from "~icons/ep/refresh";
import Download from "~icons/ep/download";

const route = useRoute();

// 从路由参数获取表类型
const meterType = computed(() => {
  // 从路径中提取表类型，例如：/monitor2/water-meter -> water
  const path = route.path;
  const match = path.match(/\/monitor2\/(\w+)-meter/);
  return match ? match[1] : "water";
});

// 获取表配置
const config = computed(() => {
  try {
    return getMeterTypeConfig(meterType.value);
  } catch (error) {
    console.error("获取表配置失败:", error);
    // 返回默认配置
    return {
      type: "water",
      name: "水表",
      unit: "m³",
      icon: "ri:water-flash-line",
      extraFields: []
    };
  }
});

const pageTitle = computed(() => `${config.value.name}管理`);

defineOptions({
  name: "MeterDynamic"
});

const formRef = ref();
const tableRef = ref();

// 使用通用Hook，传入表类型
const {
  form,
  loading,
  columns,
  dataList,
  pagination,
  selectedNum,
  onSearch,
  onEdit,
  onBiz,
  onRefreshPower,
  resetForm,
  exportExcel,
  monthExporting,
  defaultExportMonth,
  exportMonthEnergy,
  handleSizeChange,
  onSelectionCancel,
  handleCurrentChange,
  handleSelectionChange
} = useMeterTemplate(tableRef, meterType.value);

const monthExportVisible = ref(false);
const exportMonthValue = ref(defaultExportMonth());

const openMonthExportDialog = () => {
  exportMonthValue.value = defaultExportMonth();
  monthExportVisible.value = true;
};

const confirmMonthExport = async () => {
  if (!exportMonthValue.value) return;
  await exportMonthEnergy(exportMonthValue.value);
  if (!monthExporting.value) {
    monthExportVisible.value = false;
  }
};

// 页面加载时重新搜索
onMounted(() => {
  onSearch();
});
</script>

<template>
  <div class="main">
    <el-form
      ref="formRef"
      :inline="true"
      :model="form"
      class="search-form bg-bg_color w-full pl-8 pt-[12px] overflow-auto"
      @submit.prevent
    >
      <el-form-item label="标签" prop="meterNo">
        <el-input
          v-model="form.meterNo"
          placeholder="请输入电表标签"
          clearable
          class="w-[170px]!"
          @keyup.enter="onSearch({ resetPage: true })"
        />
      </el-form-item>
      <el-form-item label="模糊搜索" prop="blurry">
        <el-input
          v-model="form.blurry"
          placeholder="表号/备注/采集器"
          clearable
          class="w-[200px]!"
          @keyup.enter="onSearch({ resetPage: true })"
        />
      </el-form-item>
      <el-form-item label="在线状态" prop="status">
        <el-select
          v-model="form.status"
          placeholder="请选择在线状态"
          clearable
          class="w-[170px]!"
        >
          <el-option label="在线" value="NORMAL" />
          <el-option label="故障" value="FAULT" />
          <el-option label="离线" value="OFFLINE" />
        </el-select>
      </el-form-item>
      <el-form-item label="采集器" prop="collectorId">
        <el-input
          v-model="form.collectorId"
          placeholder="请输入采集器ID"
          clearable
          class="w-[170px]!"
          type="number"
        />
      </el-form-item>
      <el-form-item label="用户" prop="userId">
        <el-input
          v-model="form.userId"
          placeholder="请输入用户ID"
          clearable
          class="w-[170px]!"
          type="number"
        />
      </el-form-item>
      <el-form-item label="电表类型" prop="meterType">
        <el-select
          v-model="form.meterType"
          placeholder="请选择电表类型"
          clearable
          class="w-[170px]!"
        >
          <el-option label="单相" value="single-phase" />
          <el-option label="三相" value="three-phase" />
          <el-option label="预付费" value="prepaid" />
          <el-option label="多费率" value="multiRate" />
        </el-select>
      </el-form-item>
      <el-form-item label="启用" prop="enabled">
        <el-select
          v-model="form.enabled"
          placeholder="全部"
          clearable
          class="w-[120px]!"
        >
          <el-option label="启用" :value="true" />
          <el-option label="停用" :value="false" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button
          type="primary"
          :icon="useRenderIcon('ri:search-line')"
          :loading="loading"
          @click="onSearch({ resetPage: true })"
        >
          搜索
        </el-button>
        <el-button :icon="useRenderIcon(Refresh)" @click="resetForm(formRef)">
          重置
        </el-button>
        <el-button
          type="success"
          :icon="useRenderIcon(Download)"
          @click="exportExcel"
        >
          导出为Excel
        </el-button>
        <el-button
          v-if="meterType === 'electric'"
          type="warning"
          :icon="useRenderIcon(Download)"
          :loading="monthExporting"
          @click="openMonthExportDialog"
        >
          导出用电统计
        </el-button>
      </el-form-item>
    </el-form>

    <el-dialog
      v-model="monthExportVisible"
      title="导出全部电表用电"
      width="460px"
      destroy-on-close
    >
      <div class="mb-2 text-sm text-gray-500">
        选择月份后一次导出全部电表：该月每一天的用电、该月合计，以及该年合计。数据来自本地日用电事实表，未同步到的日期按
        0 填写。
      </div>
      <el-form label-width="80px">
        <el-form-item label="统计月份">
          <el-date-picker
            v-model="exportMonthValue"
            type="month"
            value-format="YYYY-MM"
            placeholder="选择月份"
            :clearable="false"
            class="w-full!"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="monthExportVisible = false">取消</el-button>
        <el-button
          type="primary"
          :loading="monthExporting"
          @click="confirmMonthExport"
        >
          确定导出
        </el-button>
      </template>
    </el-dialog>

    <PureTableBar :title="pageTitle" :columns="columns" @refresh="onSearch">
      <template v-slot="{ size, dynamicColumns }">
        <div
          v-if="selectedNum > 0"
          v-motion-fade
          class="bg-[var(--el-fill-color-light)] w-full h-[46px] mb-2 pl-4 flex items-center"
        >
          <div class="flex-auto">
            <span
              style="font-size: var(--el-font-size-base)"
              class="text-[rgba(42,46,54,0.5)] dark:text-[rgba(220,220,242,0.5)]"
            >
              已选 {{ selectedNum }} 项
            </span>
            <el-button type="primary" text @click="onSelectionCancel">
              取消选择
            </el-button>
          </div>
        </div>
        <pure-table
          ref="tableRef"
          row-key="id"
          align-whole="center"
          table-layout="auto"
          :loading="loading"
          :size="size"
          adaptive
          :adaptiveConfig="{ offsetBottom: 108 }"
          :data="dataList"
          :columns="dynamicColumns"
          :pagination="{ ...pagination, size }"
          :header-cell-style="{
            background: 'var(--el-fill-color-light)',
            color: 'var(--el-text-color-primary)'
          }"
          @selection-change="handleSelectionChange"
          @page-size-change="handleSizeChange"
          @page-current-change="handleCurrentChange"
        >
          <template #operation="{ row }">
            <el-button
              class="reset-margin outline-hidden!"
              link
              type="primary"
              :size="size"
              :icon="useRenderIcon(Edit)"
              @click="onEdit(row)"
            >
              编辑
            </el-button>
            <el-button
              class="reset-margin outline-hidden! ml-2"
              link
              type="primary"
              :size="size"
              :icon="useRenderIcon(Edit)"
              @click="onBiz(row)"
            >
              基本业务
            </el-button>
            <el-button
              v-if="meterType === 'electric'"
              class="reset-margin outline-hidden! ml-2"
              link
              type="primary"
              :size="size"
              :icon="useRenderIcon(Refresh)"
              @click="onRefreshPower(row)"
            >
              刷新电量
            </el-button>
          </template>
        </pure-table>
      </template>
    </PureTableBar>
  </div>
</template>

<style lang="scss" scoped>
:deep(.el-dropdown-menu__item i) {
  margin: 0;
}

.main-content {
  margin: 24px 24px 0 !important;
}

.search-form {
  :deep(.el-form-item) {
    margin-bottom: 12px;
  }
}
</style>
