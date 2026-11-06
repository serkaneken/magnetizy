import { describe, expect, it } from "vitest";
import {
  analyzeCustomers,
  detectColumns,
  parseCellDate,
  parseCsv,
  profileForSector,
  whatsappNumber,
  type Cell,
} from "../src/growth/sleeping";

const NOW = new Date("2026-11-03T09:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

describe("detectColumns", () => {
  it("recognises the headers different systems use", () => {
    expect(
      detectColumns([
        "Müşteri No",
        "Adı Soyadı",
        "GSM",
        "Son İşlem Tarihi",
        "Toplam Tutar",
        "İşlem Sayısı",
        "Doğum Tarihi",
      ]),
    ).toEqual({ name: 1, phone: 2, lastVisit: 3, spend: 4, visits: 5, birthday: 6, petName: null });
    expect(detectColumns(["Hasta Sahibi", "Hayvan Adı", "Telefon", "Son Ziyaret"])).toMatchObject({
      name: 0,
      petName: 1,
      phone: 2,
      lastVisit: 3,
    });
    // A birth date is never mistaken for the last visit
    expect(detectColumns(["Ad", "Doğum Tarihi", "Tarih"])).toMatchObject({ birthday: 1, lastVisit: 2 });
  });
});

describe("parseCellDate", () => {
  it("reads Excel serials, Turkish and ISO dates, and rejects the rest", () => {
    expect(parseCellDate(45728)?.toISOString().slice(0, 10)).toBe("2025-03-12");
    expect(parseCellDate("12.03.2025")?.toISOString().slice(0, 10)).toBe("2025-03-12");
    expect(parseCellDate("12/03/2025 14:30")?.toISOString().slice(0, 10)).toBe("2025-03-12");
    expect(parseCellDate("2025-03-12")?.toISOString().slice(0, 10)).toBe("2025-03-12");
    expect(parseCellDate("31.02.2025")).toBeNull();
    expect(parseCellDate("geçen ay")).toBeNull();
    expect(parseCellDate(12)).toBeNull();
  });
});

describe("analyzeCustomers", () => {
  const map = detectColumns(["Ad", "Telefon", "Son Ziyaret", "Toplam Harcama", "Ziyaret Sayısı"]);
  const rows: Cell[][] = [
    ["Ayşe", "0532 111 22 33", daysAgo(10), "3.500", 10], // active
    ["Elif", "0532 222 33 44", daysAgo(60), "9.000", 20], // sleeping, big spender
    ["Can", "0532 333 44 55", daysAgo(90), "1.200", 4], // sleeping
    ["Deniz", "0532 444 55 66", daysAgo(200), "800", 2], // lost
    ["Mert", "0532 555 66 77", "bilinmiyor", "500", 1], // no readable date
    ["", "", daysAgo(70), "", ""], // empty row
  ];

  it("splits active, sleeping and lost by the sector's rhythm and values the sleeping ones", () => {
    const report = analyzeCustomers(rows, map, { now: NOW, profile: "beauty" });
    expect(report).toMatchObject({ customers: 5, dated: 4, active: 1, sleeping: 2, lost: 1 });
    // 15.000 TL over 37 visits ≈ 405,41 TL per visit; two sleeping customers coming back once
    expect(report.averageTicketMinor).toBe(40541);
    expect(report.averageTicketSource).toBe("list");
    expect(report.sleepingValueMinor).toBe(2 * 40541);
    expect(report.top.map((c) => [c.name, c.daysAway, c.phoneHint])).toEqual([
      ["Elif", 60, "•••• 3344"],
      ["Can", 90, "•••• 4455"],
    ]);
  });

  it("uses the owner's own average when the list has no amounts, and other sector rhythms", () => {
    const plain = detectColumns(["Ad", "Son Ziyaret"]);
    const report = analyzeCustomers(
      [
        ["Ayşe", daysAgo(30)],
        ["Elif", daysAgo(200)],
      ],
      plain,
      {
        now: NOW,
        profile: "vet",
        averageTicketMinor: 75000,
      },
    );
    // For a vet 30 days is normal and 200 days is sleeping, not lost
    expect(report).toMatchObject({
      active: 1,
      sleeping: 1,
      lost: 0,
      sleepingValueMinor: 75000,
      averageTicketSource: "entered",
    });
    expect(analyzeCustomers([["Ayşe", daysAgo(30)]], plain, { now: NOW, profile: "gym" })).toMatchObject({
      sleeping: 1,
    });
  });

  it("counts calendar days where the report is read, also just after midnight", () => {
    // 00:30 on 6 May local time; in Türkiye that is still 5 May in UTC
    const now = new Date(2026, 4, 6, 0, 30);
    const report = analyzeCustomers(
      [
        ["Ayşe", "06.05.2026"],
        ["Elif", "06.05.2025"],
      ],
      detectColumns(["Ad", "Son Ziyaret"]),
      { now, profile: "beauty" },
    );
    // A visit today is today, not in the future
    expect(report.dated).toBe(2);
    expect(report.lost).toBe(1);
    expect(report.active).toBe(1);
    expect(
      analyzeCustomers([["Elif", "06.02.2026"]], detectColumns(["Ad", "Son Ziyaret"]), {
        now,
        profile: "beauty",
      }).top[0]?.daysAway,
    ).toBe(89);
  });

  it("counts birthdays in the next 30 days, across the new year too", () => {
    const withBirthday = detectColumns(["Ad", "Doğum Tarihi"]);
    const report = analyzeCustomers(
      [
        ["Ayşe", "15.11.1990"],
        ["Elif", "20.05.1985"],
        ["Can", "01.12.2000"],
      ],
      withBirthday,
      { now: NOW, profile: "restaurant" },
    );
    expect(report.birthdaysNext30Days).toBe(2);
    expect(
      analyzeCustomers([["Deniz", "02.01.1999"]], withBirthday, {
        now: new Date("2026-12-20T09:00:00Z"),
        profile: "restaurant",
      }).birthdaysNext30Days,
    ).toBe(1);
  });
});

describe("whatsappNumber", () => {
  it("turns the ways Turkish lists write a mobile number into one WhatsApp number", () => {
    expect(whatsappNumber("05321112233")).toBe("905321112233");
    expect(whatsappNumber("5321112233")).toBe("905321112233");
    expect(whatsappNumber("905321112233")).toBe("905321112233");
    expect(whatsappNumber("4915112345678")).toBe("4915112345678");
    expect(whatsappNumber("1234")).toBeNull();
    expect(whatsappNumber("")).toBeNull();
  });
});

describe("parseCsv", () => {
  it("reads Turkish Excel's semicolon CSV with quotes and a BOM", () => {
    expect(parseCsv('\uFEFFAd;Not\r\n"Yılmaz; Ayşe";"dedi ki ""merhaba"""\r\n\r\nCan;\n')).toEqual([
      ["Ad", "Not"],
      ["Yılmaz; Ayşe", 'dedi ki "merhaba"'],
      ["Can", ""],
    ]);
    expect(parseCsv("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("profileForSector", () => {
  it("picks the sector's rhythm from its name", () => {
    expect(profileForSector("Veteriner")).toBe("vet");
    expect(profileForSector("Spor salonu")).toBe("gym");
    expect(profileForSector("Kafe / restoran zinciri")).toBe("restaurant");
    expect(profileForSector("Diş / estetik kliniği")).toBe("clinic");
    expect(profileForSector("Kuaför / berber")).toBe("beauty");
    expect(profileForSector(null)).toBe("other");
  });
});
