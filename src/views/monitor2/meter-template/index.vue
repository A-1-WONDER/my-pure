<script setup lang="ts">
import { ref, computed } from "vue";
import { useMeterTemplate } from "./hook";
import { getPickerShortcuts } from "../utils";
import { PureTableBar } from "@/components/RePureTableBar";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";

import Delete from "~icons/ep/delete";
import Edit from "~icons/ep/edit";
import Refresh from "~icons/ep/refresh";
import Download from "~icons/ep/download";

// 通过props接收表类型配置
const props = defineProps({
  meterType: {
    type: String,
    required: true,
    validator: (value: string) => {
      return ["water", "electric", "gas"].includes(value);
    }
  },
  meterName: {
    type: String,
    required: true
  },
  icon: {
    type: String,
    default: "ri:meter-line"
  }
});

defineOptions({
  name: "MeterTemplate"
});

const formRef = ref();
const tableRef = ref();

// 根据表类型使用对应的Hook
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
  clearAll,
  resetForm,
  onbatchDel,
  exportExcel,
  monthExporting,
  defaultExportMonth,
  exportMonthEnergy,
  handleSizeChange,
  onSelectionCancel,
  handleCurrentChange,
  handleSelectionChange
} = useMeterTemplate(tableRef, props.meterType);

// 根据表类型生成标题
const pageTitle = computed(() => `${props.meterName}管理`);
const exportFileName = computed(() => `${props.meterName}管理`);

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
</script>

<template>
  <div class="main">
    <el-form
      ref="formRef"
      :inline="true"
      :model="form"
      class="search-form bg-bg_color w-full pl-8 pt-[12px] overflow-auto"
    >
      <el-form-item :label="meterName + '编号'" prop="meterNo">
        <el-input
          v-model="form.meterNo"
          :placeholder="'请输入' + meterName + '编号'"
          clearable
          class="w-[170px]!"
        />
      </el-form-item>
      <el-form-item label="用户名称" prop="userName">
        <el-input
          v-model="form.userName"
          placeholder="请输入用户名称"
          clearable
          class="w-[170px]!"
        />
      </el-form-item>
      <el-form-item label="安装地址" prop="address">
        <el-input
          v-model="form.address"
          placeholder="请输入安装地址"
          clearable
          class="w-[170px]!"
        />
      </el-form-item>
      <el-form-item label="安装时间" prop="installTime">
        <el-date-picker
          v-model="form.installTime"
          :shortcuts="getPickerShortcuts()"
          type="datetimerange"
          range-separator="至"
          start-placeholder="开始日期时间"
          end-placeholder="结束日期时间"
        />
      </el-form-item>
      <el-form-item>
        <el-button
          type="primary"
          :icon="useRenderIcon('ri:search-line')"
          :loading="loading"
          @click="onSearch"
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
      <template #buttons>
        <el-popconfirm
          :title="'确定要删除所有' + meterName + '数据吗？'"
          @confirm="clearAll"
        >
          <template #reference>
            <el-button type="danger" :icon="useRenderIcon(Delete)">
              清空数据
            </el-button>
          </template>
        </el-popconfirm>
      </template>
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
          <el-popconfirm title="是否确认删除?" @confirm="onbatchDel">
            <template #reference>
              <el-button type="danger" text class="mr-1!"> 批量删除 </el-button>
            </template>
          </el-popconfirm>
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
