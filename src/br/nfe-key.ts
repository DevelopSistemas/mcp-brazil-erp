/**
 * NF-e / NFC-e access key ("chave de acesso"), 44 positions:
 *   cUF(2) AAMM(4) CNPJ/CPF(14) mod(2) serie(3) nNF(9) tpEmis(1) cNF(8) cDV(1)
 * The check digit is modulo 11 with weights 2..9 from the right (remainder 0 or 1 gives 0).
 * The issuer field may hold an alphanumeric CNPJ; characters are valued as ASCII - 48,
 * which leaves all-numeric keys unchanged.
 */

export interface NfeKeyInfo {
  valid: boolean;
  errors: string[];
  key: string;
  uf_code: string;
  uf: string | null;
  year_month: string; // YYYY-MM
  issuer_document: string;
  model: string;
  model_name: string;
  series: number;
  number: number;
  emission_type: string;
  emission_type_name: string;
  random_code: string;
  check_digit: string;
}

const UF: Record<string, string> = {
  "11": "RO", "12": "AC", "13": "AM", "14": "RR", "15": "PA", "16": "AP", "17": "TO",
  "21": "MA", "22": "PI", "23": "CE", "24": "RN", "25": "PB", "26": "PE", "27": "AL", "28": "SE", "29": "BA",
  "31": "MG", "32": "ES", "33": "RJ", "35": "SP", "41": "PR", "42": "SC", "43": "RS",
  "50": "MS", "51": "MT", "52": "GO", "53": "DF",
};

const MODELS: Record<string, string> = { "55": "NF-e", "65": "NFC-e", "57": "CT-e", "58": "MDF-e", "67": "CT-e OS" };

const EMISSION: Record<string, string> = {
  "1": "normal",
  "2": "contingency FS-IA",
  "3": "contingency SCAN (legacy)",
  "4": "contingency EPEC",
  "5": "contingency FS-DA",
  "6": "contingency SVC-AN",
  "7": "contingency SVC-RS",
  "9": "offline contingency (NFC-e)",
};

export function nfeCheckDigit(first43: string): number {
  const sum = [...first43]
    .reverse()
    .reduce((acc, ch, i) => acc + (ch.charCodeAt(0) - 48) * ((i % 8) + 2), 0);
  const r = sum % 11;
  return r < 2 ? 0 : 11 - r;
}

export function parseNfeKey(input: string): NfeKeyInfo {
  const key = input.toUpperCase().replace(/[\s.\-/]/g, "").replace(/^NFE/, "");
  if (!/^\d{6}[0-9A-Z]{12}\d{26}$/.test(key)) {
    throw new Error("An access key has 44 positions (digits; the issuer CNPJ part may be alphanumeric)");
  }
  const errors: string[] = [];
  const ufCode = key.slice(0, 2);
  const yy = key.slice(2, 4);
  const mm = key.slice(4, 6);
  const model = key.slice(20, 22);
  const tpEmis = key.slice(34, 35);
  const expected = nfeCheckDigit(key.slice(0, 43));

  if (!UF[ufCode]) errors.push(`unknown UF code ${ufCode}`);
  if (Number(mm) < 1 || Number(mm) > 12) errors.push(`invalid month ${mm}`);
  if (!MODELS[model]) errors.push(`unknown document model ${model}`);
  if (expected !== Number(key[43])) errors.push(`check digit is wrong (expected ${expected})`);

  return {
    valid: errors.length === 0,
    errors,
    key,
    uf_code: ufCode,
    uf: UF[ufCode] ?? null,
    year_month: `20${yy}-${mm}`,
    issuer_document: key.slice(6, 20),
    model,
    model_name: MODELS[model] ?? "unknown",
    series: Number(key.slice(22, 25)),
    number: Number(key.slice(25, 34)),
    emission_type: tpEmis,
    emission_type_name: EMISSION[tpEmis] ?? "unknown",
    random_code: key.slice(35, 43),
    check_digit: key[43]!,
  };
}
