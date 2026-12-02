import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { lookupCep, LookupError, type FetchLike } from "../src/br/brasilapi.js";
import { createServer } from "../src/server.js";

/** Fake fetch: records the URL and answers with a canned status/body. No network in tests. */
function fakeFetch(status: number, body: unknown, calls: string[] = []): FetchLike {
  return async (url) => {
    calls.push(url);
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
}

async function connect(fetchImpl: FetchLike) {
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await createServer({ fetchImpl }).connect(serverT);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientT);
  return client;
}

const text = (r: unknown) => (r as { content: { text: string }[] }).content[0]!.text;

describe("MCP server over an in-memory transport", () => {
  it("lists the six tools, all marked read-only", async () => {
    const client = await connect(fakeFetch(200, {}));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["lookup_cep", "lookup_cnpj", "parse_boleto", "parse_nfe_key", "validate_cnpj", "validate_cpf"],
    );
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });

  it("validates a CNPJ through the protocol", async () => {
    const client = await connect(fakeFetch(200, {}));
    const res = await client.callTool({ name: "validate_cnpj", arguments: { cnpj: "11.222.333/0001-81" } });
    expect(JSON.parse(text(res))).toMatchObject({ valid: true });
  });

  it("lookup_cnpj validates locally before calling the network, then maps the payload", async () => {
    const calls: string[] = [];
    const client = await connect(
      fakeFetch(200, { cnpj: "11222333000181", razao_social: "EMPRESA FICTICIA LTDA", uf: "SP" }, calls),
    );
    const bad = await client.callTool({ name: "lookup_cnpj", arguments: { cnpj: "11.222.333/0001-00" } });
    expect(bad.isError).toBe(true);
    expect(calls).toHaveLength(0);

    const ok = await client.callTool({ name: "lookup_cnpj", arguments: { cnpj: "11.222.333/0001-81" } });
    expect(calls).toEqual(["https://brasilapi.com.br/api/cnpj/v1/11222333000181"]);
    expect(JSON.parse(text(ok))).toMatchObject({ legal_name: "EMPRESA FICTICIA LTDA", address: { uf: "SP" } });
  });

  it("turns upstream failures into tool errors with a clear kind", async () => {
    const client = await connect(fakeFetch(404, {}));
    const res = await client.callTool({ name: "lookup_cep", arguments: { cep: "01001-000" } });
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/^not_found/);
  });
});

describe("BrasilAPI client", () => {
  it("times out instead of hanging", async () => {
    const never: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    await expect(lookupCep("01001000", { fetchImpl: never, timeoutMs: 20 })).rejects.toMatchObject({ kind: "timeout" });
  });

  it("rejects a malformed CEP without calling the network", async () => {
    const calls: string[] = [];
    await expect(lookupCep("123", { fetchImpl: fakeFetch(200, {}, calls) })).rejects.toBeInstanceOf(LookupError);
    expect(calls).toHaveLength(0);
  });
});
