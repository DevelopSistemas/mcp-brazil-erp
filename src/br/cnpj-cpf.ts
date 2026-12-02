/**
 * CNPJ (company id) and CPF (person id) check digits.
 *
 * CNPJ supports the alphanumeric format introduced by Receita Federal (IN RFB 2.229/2024):
 * the first 12 positions may be 0-9 or A-Z, the last 2 (check digits) are always numeric.
 * Each character's value is its ASCII code minus 48, so digits keep their usual value
 * and "A" = 17. For all-numeric CNPJs this is the classic mod-11 algorithm.
 */

export interface DocumentValidation {
  valid: boolean;
  normalized: string | null;
  formatted: string | null;
  reason?: string;
}

const mod11Digit = (values: number[], weights: number[]): number => {
  const sum = values.reduce((acc, v, i) => acc + v * weights[i]!, 0);
  const r = sum % 11;
  return r < 2 ? 0 : 11 - r;
};

const CNPJ_W1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const CNPJ_W2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

export function normalizeCnpj(input: string): string {
  return input.toUpperCase().replace(/[.\-/\s]/g, "");
}

export function cnpjCheckDigits(base12: string): string {
  const values = [...base12].map((ch) => ch.charCodeAt(0) - 48);
  const d1 = mod11Digit(values, CNPJ_W1);
  const d2 = mod11Digit([...values, d1], CNPJ_W2);
  return `${d1}${d2}`;
}

export function formatCnpj(cnpj14: string): string {
  return `${cnpj14.slice(0, 2)}.${cnpj14.slice(2, 5)}.${cnpj14.slice(5, 8)}/${cnpj14.slice(8, 12)}-${cnpj14.slice(12)}`;
}

export function validateCnpj(input: string): DocumentValidation {
  const n = normalizeCnpj(input);
  const fail = (reason: string): DocumentValidation => ({ valid: false, normalized: null, formatted: null, reason });
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(n)) {
    return fail("CNPJ must have 14 characters: 12 letters/digits followed by 2 numeric check digits");
  }
  if (/^(\d)\1{13}$/.test(n)) return fail("repeated-digit CNPJs are not valid");
  if (cnpjCheckDigits(n.slice(0, 12)) !== n.slice(12)) return fail("check digits do not match");
  return { valid: true, normalized: n, formatted: formatCnpj(n) };
}

export function cpfCheckDigits(base9: string): string {
  const values = [...base9].map(Number);
  const d1 = mod11Digit(values, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = mod11Digit([...values, d1], [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${d1}${d2}`;
}

export function validateCpf(input: string): DocumentValidation {
  const n = input.replace(/[.\-\s]/g, "");
  const fail = (reason: string): DocumentValidation => ({ valid: false, normalized: null, formatted: null, reason });
  if (!/^\d{11}$/.test(n)) return fail("CPF must have 11 digits");
  if (/^(\d)\1{10}$/.test(n)) return fail("repeated-digit CPFs are not valid");
  if (cpfCheckDigits(n.slice(0, 9)) !== n.slice(9)) return fail("check digits do not match");
  return {
    valid: true,
    normalized: n,
    formatted: `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6, 9)}-${n.slice(9)}`,
  };
}
