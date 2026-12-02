/**
 * Boleto "linha digitável" decoder (FEBRABAN layouts).
 *  - 47 digits: bank boleto (cobrança). Bank code, currency, due-date factor, amount.
 *  - 48 digits, starting with 8: utility/tax slip (arrecadação/convênio). Segment, amount.
 *
 * Due-date factor: number of days since 1997-10-07. It reached 9999 on 2025-02-21 and
 * restarted at 1000 on 2025-02-22, so one factor maps to two dates ~27 years apart.
 * The decoder picks the candidate closest to a reference date (default: today).
 */

export interface BoletoInfo {
  type: "bank" | "arrecadacao";
  valid: boolean;
  errors: string[];
  barcode: string;
  amount: number | null; // BRL
  bank_code?: string;
  currency_code?: string;
  due_date?: string | null; // YYYY-MM-DD, null when the slip has no due date
  due_factor?: number;
  segment?: string;
  value_kind?: "effective" | "reference";
}

const digitsOnly = (s: string) => s.replace(/\D/g, "");

/** FEBRABAN modulo 10: weights 2,1,2,1... from the right, products' digits summed. */
export function mod10(num: string): number {
  let sum = 0;
  [...num].reverse().forEach((ch, i) => {
    const p = Number(ch) * (i % 2 === 0 ? 2 : 1);
    sum += p > 9 ? p - 9 : p;
  });
  return (10 - (sum % 10)) % 10;
}

/** Weighted sum with weights 2..9 cycling from the right. */
function mod11Sum(num: string): number {
  return [...num].reverse().reduce((acc, ch, i) => acc + Number(ch) * ((i % 8) + 2), 0);
}

/** General check digit of a bank barcode (computed without position 5). 0, 10 and 11 become 1. */
export function bankGeneralDigit(barcodeWithoutDv: string): number {
  const dv = 11 - (mod11Sum(barcodeWithoutDv) % 11);
  return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
}

/** Modulo 11 as used by arrecadação slips: remainder 0 or 1 gives 0. */
export function arrecadacaoMod11(num: string): number {
  const r = mod11Sum(num) % 11;
  return r < 2 ? 0 : 11 - r;
}

const DAY_MS = 86_400_000;
const OLD_BASE = Date.UTC(1997, 9, 7); // factor 0 / 1000 => 2000-07-03
const NEW_BASE = Date.UTC(2025, 1, 22); // factor 1000 after the 2025 reset

export function dueDateFromFactor(factor: number, reference = new Date()): string | null {
  if (factor === 0) return null;
  const candidates = [OLD_BASE + factor * DAY_MS];
  if (factor >= 1000) candidates.push(NEW_BASE + (factor - 1000) * DAY_MS);
  const ref = reference.getTime();
  const best = candidates.reduce((a, b) => (Math.abs(b - ref) < Math.abs(a - ref) ? b : a));
  return new Date(best).toISOString().slice(0, 10);
}

/** Builds the 47-digit line from a 44-digit bank barcode (used by tests and handy for callers). */
export function bankBarcodeToLine(barcode: string): string {
  const f1 = barcode.slice(0, 4) + barcode.slice(19, 24);
  const f2 = barcode.slice(24, 34);
  const f3 = barcode.slice(34, 44);
  return `${f1}${mod10(f1)}${f2}${mod10(f2)}${f3}${mod10(f3)}${barcode[4]}${barcode.slice(5, 19)}`;
}

const SEGMENTS: Record<string, string> = {
  "1": "city government (prefeitura)",
  "2": "water and sanitation",
  "3": "electricity and gas",
  "4": "telecommunications",
  "5": "government agencies",
  "6": "other companies (identified by CNPJ)",
  "7": "traffic fines",
  "9": "bank internal use",
};

function parseBank(line: string, reference: Date): BoletoInfo {
  const errors: string[] = [];
  const fields: [string, string, number][] = [
    [line.slice(0, 9), line[9]!, 1],
    [line.slice(10, 20), line[20]!, 2],
    [line.slice(21, 31), line[31]!, 3],
  ];
  for (const [body, dv, n] of fields) {
    if (mod10(body) !== Number(dv)) errors.push(`field ${n} check digit is wrong (expected ${mod10(body)})`);
  }
  const barcode = line.slice(0, 4) + line[32] + line.slice(33, 47) + line.slice(4, 9) + line.slice(10, 20) + line.slice(21, 31);
  const expectedDv = bankGeneralDigit(barcode.slice(0, 4) + barcode.slice(5));
  if (expectedDv !== Number(barcode[4])) errors.push(`general check digit is wrong (expected ${expectedDv})`);
  const factor = Number(line.slice(33, 37));
  return {
    type: "bank",
    valid: errors.length === 0,
    errors,
    barcode,
    bank_code: line.slice(0, 3),
    currency_code: line[3]!, // 9 = BRL
    due_factor: factor,
    due_date: dueDateFromFactor(factor, reference),
    amount: Number(line.slice(37, 47)) / 100,
  };
}

function parseArrecadacao(line: string): BoletoInfo {
  const errors: string[] = [];
  const valueId = line[2]!;
  if (!"6789".includes(valueId)) errors.push(`unknown value identifier ${valueId} (expected 6-9)`);
  const blockDv = valueId === "6" || valueId === "7" ? mod10 : arrecadacaoMod11;
  const blocks = [0, 1, 2, 3].map((i) => line.slice(i * 12, i * 12 + 12));
  blocks.forEach((b, i) => {
    if (blockDv(b.slice(0, 11)) !== Number(b[11])) errors.push(`block ${i + 1} check digit is wrong`);
  });
  const barcode = blocks.map((b) => b.slice(0, 11)).join("");
  const general = blockDv(barcode.slice(0, 3) + barcode.slice(4));
  if (general !== Number(barcode[3])) errors.push(`general check digit is wrong (expected ${general})`);
  return {
    type: "arrecadacao",
    valid: errors.length === 0,
    errors,
    barcode,
    segment: SEGMENTS[barcode[1]!] ?? `unknown (${barcode[1]})`,
    value_kind: valueId === "6" || valueId === "8" ? "effective" : "reference",
    amount: Number(barcode.slice(4, 15)) / 100,
    due_date: null, // not standardized for arrecadação; lives in the free field if at all
  };
}

export function parseBoleto(input: string, reference = new Date()): BoletoInfo {
  const line = digitsOnly(input);
  if (line.length === 47) return parseBank(line, reference);
  if (line.length === 48 && line.startsWith("8")) return parseArrecadacao(line);
  throw new Error(
    `Expected a 47-digit bank line or a 48-digit utility line starting with 8; got ${line.length} digits`,
  );
}
