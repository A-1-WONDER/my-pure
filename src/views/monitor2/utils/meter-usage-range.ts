import dayjs, { type Dayjs } from "dayjs";
import {
  extractDayPowerValueFromResponse,
  extractMonthPowerValueFromResponse,
  extractYearPowerValue,
  getDeviceDayPower,
  getDeviceHourPower,
  getDeviceMonthPower,
  getDeviceUsageDetail,
  getDeviceYearPower
} from "@/api/business-stats";
import {
  parseHourPowerSeries,
  type UsageDimension,
  type UsageSeriesPoint
} from "./meter-usage-stats";

/** 明细行：起止表底可空，统计值必有（无数据为 0） */
export type UsageDetailRow = {
  index: number;
  /** 展示用日期/时段 */
  dateLabel: string;
  /** 排序/导出用键 */
  periodKey: string;
  startTime: string | null;
  startValue: number | null;
  endTime: string | null;
  endValue: number | null;
  statValue: number;
  unit: string;
  transformerRatio?: number;
  isTotal?: boolean;
};

export type UsageRangeQuery = {
  meterId: number;
  dimension: UsageDimension;
  startDate: string;
  endDate: string;
  /** 1=忽略变比（展示原始）；0=按变比放大展示 */
  ignoreRadio?: 0 | 1;
  transformerRatio?: number;
  unit?: string;
};

export type UsageRangeResult = {
  series: UsageSeriesPoint[];
  rows: UsageDetailRow[];
  titleRange: string;
  partialFailures: number;
  fetchedAt: string;
};

export type LoadUsageRangeOptions = {
  /** 分批拉取时回调，便于首屏立刻出数 */
  onProgress?: (partial: UsageRangeResult) => void;
};

const DAY_BATCH = 10;
const MONTH_BATCH = 4;

/** 会话级范围结果缓存：进 Tab 可立刻回显 */
const rangeCache = new Map<string, UsageRangeResult>();
const rangeInFlight = new Map<string, Promise<UsageRangeResult>>();

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function applyRatio(
  raw: number,
  ignoreRadio: 0 | 1,
  ratio: number
): number {
  if (ignoreRadio === 1 || !ratio || ratio === 1) {
    return Number(raw.toFixed(2));
  }
  return Number((raw * ratio).toFixed(2));
}

function listDaysInclusive(start: Dayjs, end: Dayjs): Dayjs[] {
  const days: Dayjs[] = [];
  let cursor = start.startOf("day");
  const last = end.startOf("day");
  while (!cursor.isAfter(last)) {
    days.push(cursor);
    cursor = cursor.add(1, "day");
  }
  return days;
}

function listMonthsInclusive(start: Dayjs, end: Dayjs): Dayjs[] {
  const months: Dayjs[] = [];
  let cursor = start.startOf("month");
  const last = end.startOf("month");
  while (!cursor.isAfter(last)) {
    months.push(cursor);
    cursor = cursor.add(1, "month");
  }
  return months;
}

function listYearsInclusive(start: Dayjs, end: Dayjs): Dayjs[] {
  const years: Dayjs[] = [];
  let cursor = start.startOf("year");
  const last = end.startOf("year");
  while (!cursor.isAfter(last)) {
    years.push(cursor);
    cursor = cursor.add(1, "year");
  }
  return years;
}

function extractStartEnd(payload: Record<string, any> | null | undefined): {
  startTime: string | null;
  startValue: number | null;
  endTime: string | null;
  endValue: number | null;
} {
  const body = payload?.data?.data ?? payload?.data ?? payload ?? {};
  let startTime =
    body.startTime ??
    body.beginTime ??
    body.d6StartTime ??
    body.powerStartTime ??
    null;
  let endTime =
    body.endTime ?? body.finishTime ?? body.d6EndTime ?? body.powerEndTime ?? null;
  const startRaw = body.d6Start ?? body.startPower ?? body.beginPower ?? body.startValue;
  const endRaw = body.d6End ?? body.endPower ?? body.finishPower ?? body.endValue;
  const startValue =
    startRaw != null && Number.isFinite(Number(startRaw))
      ? Number(startRaw)
      : null;
  const endValue =
    endRaw != null && Number.isFinite(Number(endRaw)) ? Number(endRaw) : null;

  // 有表底无时间时，用接口 date（yyyyMMdd）补日界展示
  const dateKey = String(body.date ?? "").replace(/-/g, "");
  if (dateKey.length >= 8) {
    const ymd = `${dateKey.slice(0, 4)}-${dateKey.slice(4, 6)}-${dateKey.slice(6, 8)}`;
    if (startValue != null && startTime == null) {
      startTime = `${ymd} 00:00:00`;
    }
    if (endValue != null && endTime == null) {
      endTime = `${ymd} 23:59:59`;
    }
  }

  return {
    startTime: startTime != null ? String(startTime) : null,
    startValue,
    endTime: endTime != null ? String(endTime) : null,
    endValue
  };
}

export function usageRangeCacheKey(query: UsageRangeQuery): string {
  const ignoreRadio = query.ignoreRadio === 1 ? 1 : 0;
  const ratio =
    query.transformerRatio != null && query.transformerRatio > 0
      ? query.transformerRatio
      : 1;
  return [
    query.meterId,
    query.dimension,
    query.startDate,
    query.endDate,
    ignoreRadio,
    ratio,
    query.unit || "kWh"
  ].join("|");
}

export function getCachedUsageRange(
  query: UsageRangeQuery
): UsageRangeResult | null {
  return rangeCache.get(usageRangeCacheKey(query)) ?? null;
}

function finalizeRows(
  detail: UsageDetailRow[],
  reverseNewestFirst: boolean
): UsageDetailRow[] {
  const ordered = reverseNewestFirst ? detail.slice().reverse() : detail.slice();
  return ordered.map((row, i) => ({ ...row, index: i + 1 }));
}

function makeResult(
  series: UsageSeriesPoint[],
  detail: UsageDetailRow[],
  titleRange: string,
  partialFailures: number,
  reverseNewestFirst = true
): UsageRangeResult {
  return {
    series: series.slice(),
    rows: finalizeRows(detail, reverseNewestFirst),
    titleRange,
    partialFailures,
    fetchedAt: dayjs().format("YYYY-MM-DD HH:mm:ss")
  };
}

/**
 * 按维度 + 日期范围拉取用量：图表 series 与明细 rows 同源。
 * 支持会话缓存与分批 onProgress，便于首屏立刻出数。
 */
export async function loadUsageRange(
  query: UsageRangeQuery,
  options?: LoadUsageRangeOptions
): Promise<UsageRangeResult> {
  const key = usageRangeCacheKey(query);
  const inflight = rangeInFlight.get(key);
  if (inflight) {
    const result = await inflight;
    options?.onProgress?.(result);
    return result;
  }

  const promise = loadUsageRangeUncached(query, {
    onProgress: partial => {
      rangeCache.set(key, partial);
      options?.onProgress?.(partial);
    }
  }).then(result => {
    rangeCache.set(key, result);
    return result;
  });
  rangeInFlight.set(key, promise);
  try {
    return await promise;
  } finally {
    rangeInFlight.delete(key);
  }
}

function unwrapUsageDetailPayload(
  response: Record<string, any>
): Record<string, any> {
  return (
    response?.data?.data ?? response?.data ?? response ?? {}
  ) as Record<string, any>;
}

function parseUsageDetailResponse(
  payload: Record<string, any>,
  unit: string
): UsageRangeResult | null {
  const seriesRaw = Array.isArray(payload.series) ? payload.series : null;
  const rowsRaw = Array.isArray(payload.rows) ? payload.rows : null;
  if (!seriesRaw || !rowsRaw) return null;

  const series: UsageSeriesPoint[] = seriesRaw.map((p: any) => ({
    label: String(p?.label ?? ""),
    power: Number(Number(p?.power ?? 0).toFixed(2))
  }));
  const rows: UsageDetailRow[] = rowsRaw.map((r: any, i: number) => ({
    index: Number(r?.index ?? i + 1),
    dateLabel: String(r?.dateLabel ?? ""),
    periodKey: String(r?.periodKey ?? ""),
    startTime: r?.startTime != null ? String(r.startTime) : null,
    startValue:
      r?.startValue != null && Number.isFinite(Number(r.startValue))
        ? Number(r.startValue)
        : null,
    endTime: r?.endTime != null ? String(r.endTime) : null,
    endValue:
      r?.endValue != null && Number.isFinite(Number(r.endValue))
        ? Number(r.endValue)
        : null,
    statValue: Number(Number(r?.statValue ?? 0).toFixed(2)),
    unit: String(r?.unit || unit),
    isTotal: Boolean(r?.isTotal)
  }));
  return {
    series,
    rows,
    titleRange: String(payload.titleRange || ""),
    partialFailures: Number(payload.partialFailures || 0),
    fetchedAt:
      String(payload.fetchedAt || "") ||
      dayjs().format("YYYY-MM-DD HH:mm:ss")
  };
}

async function loadUsageRangeUncached(
  query: UsageRangeQuery,
  options?: LoadUsageRangeOptions
): Promise<UsageRangeResult> {
  const start = dayjs(query.startDate);
  const end = dayjs(query.endDate);
  const safeStart = start.isValid() ? start : dayjs().subtract(7, "day");
  const safeEnd = end.isValid() ? end : dayjs();
  const rangeStart = safeStart.isAfter(safeEnd) ? safeEnd : safeStart;
  const rangeEnd = safeStart.isAfter(safeEnd) ? safeStart : safeEnd;
  const unit = query.unit || "kWh";
  const titleRange = `${rangeStart.format("YYYY-MM-DD")} ~ ${rangeEnd.format("YYYY-MM-DD")}`;

  // 优先后端 usage-detail（含起止表底）
  try {
    const res = await getDeviceUsageDetail(query.meterId, {
      dimension: query.dimension,
      startDate: rangeStart.format("YYYY-MM-DD"),
      endDate: rangeEnd.format("YYYY-MM-DD")
    });
    const parsed = parseUsageDetailResponse(
      unwrapUsageDetailPayload(res as Record<string, any>),
      unit
    );
    if (parsed) {
      if (!parsed.titleRange) parsed.titleRange = titleRange;
      options?.onProgress?.(parsed);
      return parsed;
    }
  } catch (e) {
    console.warn("usage-detail 不可用，回退前端拼装:", e);
  }

  return loadUsageRangeClientFallback(query, options, rangeStart, rangeEnd, titleRange, unit);
}

/** 后端未部署时的前端拼装回退（起止可能仍为空） */
async function loadUsageRangeClientFallback(
  query: UsageRangeQuery,
  options: LoadUsageRangeOptions | undefined,
  rangeStart: Dayjs,
  rangeEnd: Dayjs,
  titleRange: string,
  unit: string
): Promise<UsageRangeResult> {
  const ignoreRadio = query.ignoreRadio === 1 ? 1 : 0;
  const ratio =
    query.transformerRatio != null && query.transformerRatio > 0
      ? query.transformerRatio
      : 1;
  const emit = (series: UsageSeriesPoint[], detail: UsageDetailRow[], fails: number) => {
    options?.onProgress?.(makeResult(series, detail, titleRange, fails));
  };

  let series: UsageSeriesPoint[] = [];
  let detail: UsageDetailRow[] = [];
  let partialFailures = 0;

  if (query.dimension === "hour") {
    const day = rangeEnd.format("YYYY-MM-DD");
    try {
      const res = await getDeviceHourPower(query.meterId, day);
      const parsed = parseHourPowerSeries(res as Record<string, any>, day);
      series = parsed.series.map(p => ({
        label: p.label,
        power: applyRatio(p.power, ignoreRadio, ratio)
      }));
      detail = series.map(p => ({
        index: 0,
        dateLabel: `${day} ${p.label}`,
        periodKey: `${day}T${p.label}`,
        startTime: null,
        startValue: null,
        endTime: null,
        endValue: null,
        statValue: p.power,
        unit,
        transformerRatio: ratio
      }));
      options?.onProgress?.(
        makeResult(series, detail, titleRange, 0, false)
      );
    } catch {
      partialFailures = 1;
      series = [];
      detail = [];
    }
    return makeResult(series, detail, titleRange, partialFailures, false);
  } else if (query.dimension === "day") {
    const days = listDaysInclusive(rangeStart, rangeEnd);
    for (const chunk of chunkArray(days, DAY_BATCH)) {
      const settled = await Promise.allSettled(
        chunk.map(async d => {
          const key = d.format("YYYY-MM-DD");
          const res = await getDeviceDayPower(query.meterId, key);
          const raw = extractDayPowerValueFromResponse(
            res as Record<string, any>
          );
          const bounds = extractStartEnd(res as Record<string, any>);
          return {
            label: d.format("MM-DD"),
            periodKey: key,
            dateLabel: d.format("YYYY年M月D日"),
            power: applyRatio(raw, ignoreRadio, ratio),
            ...bounds
          };
        })
      );
      settled.forEach((result, index) => {
        const d = chunk[index];
        if (result.status === "fulfilled") {
          const v = result.value;
          series.push({ label: v.label, power: v.power });
          detail.push({
            index: 0,
            dateLabel: v.dateLabel,
            periodKey: v.periodKey,
            startTime: v.startTime,
            startValue:
              v.startValue != null
                ? applyRatio(v.startValue, ignoreRadio, ratio)
                : null,
            endTime: v.endTime,
            endValue:
              v.endValue != null
                ? applyRatio(v.endValue, ignoreRadio, ratio)
                : null,
            statValue: v.power,
            unit,
            transformerRatio: ratio
          });
        } else {
          partialFailures += 1;
          series.push({ label: d.format("MM-DD"), power: 0 });
          detail.push({
            index: 0,
            dateLabel: d.format("YYYY年M月D日"),
            periodKey: d.format("YYYY-MM-DD"),
            startTime: null,
            startValue: null,
            endTime: null,
            endValue: null,
            statValue: 0,
            unit,
            transformerRatio: ratio
          });
        }
      });
      emit(series, detail, partialFailures);
    }
  } else if (query.dimension === "month") {
    const months = listMonthsInclusive(rangeStart, rangeEnd);
    for (const chunk of chunkArray(months, MONTH_BATCH)) {
      const settled = await Promise.allSettled(
        chunk.map(async m => {
          const ym = m.format("YYYYMM");
          const res = await getDeviceMonthPower(query.meterId, ym);
          const raw = extractMonthPowerValueFromResponse(
            res as Record<string, any>
          );
          return {
            label: m.format("YYYY-MM"),
            periodKey: ym,
            dateLabel: m.format("YYYY年M月"),
            power: applyRatio(raw, ignoreRadio, ratio)
          };
        })
      );
      settled.forEach((result, index) => {
        const m = chunk[index];
        if (result.status === "fulfilled") {
          const v = result.value;
          series.push({ label: v.label, power: v.power });
          detail.push({
            index: 0,
            dateLabel: v.dateLabel,
            periodKey: v.periodKey,
            startTime: null,
            startValue: null,
            endTime: null,
            endValue: null,
            statValue: v.power,
            unit,
            transformerRatio: ratio
          });
        } else {
          partialFailures += 1;
          series.push({ label: m.format("YYYY-MM"), power: 0 });
          detail.push({
            index: 0,
            dateLabel: m.format("YYYY年M月"),
            periodKey: m.format("YYYYMM"),
            startTime: null,
            startValue: null,
            endTime: null,
            endValue: null,
            statValue: 0,
            unit,
            transformerRatio: ratio
          });
        }
      });
      emit(series, detail, partialFailures);
    }
  } else {
    const years = listYearsInclusive(rangeStart, rangeEnd);
    const settled = await Promise.allSettled(
      years.map(async y => {
        const year = y.format("YYYY");
        const res = await getDeviceYearPower(query.meterId, year);
        const raw = extractYearPowerValue(res as Record<string, any>);
        return {
          label: year,
          periodKey: year,
          dateLabel: `${year}年`,
          power: applyRatio(raw, ignoreRadio, ratio)
        };
      })
    );
    settled.forEach((result, index) => {
      const y = years[index];
      if (result.status === "fulfilled") {
        const v = result.value;
        series.push({ label: v.label, power: v.power });
        detail.push({
          index: 0,
          dateLabel: v.dateLabel,
          periodKey: v.periodKey,
          startTime: null,
          startValue: null,
          endTime: null,
          endValue: null,
          statValue: v.power,
          unit,
          transformerRatio: ratio
        });
      } else {
        partialFailures += 1;
        series.push({ label: y.format("YYYY"), power: 0 });
        detail.push({
          index: 0,
          dateLabel: `${y.format("YYYY")}年`,
          periodKey: y.format("YYYY"),
          startTime: null,
          startValue: null,
          endTime: null,
          endValue: null,
          statValue: 0,
          unit,
          transformerRatio: ratio
        });
      }
    });
    emit(series, detail, partialFailures);
  }

  return makeResult(series, detail, titleRange, partialFailures);
}

/** 打开弹窗时预取默认日范围，切到用量 Tab 可秒出 */
export function prefetchUsageRange(
  query: UsageRangeQuery
): Promise<UsageRangeResult> {
  return loadUsageRange(query);
}

export function defaultUsageDateRange(): [string, string] {
  const end = dayjs();
  const start = end.subtract(7, "day");
  return [start.format("YYYY-MM-DD"), end.format("YYYY-MM-DD")];
}
