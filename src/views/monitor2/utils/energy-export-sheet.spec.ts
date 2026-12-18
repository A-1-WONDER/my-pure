import { describe, expect, it } from "vitest";
import { Workbook } from "exceljs";
import { buildEnergyStatisticsWorkbook } from "./energy-export-sheet";

describe("buildEnergyStatisticsWorkbook", () => {
  it("bolds the title and header and borders every used cell", async () => {
    const built = buildEnergyStatisticsWorkbook({
      generatedAt: "2026-11-07 18:00:00",
      monthLabel: "2026-10",
      yearLabel: "2026",
      totals: [
        {
          meterNo: "302",
          collectorName: "生产二楼照明系统",
          collectorNo: "866042074656906",
          address: "生产二楼",
          monthLabel: "2026-10",
          monthKwh: 12.5,
          yearLabel: "2026",
          yearKwh: 80
        }
      ],
      days: [
        {
          meterNo: "302",
          collectorName: "生产二楼照明系统",
          address: "生产二楼",
          date: "2026-10-01",
          dayKwh: 1.25
        }
      ]
    });

    const loaded = new Workbook();
    await loaded.xlsx.load(await built.xlsx.writeBuffer());
    const sheet = loaded.getWorksheet("月年合计");
    expect(sheet).toBeTruthy();

    const title = sheet!.getCell("A1");
    expect(String(title.value)).toContain("能耗管理平台电表用电统计");
    expect(String(title.value)).not.toContain("厚泽");
    expect(title.font?.bold).toBe(true);
    expect(title.border?.top?.style).toBe("thin");
    expect(title.border?.bottom?.style).toBe("thin");
    expect(sheet!.getCell("I1").border?.right?.style).toBe("thin");
    expect(sheet!.getCell("A2").border?.left?.style).toBe("thin");

    const headerRow = sheet!.getRow(3);
    headerRow.eachCell(cell => {
      expect(cell.font?.bold).toBe(true);
      expect(cell.border?.top?.style).toBe("thin");
      expect(cell.border?.bottom?.style).toBe("thin");
      expect(cell.border?.left?.style).toBe("thin");
      expect(cell.border?.right?.style).toBe("thin");
    });

    const headers = headerRow.values as Array<string | undefined>;
    expect(headers.join(",")).not.toMatch(/尖时|峰时|谷时|剩余金额|厚泽/);

    const data = sheet!.getCell("B4");
    expect(data.value).toBe("302");
    expect(data.border?.left?.style).toBe("thin");
    expect(data.border?.right?.style).toBe("thin");

    expect(sheet!.getCell("A5").value).toBe("合计");
    expect(sheet!.getCell("A5").font?.bold).toBe(true);
    expect(sheet!.getCell("G5").value).toBe(12.5);

    const daySheet = loaded.getWorksheet("日明细");
    expect(daySheet!.getCell("A1").font?.bold).toBe(true);
    expect(daySheet!.getCell("F3").value).toBe("日用电量(kWh)");
    expect(daySheet!.getCell("F3").border?.top?.style).toBe("thin");
    expect(daySheet!.getCell("F4").border?.bottom?.style).toBe("thin");
  });
});
