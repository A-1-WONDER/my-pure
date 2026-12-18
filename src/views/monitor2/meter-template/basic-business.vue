<template>
  <div class="meter-basic-business">
    <div class="header p-4 border-b">
      <h3 class="text-lg font-medium">{{ config.name }}基本业务信息</h3>
    </div>

    <div class="content p-4">
      <el-tabs v-model="activeTab" class="biz-tabs">
        <el-tab-pane label="基本信息" name="basic">
          <div class="grid grid-cols-2 gap-4">
            <div class="p-3 border rounded">
              <div class="label text-gray-500 text-sm mb-1">
                {{ config.name }}编号
              </div>
              <div class="value font-medium">
                {{ displayMeterNo }}
              </div>
            </div>
            <div class="p-3 border rounded">
              <div class="label text-gray-500 text-sm mb-1">
                {{ isElectric ? "用能单位" : "用户名称" }}
              </div>
              <div class="value font-medium">
                {{ displayUserCell }}
              </div>
            </div>
            <div class="p-3 border rounded">
              <div class="label text-gray-500 text-sm mb-1">安装地址</div>
              <div class="value font-medium">
                {{ displayAddress }}
              </div>
            </div>
            <div class="p-3 border rounded">
              <div class="label text-gray-500 text-sm mb-1">当前读数</div>
              <div class="value font-medium">
                <template v-if="displayTotalReading !== '-'">
                  {{ displayTotalReading }} {{ config.unit }}
                </template>
                <template v-else>-</template>
              </div>
            </div>

            <!-- 电表管理不展示电压/电流/功率；水/气等仍展示扩展字段 -->
            <template v-for="field in extraFieldsToShow" :key="field.prop">
              <div class="p-3 border rounded">
                <div class="label text-gray-500 text-sm mb-1">
                  {{ field.label }}
                </div>
                <div class="value font-medium">
                  {{ info[field.prop] ?? "-" }}
                  <span v-if="field.formatter" class="ml-1">{{
                    field.formatter
                  }}</span>
                </div>
              </div>
            </template>

            <div class="p-3 border rounded">
              <div class="label text-gray-500 text-sm mb-1">状态</div>
              <div class="value font-medium">
                <el-tag
                  :type="meterListStatus.type"
                  effect="plain"
                  size="small"
                >
                  {{ meterListStatus.text }}
                </el-tag>
              </div>
            </div>
            <div class="p-3 border rounded">
              <div class="label text-gray-500 text-sm mb-1">安装时间</div>
              <div class="value font-medium">
                {{ displayInstallTime }}
              </div>
            </div>
            <div class="p-3 border rounded">
              <div class="label text-gray-500 text-sm mb-1">
                {{ isElectric ? "最后同步时间" : "最后抄表时间" }}
              </div>
              <div class="value font-medium">
                {{ displayLastReadTime }}
              </div>
            </div>
          </div>

          <div class="mt-4 p-3 border rounded">
            <div class="label text-gray-500 text-sm mb-1">备注</div>
            <div class="value">
              {{ displayRemark }}
            </div>
          </div>
        </el-tab-pane>

        <el-tab-pane label="用量统计" name="statistics" lazy>
          <div class="p-4">
            <template v-if="!isElectric">
              <div class="py-8 text-center text-sm text-gray-500">
                当前仅电表接入时/日/月/年能耗统计
              </div>
            </template>
            <MeterUsageStatsPanel
              v-else-if="resolvedMeterId != null"
              ref="usageStatsPanelRef"
              :meter-id="resolvedMeterId"
              :meter-no="displayMeterNo"
              :collector-no="displayCollectorNo"
              :unit="config.unit || 'kWh'"
            />
            <div v-else class="py-8 text-center text-sm text-gray-500">
              缺少电表ID，无法加载用量统计
            </div>
          </div>
        </el-tab-pane>

        <el-tab-pane label="告警记录" name="alarms" lazy>
          <div class="tab-pane-body">
            <el-empty
              v-if="alarmData.length === 0"
              description="暂无告警记录"
              :image-size="80"
            />
            <el-table
              v-else
              v-loading="alarmLoading"
              :data="alarmData"
              style="width: 100%"
              :max-height="alarmTableMaxHeight"
            >
              <el-table-column prop="time" label="时间" width="180" />
              <el-table-column prop="type" label="告警类型" width="140">
                <template #default="{ row }">
                  <el-tag
                    :type="
                      row.level === 'high'
                        ? 'danger'
                        : row.level === 'medium'
                          ? 'warning'
                          : 'info'
                    "
                  >
                    {{ row.type }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column
                prop="description"
                label="描述"
                min-width="160"
              />
              <el-table-column prop="status" label="状态" width="100">
                <template #default="{ row }">
                  <el-tag
                    :type="row.status === 'resolved' ? 'success' : 'warning'"
                  >
                    {{ row.status === "resolved" ? "已处理" : "未处理" }}
                  </el-tag>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </el-tab-pane>

        <el-tab-pane label="操作记录" name="operations" lazy>
          <div class="tab-pane-body tab-pane-body--scroll">
            <el-empty
              v-if="!operationLoading && operationActivities.length === 0"
              description="暂无操作记录"
              :image-size="80"
            />
            <el-timeline v-else v-loading="operationLoading">
              <el-timeline-item
                v-for="(activity, index) in operationActivities"
                :key="index"
                :timestamp="activity.timestamp"
              >
                {{ activity.content }}
              </el-timeline-item>
            </el-timeline>
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <div class="footer p-4 border-t flex justify-end space-x-2">
      <el-button @click="onRefresh">刷新</el-button>
      <el-button @click="onClose">关闭</el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import dayjs from "dayjs";
import { ref, reactive, onMounted, watch, computed } from "vue";
import { getCollectorDetail } from "@/api/collector";
import { getAlarmEventQueryList } from "@/api/alarm-event-query";
import { getOperationLogsList } from "@/api/system";
import { getAlarmTypeLabel } from "@/views/nested/alarm/constants";
import {
  formatMeterEnergyUnit,
  formatMeterInstallAddress
} from "../utils/meter-display";
import { resolveMeterListOnlineDisplay } from "../utils/device-online-status";
import { refreshMeterPower } from "@/api/meters";
import {
  defaultUsageDateRange,
  prefetchUsageRange
} from "../utils/meter-usage-range";
import MeterUsageStatsPanel from "./components/usage-stats/MeterUsageStatsPanel.vue";

const props = defineProps({
  data: {
    type: Object,
    default: () => ({})
  },
  meterType: {
    type: String,
    default: "water"
  },
  config: {
    type: Object,
    required: true
  }
});

/** 告警表体内滚动高度：适配弹窗，避免整页撑破 */
const alarmTableMaxHeight = computed(() => {
  if (typeof window === "undefined") return 360;
  return Math.max(220, Math.min(420, Math.floor(window.innerHeight * 0.45)));
});

const emit = defineEmits(["refresh", "close"]);

const activeTab = ref("basic");

const isElectric = computed(() => props.meterType === "electric");

const listRow = computed(
  () =>
    (props.data && typeof props.data === "object" ? props.data : {}) as Record<
      string,
      any
    >
);

/** 电表：用能单位（采集器名称）；其它表：用户名称 */
const displayUserCell = computed(() => {
  const r = listRow.value;
  if (isElectric.value) {
    return formatMeterEnergyUnit(r);
  }
  return (
    r.remark ||
    r.userInfo?.userName ||
    r.userName ||
    (r.userId != null && r.userId !== "" ? `用户${r.userId}` : "-")
  );
});

const displayMeterNo = computed(() => listRow.value.meterNo || "-");

const collectorCreateFmt = ref("");
const collectorLastCollectFmt = ref("");
/** 采集器详情回填的安装位置（location / installAddress） */
const collectorLocationFmt = ref("");

const displayAddress = computed(() => {
  if (!isElectric.value) {
    return listRow.value.address || listRow.value.installAddress || "-";
  }
  const fromRow = formatMeterInstallAddress({
    ...listRow.value,
    collectorInstallAddress:
      listRow.value.collectorInstallAddress || collectorLocationFmt.value
  });
  return fromRow;
});

const displayRemark = computed(() => listRow.value.remark || "-");

/** 电表：与列表「当前读数」一致，缺快照显示 — */
const displayTotalReading = computed(() => {
  if (isElectric.value) {
    const p = listRow.value.lastD6;
    if (p == null || p === "") return "—";
    return String(p);
  }
  const v = listRow.value.currentReading;
  return v != null && v !== "" ? String(v) : "-";
});

/** 与电表管理列表「在线状态」列一致 */
const meterListStatus = computed(() =>
  resolveMeterListOnlineDisplay(listRow.value)
);

const extraFieldsToShow = computed(() => {
  if (isElectric.value) return [];
  return props.config?.extraFields ?? [];
});

const usageStatsPanelRef = ref<{ refresh: () => Promise<void> } | null>(null);

const formatTs = (v: unknown) => {
  if (v == null || v === "") return "";
  const d = dayjs(v as string);
  return d.isValid() ? d.format("YYYY-MM-DD HH:mm:ss") : String(v);
};

const resolveMeterId = () => {
  const raw = listRow.value.id;
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

const resolvedMeterId = computed(() => resolveMeterId());

const displayCollectorNo = computed(() => {
  const r = listRow.value;
  return (
    r.collectorNo ||
    r.collectorCode ||
    r.collectorSn ||
    (r.collectorId != null && r.collectorId !== ""
      ? String(r.collectorId)
      : "—")
  );
});

async function loadCollectorTimes() {
  collectorCreateFmt.value = "";
  collectorLastCollectFmt.value = "";
  collectorLocationFmt.value = "";
  if (!isElectric.value) return;
  const cid = listRow.value.collectorId;
  if (cid == null || cid === "") return;
  try {
    const res = await getCollectorDetail(Number(cid));
    const c =
      (res as Record<string, any>)?.data?.data ??
      (res as Record<string, any>)?.data ??
      res ??
      {};
    collectorCreateFmt.value = formatTs(c.createTime ?? c.createdAt);
    collectorLastCollectFmt.value = formatTs(
      c.lastCollectTime ?? c.lastCommunicationTime
    );
    const location = String(
      c.installAddress ?? c.location ?? c.address ?? ""
    ).trim();
    if (location && location !== "-" && location !== "—") {
      collectorLocationFmt.value = location;
    }
  } catch {
    /* 使用行内字段兜底 */
  }
}

/** 电表：与采集器管理「创建时间」一致（优先接口） */
const displayInstallTime = computed(() => {
  if (isElectric.value) {
    return (
      collectorCreateFmt.value ||
      formatTs(listRow.value.installTime || listRow.value.createTime) ||
      "-"
    );
  }
  return formatTs(info.installTime) || info.installTime || "-";
});

/** 电表：优先累计电量 lastSyncTime，其次采集器最后采集时间 */
const displayLastReadTime = computed(() => {
  if (isElectric.value) {
    return (
      formatTs(listRow.value.lastSyncTime) ||
      collectorLastCollectFmt.value ||
      formatTs(
        listRow.value.lastReadTime ||
          listRow.value.lastReadingTime ||
          listRow.value.updatedAt
      ) ||
      "-"
    );
  }
  return formatTs(info.lastReadTime) || info.lastReadTime || "-";
});

// 表信息
const info = reactive({
  meterNo: "",
  userName: "",
  address: "",
  currentReading: "",
  status: 1,
  installTime: "",
  lastReadTime: "",
  remark: ""
});

type AlarmRow = {
  time: string;
  type: string;
  level: "high" | "medium" | "low" | string;
  description: string;
  status: "resolved" | "pending" | string;
};

/** 告警记录 */
const alarmData = ref<AlarmRow[]>([]);
const alarmLoading = ref(false);

const operationActivities = ref<{ content: string; timestamp: string }[]>([]);
const operationLoading = ref(false);

function mapAlarmStatus(status: unknown): "resolved" | "pending" {
  if (
    status === 1 ||
    status === 2 ||
    status === "resolved" ||
    status === "handled"
  ) {
    return "resolved";
  }
  return "pending";
}

function mapAlarmLevel(level?: string) {
  if (level === "urgent") return "high";
  if (level === "important") return "medium";
  return "low";
}

async function loadAlarmRecords() {
  const meterId = listRow.value.id;
  if (meterId == null || meterId === "") {
    alarmData.value = [];
    return;
  }
  alarmLoading.value = true;
  try {
    const res = (await getAlarmEventQueryList({
      deviceId: String(meterId),
      meterNo: listRow.value.meterNo,
      currentPage: 1,
      pageSize: 20
    })) as Record<string, any>;
    const list =
      res?.data?.list ?? res?.data?.content ?? res?.list ?? res?.content ?? [];
    alarmData.value = (Array.isArray(list) ? list : []).map(
      (row: Record<string, any>) => ({
        time: formatTs(row.alarmTime) || "-",
        type: getAlarmTypeLabel(row.alarmType ?? ""),
        level: mapAlarmLevel(row.alarmLevel),
        description:
          row.handlingRemark ||
          (row.alarmValue != null ? `当前值 ${row.alarmValue}` : "报警事件"),
        status: mapAlarmStatus(row.alarmStatus)
      })
    );
  } catch {
    alarmData.value = [];
  } finally {
    alarmLoading.value = false;
  }
}

async function loadOperationRecords() {
  const meterNo = listRow.value.meterNo;
  if (!meterNo) {
    operationActivities.value = [];
    return;
  }
  operationLoading.value = true;
  try {
    const { code, data } = await getOperationLogsList({
      blurry: String(meterNo),
      page: 1,
      pageSize: 20
    });
    const list = code === 0 ? (data?.list ?? []) : [];
    // getOperationLogsList 经 mapEladminOperationLog 后字段为 summary/module/operatingTime/username
    operationActivities.value = list.map((row: Record<string, any>) => {
      const action = row.summary || row.module || row.description || "系统操作";
      const who = row.username ? String(row.username) : "";
      return {
        content: who ? `${who} · ${action}` : action,
        timestamp:
          formatTs(row.operatingTime || row.createTime || row.loginTime) || "-"
      };
    });
  } catch {
    operationActivities.value = [];
  } finally {
    operationLoading.value = false;
  }
}

function syncRowData() {
  if (!props.data) return;
  Object.assign(info, props.data);
  (props.config?.extraFields ?? []).forEach(field => {
    if (props.data[field.prop] !== undefined) {
      info[field.prop] = props.data[field.prop];
    }
  });
}

function prefetchUsageStatsQuiet() {
  if (!isElectric.value) return;
  const meterId = resolveMeterId();
  if (meterId == null) return;
  const [startDate, endDate] = defaultUsageDateRange();
  void prefetchUsageRange({
    meterId,
    dimension: "day",
    startDate,
    endDate,
    ignoreRadio: 1,
    transformerRatio: 1,
    unit: props.config?.unit || "kWh"
  });
}

onMounted(() => {
  syncRowData();
  loadCollectorTimes();
  loadAlarmRecords();
  // 打开弹窗即预取默认日用量，切到「用量统计」可立刻出数
  prefetchUsageStatsQuiet();
});

watch(
  () => listRow.value.id,
  (id, prevId) => {
    syncRowData();
    if (id === prevId) return;
    loadCollectorTimes();
    loadAlarmRecords();
    prefetchUsageStatsQuiet();
    if (activeTab.value === "operations") {
      loadOperationRecords();
    }
  }
);

watch(
  () => props.meterType,
  () => {
    loadCollectorTimes();
  }
);

watch(
  () => activeTab.value,
  value => {
    if (value === "alarms") {
      loadAlarmRecords();
    }
    if (value === "operations") {
      loadOperationRecords();
    }
  }
);

const onRefresh = async () => {
  loadCollectorTimes();
  const meterId = resolveMeterId();
  if (isElectric.value && meterId != null) {
    try {
      const res: any = await refreshMeterPower(meterId);
      const body = res?.data ?? res ?? {};
      if (body.success !== false) {
        if (body.totalPower != null) {
          listRow.value.totalPower = body.totalPower;
        }
        if (body.lastD6 != null) {
          listRow.value.lastD6 = body.lastD6;
        }
        if (body.lastD6Time != null) {
          listRow.value.lastD6Time = body.lastD6Time;
        }
        if (body.lastSyncTime != null) {
          listRow.value.lastSyncTime = body.lastSyncTime;
        }
      }
    } catch (e) {
      console.warn("刷新累计电量失败", e);
    }
  }
  if (activeTab.value === "statistics") {
    void usageStatsPanelRef.value?.refresh();
  }
  loadAlarmRecords();
  if (activeTab.value === "operations") {
    loadOperationRecords();
  }
  emit("refresh");
};

const onClose = () => {
  emit("close");
};
</script>

<style scoped>
.meter-basic-business {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 100%;
  height: min(820px, 88vh);
  max-height: min(820px, 88vh);
  overflow: hidden;
}

.header,
.footer {
  flex-shrink: 0;
}

.content {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.biz-tabs {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

.biz-tabs :deep(.el-tabs__header) {
  flex-shrink: 0;
}

.biz-tabs :deep(.el-tabs__content) {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

/* 滚轮滚动落在 pane 上，避免 height:100% + 内容溢出却无法滚动 */
.biz-tabs :deep(.el-tab-pane) {
  height: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.tab-pane-body {
  box-sizing: border-box;
  padding: 8px 4px 4px;
}

.tab-pane-body--scroll {
  max-height: min(420px, 45vh);
  overflow: auto;
}
</style>
