import { Workbook, type Worksheet } from "exceljs";

export type EnergyTotalRow = {
  meterNo: string;
  collectorName: string;
  collectorNo: string;
  address: string;
  monthLabel: string;
  monthKwh: number;
  yearLabel: string;
  yearKwh: number;
};

export type EnergyDayRow = {
  meterNo: string;
  collectorName: string;
  address: string;
  date: string;
  dayKwh: number;
};

export type EnergyWorkbookInput = {
  generatedAt: string;
  monthLabel: string;
  yearLabel: string;
  totals: EnergyTotalRow[];
  days: EnergyDayRow[];
};

const FONT = "微软雅黑";
const THIN = { style: "thin" as const, color: { argb: "FF808080" } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const HEADER_FILL = {
  type: "pattern" as const,
  pattern: "solid" as const,
  fgColor: { argb: "FFF2F2F2" }
};
const TOTAL_FILL = {
  type: "pattern" as const,
  pattern: "solid" as const,
  fgColor: { argb: "FFE7E6E6" }
};

const TOTAL_HEADERS = [
  "序号",
  "表号",
  "采集器",
  "采集器编号",
  "安装地址",
  "统计月份",
  "月用电量(kWh)",
  "统计年份",
  "年用电量(kWh)"
];

const DAY_HEADERS = ["序号", "表号", "采集器", "安装地址", "日期", "日用电量(kWh)"];

function roundKwh(value: number) {
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

function paint(
  sheet: Worksheet,
  row: number,
  col: number,
  value: string | number,
  options: {
    bold?: boolean;
    size?: number;
    fill?: typeof HEADER_FILL;
    numFmt?: string;
    align?: "center" | "left";
  } = {}
) {
  const cell = sheet.getCell(row, col);
  cell.value = value;
  cell.border = BORDER;
  cell.alignment = {
    horizontal: options.align ?? "center",
    vertical: "middle",
    wrapText: true
  };
  cell.font = {
    name: FONT,
    bold: Boolean(options.bold),
    size: options.size ?? 10,
    color: { argb: "FF000000" }
  };
  if (options.fill) cell.fill = options.fill;
  if (options.numFmt) cell.numFmt = options.numFmt;
}

function writeBanner(
  sheet: Worksheet,
  colCount: number,
  title: string,
  meta: string
) {
  sheet.getRow(1).height = 32;
  sheet.getRow(2).height = 22;
  for (let col = 1; col <= colCount; col += 1) {
    paint(sheet, 1, col, col === 1 ? title : "", {
      bold: true,
      size: 16
    });
    paint(sheet, 2, col, col === 1 ? meta : "", {
      size: 10,
      align: "left"
    });
  }
  sheet.mergeCells(1, 1, 1, colCount);
  sheet.mergeCells(2, 1, 2, colCount);
  sheet.getCell(1, 1).alignment = {
    horizontal: "center",
    vertical: "middle"
  };
  sheet.getCell(2, 1).alignment = {
    horizontal: "left",
    vertical: "middle"
  };
}

function writeHeader(sheet: Worksheet, headers: string[]) {
  sheet.getRow(3).height = 24;
  headers.forEach((header, index) => {
    paint(sheet, 3, index + 1, header, {
      bold: true,
      size: 11,
      fill: HEADER_FILL
    });
  });
  sheet.views = [{ state: "frozen", ySplit: 3, xSplit: 0 }];
  sheet.pageSetup = {
    paperSize: 9,
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true
  };
}

function writeTotalLabel(
  sheet: Worksheet,
  row: number,
  fromCol: number,
  toCol: number
) {
  for (let col = fromCol; col <= toCol; col += 1) {
    paint(sheet, row, col, col === fromCol ? "合计" : "", {
      bold: true,
      fill: TOTAL_FILL
    });
  }
  if (toCol > fromCol) {
    sheet.mergeCells(row, fromCol, row, toCol);
  }
  sheet.getCell(row, fromCol).alignment = {
    horizontal: "center",
    vertical: "middle"
  };
}

export function buildEnergyStatisticsWorkbook(input: EnergyWorkbookInput) {
  const workbook = new Workbook();
  workbook.creator = "能耗管理平台";
  workbook.created = new Date();

  const meta = `制表日期：${input.generatedAt}    统计月份：${input.monthLabel}    统计年份：${input.yearLabel}`;
  writeTotalsSheet(workbook, input, meta);
  writeDaysSheet(workbook, input, meta);
  return workbook;
}

function writeTotalsSheet(
  workbook: Workbook,
  input: EnergyWorkbookInput,
  meta: string
) {
  const sheet = workbook.addWorksheet("月年合计", {
    properties: { defaultRowHeight: 20 }
  });
  sheet.columns = [
    { width: 8 },
    { width: 22 },
    { width: 24 },
    { width: 22 },
    { width: 28 },
    { width: 14 },
    { width: 16 },
    { width: 12 },
    { width: 16 }
  ];
  writeBanner(sheet, TOTAL_HEADERS.length, "能耗管理平台电表用电统计", meta);
  writeHeader(sheet, TOTAL_HEADERS);

  input.totals.forEach((row, index) => {
    const excelRow = 4 + index;
    sheet.getRow(excelRow).height = 20;
    const values: Array<string | number> = [
      index + 1,
      row.meterNo || "-",
      row.collectorName || "-",
      row.collectorNo || "-",
      row.address || "-",
      row.monthLabel,
      roundKwh(row.monthKwh),
      row.yearLabel,
      roundKwh(row.yearKwh)
    ];
    values.forEach((value, col) => {
      paint(sheet, excelRow, col + 1, value, {
        numFmt: col === 6 || col === 8 ? "0.00" : undefined
      });
    });
  });

  const totalRow = 4 + input.totals.length;
  sheet.getRow(totalRow).height = 22;
  writeTotalLabel(sheet, totalRow, 1, 6);
  paint(sheet, totalRow, 7, roundKwh(sum(input.totals.map(row => row.monthKwh))), {
    bold: true,
    fill: TOTAL_FILL,
    numFmt: "0.00"
  });
  paint(sheet, totalRow, 8, input.yearLabel, { bold: true, fill: TOTAL_FILL });
  paint(sheet, totalRow, 9, roundKwh(sum(input.totals.map(row => row.yearKwh))), {
    bold: true,
    fill: TOTAL_FILL,
    numFmt: "0.00"
  });
}

function writeDaysSheet(
  workbook: Workbook,
  input: EnergyWorkbookInput,
  meta: string
) {
  const sheet = workbook.addWorksheet("日明细", {
    properties: { defaultRowHeight: 20 }
  });
  sheet.columns = [
    { width: 8 },
    { width: 22 },
    { width: 24 },
    { width: 28 },
    { width: 14 },
    { width: 16 }
  ];
  writeBanner(sheet, DAY_HEADERS.length, "能耗管理平台电表日用电", meta);
  writeHeader(sheet, DAY_HEADERS);

  input.days.forEach((row, index) => {
    const excelRow = 4 + index;
    sheet.getRow(excelRow).height = 20;
    const values: Array<string | number> = [
      index + 1,
      row.meterNo || "-",
      row.collectorName || "-",
      row.address || "-",
      row.date,
      roundKwh(row.dayKwh)
    ];
    values.forEach((value, col) => {
      paint(sheet, excelRow, col + 1, value, {
        numFmt: col === 5 ? "0.00" : undefined
      });
    });
  });

  const totalRow = 4 + input.days.length;
  sheet.getRow(totalRow).height = 22;
  writeTotalLabel(sheet, totalRow, 1, 5);
  paint(sheet, totalRow, 6, roundKwh(sum(input.days.map(row => row.dayKwh))), {
    bold: true,
    fill: TOTAL_FILL,
    numFmt: "0.00"
  });
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + (Number(value) || 0), 0);
}

export async function downloadEnergyStatisticsWorkbook(
  fileName: string,
  input: EnergyWorkbookInput
) {
  const workbook = buildEnergyStatisticsWorkbook(input);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
