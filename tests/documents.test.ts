import { describe, expect, it } from "vitest";
import { cnpjCheckDigits, validateCnpj, validateCpf } from "../src/br/cnpj-cpf.js";
import { nfeCheckDigit, parseNfeKey } from "../src/br/nfe-key.js";

// Examples are textbook test numbers or values whose check digits are computed here.
// No real person's CPF is used.

describe("CNPJ", () => {
  it("accepts the classic test CNPJ in any mask", () => {
    for (const input of ["11.222.333/0001-81", "11222333000181", " 11 222 333 0001 81 "]) {
      expect(validateCnpj(input)).toEqual({ valid: true, normalized: "11222333000181", formatted: "11.222.333/0001-81" });
    }
  });

  it("accepts the alphanumeric example published by Receita Federal", () => {
    expect(validateCnpj("12.ABC.345/01DE-35")).toMatchObject({ valid: true, normalized: "12ABC34501DE35" });
    expect(validateCnpj("12abc34501de35").valid).toBe(true);
  });

  it("rejects wrong check digits, repeated digits, letters in the check digits and bad length", () => {
    expect(validateCnpj("11.222.333/0001-82").reason).toMatch(/check digits/);
    expect(validateCnpj("00.000.000/0000-00").reason).toMatch(/repeated/);
    expect(validateCnpj("12ABC34501DE3A").valid).toBe(false);
    expect(validateCnpj("1122233300018").valid).toBe(false);
  });

  it("computes check digits for generated bases", () => {
    const base = "987654320001";
    expect(validateCnpj(base + cnpjCheckDigits(base)).valid).toBe(true);
  });
});

describe("CPF", () => {
  it("accepts the classic test CPF", () => {
    expect(validateCpf("111.444.777-35")).toEqual({ valid: true, normalized: "11144477735", formatted: "111.444.777-35" });
  });
  it("rejects wrong digits, repeated digits and bad length", () => {
    expect(validateCpf("111.444.777-36").valid).toBe(false);
    expect(validateCpf("111.111.111-11").reason).toMatch(/repeated/);
    expect(validateCpf("1234").valid).toBe(false);
  });
});

describe("NF-e access key", () => {
  // UF 35 (SP), Nov/2026, test CNPJ, model 55, series 1, number 123, normal emission.
  const first43 = "35" + "2611" + "11222333000181" + "55" + "001" + "000000123" + "1" + "12345678";
  const key = first43 + nfeCheckDigit(first43);

  it("decodes every field of a valid key", () => {
    expect(parseNfeKey(key.replace(/(\d{4})/g, "$1 "))).toMatchObject({
      valid: true,
      uf: "SP",
      year_month: "2026-11",
      issuer_document: "11222333000181",
      model_name: "NF-e",
      series: 1,
      number: 123,
      emission_type_name: "normal",
      random_code: "12345678",
    });
  });

  it("flags a wrong check digit and impossible fields", () => {
    const wrongDv = first43 + ((nfeCheckDigit(first43) + 1) % 10);
    expect(parseNfeKey(wrongDv).errors[0]).toMatch(/check digit/);
    const badUfAndMonth = "99" + "2613" + first43.slice(6);
    const info = parseNfeKey(badUfAndMonth + nfeCheckDigit(badUfAndMonth));
    expect(info.valid).toBe(false);
    expect(info.errors.join(" ")).toMatch(/UF.*month/);
  });

  it("rejects input that is not 44 positions", () => {
    expect(() => parseNfeKey("123")).toThrow(/44 positions/);
  });
});
