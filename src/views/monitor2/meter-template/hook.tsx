import dayjs from "dayjs";
import { h, type Ref, reactive, ref, onMounted, toRaw } from "vue";
import EditForm from "./edit-form.vue";
import BasicBusiness from "./basic-business.vue";
import { message } from "@/utils/message";
import { addDialog, closeDialog } from "@/components/ReDialog";
import type { PaginationProps } from "@pureadmin/table";
import { getKeyList } from "@pureadmin/utils";
import {
  getMeterList,
  simpleMeterApi,
  updateMeter,
  deleteMeters,
  refreshMeterPower
} from "@/api/meters";
import {
  ENERGY_SOURCE_D6,
  getEnergyStatisticsSummary,
  unwrapEnergyStatisticsSummaryResponse,
  getEnergyStatisticsSummaryErrorMessage,
  type EnergyStatisticsSummaryDto
} from "@/api/business-stats";
import { getAlarmEventQueryList } from "@/api/alarm-event-query";
import { getMeterTypeConfig } from "@/config/meter-types";
import { getAlarmTypeLabel } from "@/views/nested/alarm/constants";
import { utils, writeFile } from "xlsx";
import { downloadEnergyStatisticsWorkbook } from "../utils/energy-export-sheet";
import { formatMeterInstallAddress } from "../utils/meter-display";
import {
  meterRowMatchesOnlineFilter,
  normalizeMeterOnlineFromBackend,
  resolveMeterListOnlineDisplay
} from "../utils/device-online-status";

type AlarmSummary = {
  openCount: number;
  totalCount: number;
  latestType: string;
  latestLevel: string;
  latestTime: string;
  latestContent: string;
  latestStatus: string;
};

type AlarmEventRow = Record<string, any>;

// 表类型配置
const meterTypeConfig = {
  water: {
    name: "水表",
    unit: "m³",
    mockData: [
      {
        id: 1,
        meterNo: "WM00000001",
        meterType: "water",
        collectorId: 1,
        collectorName: "采集器001",
        collectorNo: "COL000001",
        status: "NORMAL",
        signalStrength: 92,
        meterAddress: "000011111111",
        userId: 1,
        userName: "张三",
        address: "北京市朝阳区建国门外大街1号",
        totalPower: 1256.8,
        remainingAmount: 156.3,
        installTime: "2023-05-10 09:30:00",
        lastReadTime: "2024-01-20 10:15:00",
        remark: "居民用水，正常使用"
      }
    ]
  },
  electric: {
    name: "电表",
    unit: "kWh",
    mockData: [
      {
        id: 1,
        meterNo: "EL00000001",
        meterType: "single-phase",
        collectorId: 1,
        collectorName: "采集器001",
        collectorNo: "COL000001",
        status: "NORMAL",
        signalStrength: 85,
        meterAddress: "000012345678",
        userId: 1,
        userName: "张三",
        address: "北京市朝阳区建国门外大街1号",
        voltage: 220.5,
        current: 15.2,
        totalPower: 12568.5,
        remainingAmount: 256.8,
        temperature: 25.5,
        installTime: "2023-05-10 09:30:00",
        lastReadTime: "2024-01-20 10:15:00",
        remark: "居民用电，正常使用"
      },
      {
        id: 2,
        meterNo: "EL00000002",
        meterType: "three-phase",
        collectorId: 2,
        collectorName: "采集器002",
        collectorNo: "COL000002",
        status: "OFFLINE",
        signalStrength: 35,
        meterAddress: "000023456789",
        userId: 2,
        userName: "李四",
        address: "北京市海淀区中关村大街2号",
        voltage: 380.0,
        current: 25.8,
        totalPower: 8567.2,
        remainingAmount: 128.5,
        temperature: 28.0,
        installTime: "2023-06-15 14:20:00",
        lastReadTime: "2024-01-19 09:30:00",
        remark: "商业用电，信号较弱"
      },
      {
        id: 3,
        meterNo: "EL00000003",
        meterType: "prepaid",
        collectorId: 1,
        collectorName: "采集器001",
        collectorNo: "COL000001",
        status: "FAULT",
        signalStrength: 90,
        meterAddress: "000034567890",
        userId: 3,
        userName: "王五",
        address: "北京市西城区金融街3号",
        voltage: 220.0,
        current: 12.5,
        totalPower: 4567.8,
        remainingAmount: 45.2,
        temperature: 22.5,
        installTime: "2023-07-20 10:45:00",
        lastReadTime: "2024-01-18 16:20:00",
        remark: "预付费电表，故障待修"
      }
    ]
  },
  gas: {
    name: "气表",
    unit: "m³",
    mockData: [
      {
        id: 1,
        meterNo: "GM00000001",
        meterType: "gas",
        collectorId: 3,
        collectorName: "采集器003",
        collectorNo: "COL000003",
        status: "NORMAL",
        signalStrength: 78,
        meterAddress: "000022222222",
        userId: 1,
        userName: "张三",
        address: "北京市朝阳区建国门外大街1号",
        totalPower: 456.7,
        remainingAmount: 89.5,
        installTime: "2023-05-10 09:30:00",
        lastReadTime: "2024-01-20 10:15:00",
        remark: "居民用气，正常使用"
      }
    ]
  }
};

function mergeMeterConfig(type: string) {
  const base = meterTypeConfig[type] || meterTypeConfig.water;
  try {
    const meta = getMeterTypeConfig(type);
    return {
      ...base,
      name: meta.name,
      unit: meta.unit,
      icon: meta.icon,
      extraFields: meta.extraFields ?? []
    };
  } catch {
    return {
      ...base,
      extraFields: [] as Array<{
        label: string;
        prop: string;
        formatter: string;
      }>
    };
  }
}

export function useMeterTemplate(tableRef: Ref, meterType: string) {
  const config = mergeMeterConfig(meterType);
  const allowDemoFallback = !import.meta.env.PROD;
  const isElectricMeter = meterType === "electric";

  /**
   * 电表在线态只信后端 enrich（已按 collectors.status 写入 onlineCode）。
   * 不再二次拉采集器列表，避免与采集器页双请求竞态。
   */
  const loadOnlineStatusForMeters = async (meters: any[]) => {
    if (!meters.length || !isElectricMeter) return meters;
    return normalizeMeterOnlineFromBackend(meters);
  };

  const form = reactive({
    meterNo: "",
    blurry: "",
    meterType: undefined as string | undefined,
    status: undefined as string | undefined,
    collectorId: undefined as number | undefined,
    userId: undefined as number | undefined,
    enabled: undefined as boolean | undefined,
    page: 0,
    size: 10
  });
  const dataList = ref([]);
  const loading = ref(true);
  const selectedNum = ref(0);

  const pagination = reactive<PaginationProps>({
    total: 0,
    pageSize: 10,
    currentPage: 1,
    background: true
  });

  // 动态生成表格列
  const generateColumns = () => {
    const baseColumns = [
      {
        label: "勾选列",
        type: "selection",
        fixed: "left",
        reserveSelection: true
      },
      {
        label: "序号",
        prop: "id",
        minWidth: 80
      },
      {
        label: "标签",
        prop: "meterNo",
        minWidth: 120
      },
      {
        label: "采集器",
        prop: "collectorId",
        minWidth: 100,
        cellRenderer: scope => {
          return (
            <span>
              {scope.row.collectorName ||
                scope.row.collectorNo ||
                (scope.row.collectorId != null
                  ? `采集器${scope.row.collectorId}`
                  : "-")}
            </span>
          );
        }
      },
      {
        label: "在线状态",
        prop: "onlineCode",
        minWidth: 100,
        cellRenderer: scope => {
          const status = resolveMeterListOnlineDisplay(scope.row);
          return (
            <el-tag size={scope.props.size} type={status.type} effect="plain">
              {status.text}
            </el-tag>
          );
        }
      },
      {
        label: "通讯地址",
        prop: "meterAddress",
        minWidth: 150
      },
      {
        label: "用户",
        prop: "userId",
        minWidth: 100,
        cellRenderer: scope => {
          return (
            <span>
              {scope.row.remark ||
                scope.row.userInfo?.userName ||
                scope.row.userName ||
                `用户${scope.row.userId || ""}`}
            </span>
          );
        }
      },
      {
        label: "电表类型",
        prop: "meterType",
        minWidth: 100,
        cellRenderer: scope => {
          const typeMap = {
            "single-phase": "单相",
            "three-phase": "三相",
            prepaid: "预付费",
            multiRate: "多费率"
          };
          return (
            <span>{typeMap[scope.row.meterType] || scope.row.meterType}</span>
          );
        }
      },
      {
        label: "备注",
        prop: "remark",
        minWidth: 120,
        formatter: ({ remark }) => remark || "-"
      },
      {
        label: isElectricMeter ? "当前读数" : "累计用电量",
        prop: isElectricMeter ? "lastD6" : "totalPower",
        minWidth: 120,
        formatter: (row: Record<string, any>) => {
          if (isElectricMeter) {
            const v = row.lastD6;
            return v == null || v === "" ? "—" : `${v}`;
          }
          return `${row.totalPower || 0} ${config.unit || "kWh"}`;
        }
      },
      ...(isElectricMeter
        ? [
            {
              label: "最后同步",
              prop: "lastSyncTime",
              minWidth: 160,
              formatter: ({ lastSyncTime }) =>
                lastSyncTime
                  ? dayjs(lastSyncTime).format("YYYY-MM-DD HH:mm:ss")
                  : "-"
            }
          ]
        : []),
      {
        label: "操作",
        fixed: "right",
        slot: "operation",
        minWidth: isElectricMeter ? 220 : 150
      }
    ];

    return baseColumns;
  };

  const columns = generateColumns();

  function handleSizeChange(val: number) {
    console.log(`【handleSizeChange】每页条数变化，新值: ${val}`);
    console.log(`【handleSizeChange】当前pagination:`, toRaw(pagination));
    pagination.pageSize = val;
    form.size = val;
    pagination.currentPage = 1; // 每页条数改变时，重置到第一页
    console.log(`【handleSizeChange】更新后的pagination:`, toRaw(pagination));
    onSearch();
  }

  function handleCurrentChange(val: number) {
    console.log(`【handleCurrentChange】分页变化，新页码: ${val}`);
    console.log(`【handleCurrentChange】当前pagination:`, toRaw(pagination));
    pagination.currentPage = val;
    form.page = val - 1; // 前端从1开始，后端从0开始
    console.log(
      `【handleCurrentChange】更新后的pagination:`,
      toRaw(pagination)
    );
    onSearch();
  }

  function handleSelectionChange(val) {
    selectedNum.value = val.length;
    tableRef.value.setAdaptive();
  }

  // 导出Excel功能
  /** 按当前筛选条件分页拉取全部表具（不受列表分页影响） */
  async function fetchAllMetersForExport(): Promise<any[]> {
    const onlineFilter = form.status;
    const baseParams: Record<string, unknown> = {
      size: onlineFilter ? 10000 : 200
    };
    if (form.meterNo) baseParams.meterNo = form.meterNo;
    if (form.blurry) baseParams.blurry = form.blurry;
    if (form.meterType) baseParams.meterType = form.meterType;
    if (form.collectorId) baseParams.collectorId = form.collectorId;
    if (form.userId) baseParams.userId = form.userId;
    if (form.enabled !== undefined && form.enabled !== null) {
      baseParams.enabled = form.enabled;
    }

    const allRows: any[] = [];
    let page = 1;
    let total = 0;
    do {
      const response = await getMeterList({ ...baseParams, page });
      let rows: any[] = [];
      if (response?.success !== undefined) {
        rows = response?.data?.content ?? [];
        total = response?.data?.totalElements ?? 0;
      } else {
        rows = response?.content ?? [];
        total = response?.totalElements ?? 0;
      }
      allRows.push(...rows);
      page += 1;
      // 在线筛选一次拉大页；无筛选则翻页直到取完
      if (onlineFilter) break;
    } while (allRows.length < total && page <= 100);

    let rows = allRows;
    if (rows.length > 0 && isElectricMeter) {
      rows = await loadOnlineStatusForMeters(rows);
    }
    if (onlineFilter) {
      rows = rows.filter(row => meterRowMatchesOnlineFilter(row, onlineFilter));
    }
    return rows;
  }

  function formatExportTs(value: unknown): string {
    if (value == null || value === "") return "-";
    const d = dayjs(value as string | number | Date);
    return d.isValid() ? d.format("YYYY-MM-DD HH:mm:ss") : String(value);
  }

  function formatAlarmStatus(status: unknown): string {
    const n = Number(status);
    if (n === 2 || status === "closed" || status === "resolved") return "已关闭";
    if (n === 1 || status === "processing") return "处理中";
    if (n === 0 || status === "pending") return "已触发";
    return status == null || status === "" ? "-" : String(status);
  }

  function formatAlarmLevel(level: unknown): string {
    if (level === "urgent") return "紧急";
    if (level === "important") return "重要";
    if (level === "normal") return "一般";
    return level == null || level === "" ? "-" : String(level);
  }

  function alarmEventKey(row: AlarmEventRow): string {
    if (row.meterNo) return String(row.meterNo);
    if (row.deviceId != null) return `id:${row.deviceId}`;
    if (row.meterId != null) return `id:${row.meterId}`;
    return "";
  }

  function meterAlarmKeys(item: Record<string, any>): string[] {
    const keys: string[] = [];
    if (item.meterNo) keys.push(String(item.meterNo));
    if (item.id != null) keys.push(`id:${item.id}`);
    if (item.meterId != null && String(item.meterId) !== String(item.id)) {
      keys.push(`id:${item.meterId}`);
    }
    return keys;
  }

  async function fetchAllAlarmEventsForExport(): Promise<AlarmEventRow[]> {
    const all: AlarmEventRow[] = [];
    let page = 1;
    let total = Number.POSITIVE_INFINITY;
    do {
      const res = (await getAlarmEventQueryList({
        currentPage: page,
        pageSize: 200
      })) as Record<string, any>;
      const list =
        res?.data?.list ??
        res?.data?.content ??
        res?.list ??
        res?.content ??
        [];
      const rows = Array.isArray(list) ? list : [];
      all.push(...rows);
      total =
        Number(
          res?.data?.total ??
            res?.data?.totalElements ??
            res?.total ??
            res?.totalElements ??
            all.length
        ) || all.length;
      page += 1;
    } while (all.length < total && page <= 100);
    return all;
  }

  function buildAlarmSummaryMap(
    events: AlarmEventRow[]
  ): Map<string, AlarmSummary> {
    const map = new Map<string, AlarmSummary>();
    const sorted = [...events].sort((a, b) => {
      const ta = dayjs(a.alarmTime).valueOf() || 0;
      const tb = dayjs(b.alarmTime).valueOf() || 0;
      return tb - ta;
    });
    for (const row of sorted) {
      const key = alarmEventKey(row);
      if (!key) continue;
      const open =
        Number(row.alarmStatus) !== 2 &&
        row.alarmStatus !== "closed" &&
        row.alarmStatus !== "resolved";
      const content =
        row.handlingRemark ||
        (row.alarmValue != null ? `当前值 ${row.alarmValue}` : "报警事件");
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          openCount: open ? 1 : 0,
          totalCount: 1,
          latestType: getAlarmTypeLabel(String(row.alarmType ?? "")),
          latestLevel: formatAlarmLevel(row.alarmLevel),
          latestTime: formatExportTs(row.alarmTime),
          latestContent: content,
          latestStatus: formatAlarmStatus(row.alarmStatus)
        });
      } else {
        existing.totalCount += 1;
        if (open) existing.openCount += 1;
      }
    }
    return map;
  }

  function resolveAlarmSummary(
    item: Record<string, any>,
    summaryMap: Map<string, AlarmSummary>
  ): AlarmSummary | undefined {
    for (const key of meterAlarmKeys(item)) {
      const hit = summaryMap.get(key);
      if (hit) return hit;
    }
    return undefined;
  }

  function buildElectricMeterExportRows(
    rows: any[],
    summaryMap: Map<string, AlarmSummary>
  ) {
    const headers = [
      "ID",
      "表号/标签",
      "采集器名称",
      "采集器编号",
      "采集器ID",
      "在线状态",
      "启用状态",
      "档案状态",
      "通讯地址",
      "安装地址",
      "采集器安装位置",
      "用户",
      "用户ID",
      "设备型号",
      "表类型",
      "厂家",
      "型号规格",
      "精度",
      "通信方式",
      "倍率",
      "累计用电量(kWh)",
      "剩余金额(元)",
      "有功功率(kW)",
      "继电器状态",
      "电池状态",
      "信号强度",
      "最后同步时间",
      "安装/添加时间",
      "创建时间",
      "更新时间",
      "备注",
      "未关闭报警数",
      "报警总数",
      "最近报警类型",
      "最近报警级别",
      "最近报警时间",
      "最近报警内容",
      "最近报警状态"
    ];

    const typeMap: Record<string, string> = {
      electric: "电表",
      "single-phase": "单相",
      "three-phase": "三相",
      prepaid: "预付费",
      multiRate: "多费率"
    };
    const archiveStatusMap: Record<string, string> = {
      "0": "未启用",
      "1": "已启用",
      "2": "停用"
    };

    const body = rows.map(item => {
      const alarm = resolveAlarmSummary(item, summaryMap);
      const collectorName =
        item.collectorName ||
        item.collectorNo ||
        (item.collectorId != null ? `采集器${item.collectorId}` : "-");
      const userText =
        item.userName ||
        item.userInfo?.userName ||
        (item.userId != null ? `用户${item.userId}` : "-");
      return [
        item.id ?? "-",
        item.meterNo || "-",
        collectorName,
        item.collectorNo || "-",
        item.collectorId ?? "-",
        resolveMeterListOnlineDisplay(item).text,
        item.enabled === false || item.enabled === 0 ? "停用" : "启用",
        archiveStatusMap[String(item.status)] ?? item.status ?? "-",
        item.meterAddress || item.meterNo || "-",
        item.installAddress || item.address || "-",
        item.collectorInstallAddress || "-",
        userText,
        item.userId ?? "-",
        item.deviceModel || "-",
        typeMap[item.meterType] || item.meterType || "-",
        item.manufacturer || "-",
        item.model || "-",
        item.accuracy ?? "-",
        item.communication || "-",
        item.rate ?? "-",
        item.totalPower ?? 0,
        item.remainingAmount ?? "-",
        item.activePower ?? "-",
        item.relayState === 1
          ? "合闸"
          : item.relayState === 0
            ? "拉闸"
            : (item.relayState ?? "-"),
        item.batteryState === 1
          ? "低电压"
          : item.batteryState === 0
            ? "正常"
            : (item.batteryState ?? "-"),
        item.signalStrength ?? "-",
        formatExportTs(item.lastSyncTime),
        formatExportTs(item.installTime || item.addTime),
        formatExportTs(item.createTime || item.createdAt),
        formatExportTs(item.updateTime || item.updatedAt),
        item.remark || "-",
        alarm?.openCount ?? 0,
        alarm?.totalCount ?? 0,
        alarm?.latestType || "-",
        alarm?.latestLevel || "-",
        alarm?.latestTime || "-",
        alarm?.latestContent || "-",
        alarm?.latestStatus || "-"
      ];
    });
    return [headers, ...body];
  }

  function buildAlarmDetailExportRows(
    meters: any[],
    events: AlarmEventRow[]
  ) {
    const meterKeySet = new Set<string>();
    meters.forEach(m => meterAlarmKeys(m).forEach(k => meterKeySet.add(k)));
    const related = events.filter(e => {
      const key = alarmEventKey(e);
      return key && meterKeySet.has(key);
    });
    const headers = [
      "报警ID",
      "表号",
      "设备ID",
      "采集器",
      "报警类型",
      "报警级别",
      "报警值",
      "报警时间",
      "状态",
      "处理备注",
      "处理时间"
    ];
    const body = related.map(row => [
      row.id ?? "-",
      row.meterNo || "-",
      row.deviceId ?? row.meterId ?? "-",
      row.collectorId ?? "-",
      getAlarmTypeLabel(String(row.alarmType ?? "")),
      formatAlarmLevel(row.alarmLevel),
      row.alarmValue ?? "-",
      formatExportTs(row.alarmTime),
      formatAlarmStatus(row.alarmStatus),
      row.handlingRemark || "-",
      formatExportTs(row.handledTime)
    ]);
    return [headers, ...body];
  }

  function buildExportSheetRows(rows: any[]) {
    const body = rows.map(item => {
      const arr = [];
      columns.forEach(column => {
        if (column.type !== "selection" && column.slot !== "operation") {
          if (column.prop === "onlineCode" || column.prop === "status") {
            arr.push(resolveMeterListOnlineDisplay(item).text);
          } else if (column.prop === "collectorId") {
            arr.push(
                item.collectorName ||
                item.collectorNo ||
                (item.collectorId != null ? `采集器${item.collectorId}` : "-")
            );
          } else if (column.prop === "userId") {
            arr.push(
              item.remark ||
                item.userInfo?.userName ||
                item.userName ||
                `用户${item.userId || ""}`
            );
          } else if (column.prop === "meterType") {
            const typeMap = {
              "single-phase": "单相",
              "three-phase": "三相",
              prepaid: "预付费",
              multiRate: "多费率"
            };
            arr.push(typeMap[item[column.prop]] || item[column.prop]);
          } else if (column.prop === "totalPower") {
            arr.push(`${item[column.prop] || 0} ${config.unit || "kWh"}`);
          } else {
            arr.push(item[column.prop] || "-");
          }
        }
      });
      return arr;
    });

    const titleList = [];
    columns.forEach(column => {
      if (column.type !== "selection" && column.slot !== "operation") {
        titleList.push(column.label);
      }
    });
    return [titleList, ...body];
  }

  const exportExcel = async () => {
    message("正在导出全部电表明细与报警信息…", { type: "info" });
    try {
      const rows = await fetchAllMetersForExport();
      if (!rows.length) {
        message(`没有${config.name}数据可以导出`, { type: "warning" });
        return;
      }

    const workBook = utils.book_new();
      if (isElectricMeter) {
        let alarmEvents: AlarmEventRow[] = [];
        try {
          alarmEvents = await fetchAllAlarmEventsForExport();
        } catch (e) {
          console.warn("导出时拉取报警事件失败，将仅导出电表档案字段", e);
        }
        const summaryMap = buildAlarmSummaryMap(alarmEvents);
        const meterSheet = utils.aoa_to_sheet(
          buildElectricMeterExportRows(rows, summaryMap)
        );
        utils.book_append_sheet(workBook, meterSheet, "电表明细");
        const alarmSheet = utils.aoa_to_sheet(
          buildAlarmDetailExportRows(rows, alarmEvents)
        );
        utils.book_append_sheet(workBook, alarmSheet, "报警明细");
      } else {
        const sheetRows = buildExportSheetRows(rows);
        const workSheet = utils.aoa_to_sheet(sheetRows);
    utils.book_append_sheet(workBook, workSheet, `${config.name}管理`);
      }

    const dateStr = dayjs().format("YYYY-MM-DD_HH-mm-ss");
      writeFile(workBook, `${config.name}管理_全部_${dateStr}.xlsx`);

      message(`导出成功，共 ${rows.length} 条电表`, { type: "success" });
    } catch (error) {
      console.error(`导出${config.name}失败:`, error);
      message("导出失败，请重试", { type: "error" });
    }
  };

  const monthExporting = ref(false);

  /** 默认导出上月 YYYY-MM */
  function defaultExportMonth(): string {
    return dayjs().subtract(1, "month").format("YYYY-MM");
  }

  function summaryBucket(
    dto: EnergyStatisticsSummaryDto | null,
    ...keys: string[]
  ) {
    const data = dto?.data;
    if (!data) return [];
    for (const key of keys) {
      const items = data[key];
      if (Array.isArray(items)) return items;
    }
    return [];
  }

  function indexConsumption(
    items: Array<{ meterId?: number; totalConsumption?: number }>
  ) {
    const map = new Map<number, number>();
    for (const item of items) {
      const id = Number(item?.meterId);
      if (!Number.isFinite(id)) continue;
      map.set(id, Number(item.totalConsumption || 0));
    }
    return map;
  }

  function kwh(value: number | undefined) {
    const n = Number(value);
    return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
  }

  function mergeExportMeters(
    meterRows: Record<string, any>[],
    summaryItems: Array<{
      meterId?: number;
      meterNo?: string;
      meterName?: string;
      collectorId?: number;
    }>
  ) {
    const byId = new Map<
      number,
      {
        id: number;
        meterNo: string;
        collectorName: string;
        collectorNo: string;
        address: string;
      }
    >();
    const put = (row: {
      id: number;
      meterNo: string;
      collectorName: string;
      collectorNo: string;
      address: string;
    }) => {
      if (!Number.isFinite(row.id)) return;
      if (!byId.has(row.id)) byId.set(row.id, row);
    };
    for (const row of meterRows) {
      const id = Number(row.id ?? row.meterId);
      put({
        id,
        meterNo: row.meterNo || "-",
        collectorName:
          row.collectorName ||
          row.collectorNo ||
          (row.collectorId != null ? `采集器${row.collectorId}` : "-"),
        collectorNo: row.collectorNo || "-",
        address: formatMeterInstallAddress(row)
      });
    }
    for (const item of summaryItems) {
      const id = Number(item?.meterId);
      put({
        id,
        meterNo: item?.meterNo || "-",
        collectorName:
          item?.collectorId != null ? `采集器${item.collectorId}` : "-",
        collectorNo: "-",
        address: item?.meterName || "-"
      });
    }
    return Array.from(byId.values());
  }

  /**
   * 一次导出全部电表：所选月的逐日用电、月合计，以及该年合计。
   * 三次 summary（日/月/年），不逐表打精采。
   * @param yearMonthDash YYYY-MM
   */
  const exportMonthEnergy = async (yearMonthDash: string) => {
    if (!isElectricMeter) {
      message("仅电表支持导出用电统计", { type: "warning" });
      return;
    }
    const ym = String(yearMonthDash || "").trim();
    if (!/^\d{4}-\d{2}$/.test(ym)) {
      message("请选择有效月份", { type: "warning" });
      return;
    }
    const monthStart = dayjs(`${ym}-01`);
    const year = monthStart.format("YYYY");
    const ymKey = monthStart.format("YYYYMM");
    const today = dayjs().startOf("day");
    const monthEnd = monthStart.endOf("month").startOf("day");
    const dayEnd = monthEnd.isAfter(today) ? today : monthEnd;
    const dayKeys: string[] = [];
    if (!monthStart.isAfter(today, "day")) {
      let cursor = monthStart;
      while (!cursor.isAfter(dayEnd, "day")) {
        dayKeys.push(cursor.format("YYYYMMDD"));
        cursor = cursor.add(1, "day");
      }
    }

    monthExporting.value = true;
    message("正在汇总全部电表的日、月、年用电…", { type: "info" });
    try {
      const dayStartKey = dayKeys[0];
      const dayEndKey = dayKeys[dayKeys.length - 1];
      const [dayRes, monthRes, yearRes, meterRows] = await Promise.all([
        dayStartKey
          ? getEnergyStatisticsSummary({
              dimension: "day",
              startTime: dayStartKey,
              endTime: dayEndKey
            })
          : Promise.resolve(null),
        getEnergyStatisticsSummary({
          dimension: "month",
          startTime: ymKey,
          endTime: ymKey,
          energySource: ENERGY_SOURCE_D6
        }),
        getEnergyStatisticsSummary({
          dimension: "year",
          startTime: year,
          endTime: year,
          energySource: ENERGY_SOURCE_D6
        }),
        fetchAllElectricMeters()
      ]);

      const monthDto = unwrapEnergyStatisticsSummaryResponse(
        monthRes as Record<string, any>
      );
      const yearDto = unwrapEnergyStatisticsSummaryResponse(
        yearRes as Record<string, any>
      );
      if (!monthDto || monthDto.status === 0) {
        message(
          getEnergyStatisticsSummaryErrorMessage(
            (monthRes as any) || monthDto || null
          ) || "月用电汇总失败",
          { type: "error" }
        );
        return;
      }
      if (!yearDto || yearDto.status === 0) {
        message(
          getEnergyStatisticsSummaryErrorMessage(
            (yearRes as any) || yearDto || null
          ) || "年用电汇总失败",
          { type: "error" }
        );
        return;
      }

      const monthPower = indexConsumption(
        summaryBucket(monthDto, ymKey, ym)
      );
      const yearPower = indexConsumption(summaryBucket(yearDto, year));
      const dayDto = dayRes
        ? unwrapEnergyStatisticsSummaryResponse(dayRes as Record<string, any>)
        : null;
      const dayPowerByDate = new Map<string, Map<number, number>>();
      if (dayDto && dayDto.status !== 0) {
        for (const key of dayKeys) {
          dayPowerByDate.set(key, indexConsumption(summaryBucket(dayDto, key)));
        }
      }

      const rows = mergeExportMeters(meterRows, [
        ...summaryBucket(monthDto, ymKey, ym),
        ...summaryBucket(yearDto, year)
      ]);
      if (!rows.length) {
        message("没有可导出的电表", { type: "warning" });
        return;
      }

      const fileName = `全表用电_${ym}_${dayjs().format("YYYYMMDD_HHmmss")}.xlsx`;
      await downloadEnergyStatisticsWorkbook(fileName, {
        generatedAt: dayjs().format("YYYY-MM-DD HH:mm:ss"),
        monthLabel: ym,
        yearLabel: year,
        totals: rows.map(row => ({
          meterNo: row.meterNo,
          collectorName: row.collectorName,
          collectorNo: row.collectorNo,
          address: row.address,
          monthLabel: ym,
          monthKwh: kwh(monthPower.get(row.id)),
          yearLabel: year,
          yearKwh: kwh(yearPower.get(row.id))
        })),
        days: dayKeys.flatMap(key => {
          const byMeter = dayPowerByDate.get(key);
          const dateLabel = `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
          return rows.map(row => ({
            meterNo: row.meterNo,
            collectorName: row.collectorName,
            address: row.address,
            date: dateLabel,
            dayKwh: kwh(byMeter?.get(row.id))
          }));
        })
      });
      const dayReady = dayKeys.length > 0 && dayDto && dayDto.status !== 0;
      const dayNote =
        dayKeys.length === 0
          ? "；所选月份尚未开始，日明细为空"
          : dayReady
            ? `，含 ${dayKeys.length} 天日明细`
            : "；日明细未取到，表中按 0 填写";
      message(`导出成功，共 ${rows.length} 块表${dayNote}`, {
        type: dayReady || dayKeys.length === 0 ? "success" : "warning"
      });
    } catch (error) {
      console.error("导出全表用电失败:", error);
      message("导出用电统计失败，请重试", { type: "error" });
    } finally {
      monthExporting.value = false;
    }
  };

  async function fetchAllElectricMeters(): Promise<Record<string, any>[]> {
    const all: Record<string, any>[] = [];
    let page = 1;
    let total = 0;
    do {
      const response: any = await getMeterList({
        page,
        size: 200,
        meterType: "electric"
      });
      let batch: Record<string, any>[] = [];
      if (response?.success !== undefined) {
        batch = response?.data?.content ?? [];
        total = response?.data?.totalElements ?? 0;
      } else {
        batch = response?.content ?? [];
        total = response?.totalElements ?? 0;
      }
      all.push(...batch);
      if (!batch.length) break;
      page += 1;
    } while (all.length < total && page <= 100);
    return all;
  }

  function onSelectionCancel() {
    selectedNum.value = 0;
    tableRef.value.getTableRef().clearSelection();
  }

  function buildMeterUpdatePayload(
    row: Record<string, any>,
    saveData: Record<string, any>
  ) {
    const statusRaw = saveData.status ?? row.status;
    const statusNum =
      statusRaw === "" || statusRaw === null || statusRaw === undefined
        ? row.status
        : Number(statusRaw);
    return {
      id: row.id,
      meterId: row.meterId ?? row.id,
      meterNo: saveData.meterNo ?? row.meterNo,
      meterType: row.meterType || meterType,
      installAddress: saveData.address ?? row.installAddress ?? row.address,
      remark: saveData.remark ?? row.remark,
      status: Number.isFinite(statusNum) ? statusNum : row.status,
      installTime: saveData.installTime || row.installTime,
      collectorId: row.collectorId,
      userId: row.userId,
      enabled: row.enabled,
      totalPower: isElectricMeter
        ? row.totalPower
        : saveData.currentReading === "" || saveData.currentReading == null
          ? row.totalPower
          : Number(saveData.currentReading)
    };
  }

  async function onbatchDel() {
    const curSelected = tableRef.value.getTableRef().getSelectionRows();
    const ids = getKeyList(curSelected, "id")
      .map(id => Number(id))
      .filter(id => Number.isFinite(id));
    if (!ids.length) {
      message(`请先选择要删除的${config.name}`, { type: "warning" });
      return;
    }
    try {
      await deleteMeters(ids);
      message(`已删除 ${ids.length} 条${config.name}数据`, { type: "success" });
    tableRef.value.getTableRef().clearSelection();
      selectedNum.value = 0;
    onSearch();
    } catch {
      message("删除失败", { type: "error" });
    }
  }

  async function clearAll() {
    try {
      const allIds: number[] = [];
      let page = 1;
      let total = 0;
      const baseParams: Record<string, unknown> = {
        meterType: meterType,
        size: 200
      };
      if (form.meterNo) baseParams.meterNo = form.meterNo;
      if (form.blurry) baseParams.blurry = form.blurry;
      // 在线状态为前端采集器口径，勿传后端 Integer status（会 400）
      if (form.collectorId) baseParams.collectorId = form.collectorId;
      if (form.userId) baseParams.userId = form.userId;
      if (form.enabled !== undefined && form.enabled !== null) {
        baseParams.enabled = form.enabled;
      }
      do {
        const response = await getMeterList({ ...baseParams, page });
        const items = response?.content ?? response?.data?.content ?? [];
        allIds.push(...items.map((item: { id: number }) => item.id));
        total = response?.totalElements ?? response?.data?.totalElements ?? 0;
        page += 1;
      } while (allIds.length < total && page <= 50);
      if (!allIds.length) {
        message(`暂无${config.name}数据`, { type: "info" });
        return;
      }
      await deleteMeters(allIds);
      message(`已删除全部 ${allIds.length} 条${config.name}数据`, {
      type: "success"
    });
      selectedNum.value = 0;
    onSearch();
    } catch {
      message("清空失败", { type: "error" });
    }
  }

  function onEdit(row) {
    try {
      addDialog({
        title: `编辑${config.name}`,
        width: "40%",
        hideFooter: true,
        appendToBody: true,
        destroyOnClose: true,
        contentRenderer: ({ options, index }) =>
          h(EditForm, {
            data: {
              ...row,
              address: row.installAddress ?? row.address ?? "",
              currentReading: isElectricMeter
                ? row.lastD6 == null || row.lastD6 === ""
                  ? ""
                  : String(row.lastD6)
                : row.totalPower != null && row.totalPower !== ""
                  ? String(row.totalPower)
                  : (row.currentReading ?? ""),
              userName:
                row.userName ??
                (row.userId != null && row.userId !== ""
                  ? String(row.userId)
                  : "")
            },
            meterType,
            config,
            onSave: async (saveData: Record<string, any>) => {
              try {
                await updateMeter(
                  buildMeterUpdatePayload(row, saveData) as any
                );
            message("保存成功", { type: "success" });
                closeDialog(options, index, { command: "sure" });
                await onSearch();
              } catch {
                message("保存失败", { type: "error" });
              }
            },
            onClose: () => {
              closeDialog(options, index, { command: "cancel" });
            }
          })
      });
    } catch (error) {
      console.error("打开编辑弹窗失败:", error);
      message(`打开编辑${config.name}失败，请查看控制台日志`, {
        type: "error"
      });
    }
  }

  function onBiz(row) {
    try {
      if (isElectricMeter && row?.id != null) {
        // 进入详情时静默按需拉精采并回写（冷却期内读库）
        void refreshPowerQuiet(row);
      }
      addDialog({
        title: "基本业务",
        width: "60%",
        appendToBody: true,
        destroyOnClose: true,
        closeOnClickModal: false,
        hideFooter: true,
        contentRenderer: () => BasicBusiness,
        props: {
          data: row,
          meterType: meterType,
          config: config
        },
        on: {
          refresh: () => {
            onSearch();
            message("已刷新", { type: "success" });
          },
          close: () => {
            // nothing
          }
        }
      });
    } catch (error) {
      console.error("打开基本业务弹窗失败:", error);
      message("打开基本业务失败，请查看控制台日志", { type: "error" });
    }
  }

  async function refreshPowerQuiet(row: Record<string, any>) {
    if (!isElectricMeter || row?.id == null) return null;
    try {
      const res: any = await refreshMeterPower(Number(row.id));
      const body = res?.data ?? res ?? {};
      if (body.totalPower != null) {
        row.totalPower = body.totalPower;
      }
      if (body.lastD6 != null) {
        row.lastD6 = body.lastD6;
      }
      if (body.lastD6Time != null) {
        row.lastD6Time = body.lastD6Time;
      }
      if (body.lastSyncTime != null) {
        row.lastSyncTime = body.lastSyncTime;
      }
      return body;
    } catch (error) {
      console.warn("按需刷新累计电量失败", error);
      return null;
    }
  }

  /** 用户可见文案：去掉第三方通道名称 */
  function sanitizeRefreshPowerMessage(
    raw: unknown,
    fallback: string
  ): string {
    const text = String(raw ?? "").trim();
    if (!text) return fallback;
    if (/精采|askData|jingcai/i.test(text)) {
      if (/冷却|快照|缓存/i.test(text)) return "已返回最近快照";
      if (/未就绪|失败|未返回/i.test(text)) return "刷新累计电量失败";
      return "累计电量已刷新";
    }
    return text;
  }

  /** 单表按需刷新累计电量（列表不批量打第三方） */
  async function onRefreshPower(row: Record<string, any>) {
    if (!isElectricMeter || row?.id == null) return;
    try {
      const body = await refreshPowerQuiet(row);
      if (!body) {
        message("刷新累计电量失败", { type: "error" });
        return;
      }
      if (body.success === false) {
        message(
          sanitizeRefreshPowerMessage(body.message, "刷新累计电量失败"),
          { type: "warning" }
        );
        return;
      }
      message(
        sanitizeRefreshPowerMessage(
          body.message,
          body.fromCache ? "已返回最近快照" : "累计电量已刷新"
        ),
        { type: "success" }
      );
    } catch (error: any) {
      const msg = sanitizeRefreshPowerMessage(
        error?.response?.data?.message || error?.message,
        "刷新累计电量失败"
      );
      message(msg, { type: "error" });
    }
  }

  async function onSearch(opts?: { resetPage?: boolean }) {
    if (opts?.resetPage) {
      pagination.currentPage = 1;
    }
    loading.value = true;

    try {
      // 在线筛选走采集器口径，需拉全量再前端过滤；勿把 NORMAL/OFFLINE 传给后端 Integer status
      const onlineFilter = form.status;
      const requestParams: Record<string, unknown> = {
        page: onlineFilter ? 1 : pagination.currentPage,
        size: onlineFilter ? 10000 : pagination.pageSize
      };
      if (form.meterNo) requestParams.meterNo = form.meterNo;
      if (form.blurry) requestParams.blurry = form.blurry;
      if (form.meterType) requestParams.meterType = form.meterType;
      if (form.collectorId) requestParams.collectorId = form.collectorId;
      if (form.userId) requestParams.userId = form.userId;
      if (form.enabled !== undefined && form.enabled !== null) {
        requestParams.enabled = form.enabled;
      }

      console.log("发送的请求参数:", requestParams);

      // 首先尝试调用原版API
      let response;
      try {
        response = await getMeterList(requestParams);
        console.log("原版API响应:", response);
      } catch (primaryError) {
        if (!allowDemoFallback) throw primaryError;
        console.log("原版API调用失败，尝试简化版API:", primaryError);
        response = await simpleMeterApi.getMeterList(requestParams);
        console.log("简化版API响应:", response);

        if (response && response.success) {
          message(`使用${config.name}演示数据（简化版接口）`, { type: "info" });
        }
      }

      // 处理响应数据
      let rows: any[] = [];
      if (response) {
        // 判断响应格式
        if (response.success !== undefined) {
          // 格式1: {success: true, data: {...}}
          if (response.success && response.data) {
            rows = response.data.content || [];
            if (!onlineFilter) {
            pagination.total = response.data.totalElements || 0;
            pagination.pageSize = response.data?.size ?? pagination.pageSize;
            if (response.data?.number !== undefined) {
              pagination.currentPage = response.data.number + 1;
            } else if (requestParams.page !== undefined) {
                pagination.currentPage = Number(requestParams.page) || 1;
            }
            }
          } else {
            // 业务逻辑失败
            const errorMsg = response?.message || "查询失败";
            message(errorMsg, { type: "error" });
            dataList.value = [];
            pagination.total = 0;
            pagination.currentPage = 1;
            return;
          }
        } else if (response.content !== undefined) {
          // 格式2: 直接返回Spring Data格式 {content: [], totalElements: 0, ...}
          rows = response.content || [];
          if (!onlineFilter) {
          pagination.total = response.totalElements || 0;
          pagination.pageSize = response?.size ?? pagination.pageSize;
          if (response?.number !== undefined) {
            pagination.currentPage = response.number + 1;
          } else if (requestParams.page !== undefined) {
              pagination.currentPage = Number(requestParams.page) || 1;
          }
          }
        } else {
          // 未知格式
          console.warn("未知的响应格式:", response);
          dataList.value = [];
          pagination.total = 0;
          return;
        }

        if (rows.length > 0 && isElectricMeter) {
          rows = await loadOnlineStatusForMeters(rows);
        }

        if (onlineFilter) {
          rows = rows.filter(row =>
            meterRowMatchesOnlineFilter(row, onlineFilter)
          );
          pagination.total = rows.length;
          const start = (pagination.currentPage - 1) * pagination.pageSize;
          dataList.value = rows.slice(start, start + pagination.pageSize);
        } else {
          dataList.value = rows;
        }

        // 如果数据为空，显示提示
        if (dataList.value.length === 0) {
          message(`暂无${config.name}数据`, { type: "info" });
        }
      } else {
        // 响应为空
        message("查询失败，响应为空", { type: "error" });
        dataList.value = [];
        pagination.total = 0;
      }
    } catch (error) {
      // 网络或系统错误
      console.error(`查询${config.name}列表失败:`, error);
      console.error("错误详情:", error.response?.data);

      // 如果后端数据库表不存在或表结构不完整，使用mock数据
      if (
        error.response?.data?.message?.includes(
          "Table.*meter.*doesn't exist"
        ) ||
        error.response?.data?.message?.includes("Unknown column 'is_deleted'")
      ) {
        console.log("数据库表结构问题，使用mock数据");

        // 使用模拟数据
        let filteredData = [...config.mockData];

        if (form.meterNo) {
          filteredData = filteredData.filter(
            item =>
              item.meterNo &&
              item.meterNo.toLowerCase().includes(form.meterNo.toLowerCase())
          );
        }

        if (form.meterType) {
          filteredData = filteredData.filter(
            item => item.meterType === form.meterType
          );
        }

        if (form.collectorId) {
          filteredData = filteredData.filter(
            item => item.collectorId === form.collectorId
          );
        }

        if (form.userId) {
          filteredData = filteredData.filter(
            item => item.userId === form.userId
          );
        }

        filteredData = isElectricMeter
          ? await loadOnlineStatusForMeters(filteredData)
          : filteredData;

        if (form.status) {
          filteredData = filteredData.filter(item =>
            meterRowMatchesOnlineFilter(item, form.status)
          );
        }

        pagination.total = filteredData.length;
        pagination.pageSize = 10;
        pagination.currentPage = 1;
        form.page = 0;
        form.size = 10;
        dataList.value = filteredData.slice(0, pagination.pageSize);

        message(`数据库表结构不完整，使用演示数据`, { type: "warning" });
      } else {
        let errorMsg = "查询失败，请重试";
        if (error.message?.includes("Network Error")) {
          errorMsg = "网络连接失败，请检查后端服务是否运行";
        } else if (error.message?.includes("timeout")) {
          errorMsg = "请求超时，请检查网络连接";
        }

        message(errorMsg, { type: "error" });
        dataList.value = [];
        pagination.total = 0;
        pagination.currentPage = 1;
      }
    } finally {
      loading.value = false;
    }
  }

  const resetForm = formEl => {
    if (!formEl) return;
    formEl.resetFields();
    form.meterNo = "";
    form.blurry = "";
    form.meterType = undefined;
    form.status = undefined;
    form.collectorId = undefined;
    form.userId = undefined;
    form.enabled = undefined;
    form.page = 0;
    form.size = 10;
    pagination.currentPage = 1;
    pagination.pageSize = 10;
    pagination.total = 0;
    onSearch();
  };

  onMounted(() => {
    onSearch();
  });

  return {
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
  };
}
