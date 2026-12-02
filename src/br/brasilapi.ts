/**
 * Read-only lookups against BrasilAPI (https://brasilapi.com.br), a free public API.
 * No credentials. Every call has a timeout and maps failures to clear messages.
 */

export type FetchLike = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export class LookupError extends Error {
  constructor(
    message: string,
    readonly kind: "not_found" | "invalid_input" | "rate_limited" | "timeout" | "upstream" | "network",
  ) {
    super(message);
  }
}

export interface LookupOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  baseUrl?: string;
}

const DEFAULT_BASE = "https://brasilapi.com.br/api";

async function getJson(path: string, what: string, opts: LookupOptions = {}): Promise<unknown> {
  const fetchImpl = opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15000);
  try {
    const res = await fetchImpl(`${opts.baseUrl ?? DEFAULT_BASE}${path}`, {
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": "mcp-brazil-erp" },
    });
    if (res.ok) return await res.json();
    // BrasilAPI error bodies carry a `message` (e.g. when all CEP providers failed); keep it.
    const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
    const detail = typeof body?.message === "string" ? ` (BrasilAPI: ${body.message})` : "";
    if (res.status === 404) throw new LookupError(`${what} not found${detail}`, "not_found");
    if (res.status === 400) throw new LookupError(`${what}: invalid input rejected by BrasilAPI${detail}`, "invalid_input");
    if (res.status === 429) throw new LookupError("BrasilAPI rate limit reached; try again later", "rate_limited");
    throw new LookupError(`BrasilAPI returned HTTP ${res.status}${detail}`, "upstream");
  } catch (err) {
    if (err instanceof LookupError) throw err;
    if ((err as Error).name === "AbortError") {
      throw new LookupError(`BrasilAPI did not answer within ${opts.timeoutMs ?? 15000} ms`, "timeout");
    }
    throw new LookupError(`network error calling BrasilAPI: ${(err as Error).message}`, "network");
  } finally {
    clearTimeout(timer);
  }
}

/** Public registry data of a company. `cnpj14` must already be validated and normalized. */
export async function lookupCnpj(cnpj14: string, opts?: LookupOptions): Promise<Record<string, unknown>> {
  const data = (await getJson(`/cnpj/v1/${cnpj14}`, `CNPJ ${cnpj14}`, opts)) as Record<string, unknown>;
  // Return a compact, stable subset; the raw payload is large and its shape may change.
  const pick = (k: string) => data[k] ?? null;
  return {
    cnpj: pick("cnpj"),
    legal_name: pick("razao_social"),
    trade_name: pick("nome_fantasia"),
    status: pick("descricao_situacao_cadastral"),
    opened_on: pick("data_inicio_atividade"),
    main_activity: { code: pick("cnae_fiscal"), description: pick("cnae_fiscal_descricao") },
    legal_nature: pick("natureza_juridica"),
    size: pick("porte"),
    simples_nacional: pick("opcao_pelo_simples"),
    address: {
      street: pick("logradouro"),
      number: pick("numero"),
      complement: pick("complemento"),
      district: pick("bairro"),
      city: pick("municipio"),
      uf: pick("uf"),
      cep: pick("cep"),
    },
    source: "BrasilAPI /cnpj/v1 (public Receita Federal data)",
  };
}

export async function lookupCep(cep: string, opts?: LookupOptions): Promise<Record<string, unknown>> {
  const digits = cep.replace(/\D/g, "");
  if (!/^\d{8}$/.test(digits)) throw new LookupError("CEP must have 8 digits", "invalid_input");
  const data = (await getJson(`/cep/v2/${digits}`, `CEP ${digits}`, opts)) as Record<string, unknown>;
  return {
    cep: data.cep ?? digits,
    street: data.street ?? null,
    district: data.neighborhood ?? null,
    city: data.city ?? null,
    uf: data.state ?? null,
    source: "BrasilAPI /cep/v2",
  };
}
