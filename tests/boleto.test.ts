import { describe, expect, it } from "vitest";
import {
  arrecadacaoMod11,
  bankBarcodeToLine,
  bankGeneralDigit,
  dueDateFromFactor,
  mod10,
  parseBoleto,
} from "../src/br/boleto.js";

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

/** Builds a valid bank barcode: bank 001, BRL, given factor/amount, synthetic free field. */
function bankBarcode(factor: string, amount10: string): string {
  const rest = factor + amount10 + "1234567890123456789012345";
  return "0019" + bankGeneralDigit("0019" + rest) + rest;
}

/** Builds a valid 48-digit arrecadação line from its 44-digit barcode. */
function arrecadacaoLine(segment: string, valueId: string, amount11: string): string {
  const tail = amount11 + "00001234567890123456789012345";
  const dvFn = valueId === "6" || valueId === "7" ? mod10 : arrecadacaoMod11;
  const barcode = "8" + segment + valueId + dvFn("8" + segment + valueId + tail) + tail;
  return [0, 1, 2, 3].map((i) => barcode.slice(i * 11, i * 11 + 11)).map((b) => b + dvFn(b)).join("");
}

describe("check digit primitives", () => {
  it("mod10 matches a hand-computed value", () => {
    // 9,8,7,6,5,4,3,2,1 x 2,1,2,1... => 9+8+5+6+1+4+6+2+2 = 43 => 7
    expect(mod10("123456789")).toBe(7);
  });
});

describe("due-date factor (2025 reset)", () => {
  it("maps factors in the original cycle", () => {
    expect(dueDateFromFactor(1000, at("2000-07-01"))).toBe("2000-07-03");
    expect(dueDateFromFactor(9999, at("2025-02-20"))).toBe("2025-02-21");
  });
  it("maps factors after the reset on 2025-02-22", () => {
    expect(dueDateFromFactor(1000, at("2026-12-02"))).toBe("2025-02-22");
    expect(dueDateFromFactor(1100, at("2025-05-01"))).toBe("2025-06-02");
    expect(dueDateFromFactor(1100, at("2000-09-01"))).toBe("2000-10-11");
  });
  it("factor 0 means no due date", () => {
    expect(dueDateFromFactor(0)).toBeNull();
  });
});

describe("bank boleto (47 digits)", () => {
  const barcode = bankBarcode("1100", "0000012345");
  const line = bankBarcodeToLine(barcode);

  it("decodes bank, amount, due date and rebuilds the barcode", () => {
    expect(line).toHaveLength(47);
    expect(parseBoleto(line, at("2025-05-01"))).toMatchObject({
      type: "bank",
      valid: true,
      errors: [],
      barcode,
      bank_code: "001",
      currency_code: "9",
      due_factor: 1100,
      due_date: "2025-06-02",
      amount: 123.45,
    });
  });

  it("ignores formatting characters", () => {
    const masked = `${line.slice(0, 5)}.${line.slice(5, 10)} ${line.slice(10, 21)} ${line.slice(21, 32)} ${line[32]} ${line.slice(33)}`;
    expect(parseBoleto(masked).valid).toBe(true);
  });

  it("detects a mistyped digit in a field and in the amount", () => {
    const typo = line.slice(0, 12) + ((Number(line[12]) + 1) % 10) + line.slice(13);
    expect(parseBoleto(typo).errors.join(" ")).toMatch(/field 2/);
    const amountTypo = line.slice(0, 46) + ((Number(line[46]) + 1) % 10);
    expect(parseBoleto(amountTypo).errors.join(" ")).toMatch(/general check digit/);
  });
});

describe("arrecadação (48 digits)", () => {
  it("decodes a modulo-10 slip (value id 6)", () => {
    expect(parseBoleto(arrecadacaoLine("3", "6", "00000012345"))).toMatchObject({
      type: "arrecadacao",
      valid: true,
      segment: "electricity and gas",
      value_kind: "effective",
      amount: 123.45,
      due_date: null,
    });
  });

  it("decodes a modulo-11 slip (value id 8) and catches a typo", () => {
    const line = arrecadacaoLine("2", "8", "00000098765");
    expect(parseBoleto(line)).toMatchObject({ valid: true, amount: 987.65, segment: "water and sanitation" });
    const typo = line.slice(0, 5) + ((Number(line[5]) + 1) % 10) + line.slice(6);
    expect(parseBoleto(typo).valid).toBe(false);
  });

  it("rejects lengths that are neither layout", () => {
    expect(() => parseBoleto("12345")).toThrow(/47-digit/);
  });
});
