import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { parseBoleto } from "./br/boleto.js";
import { LookupError, lookupCep, lookupCnpj, type LookupOptions } from "./br/brasilapi.js";
import { validateCnpj, validateCpf } from "./br/cnpj-cpf.js";
import { parseNfeKey } from "./br/nfe-key.js";

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });
const toolError = (message: string) => ({ content: [{ type: "text" as const, text: message }], isError: true });

/** Every tool is read-only and has no side effects; the annotations say so to the client. */
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

export function createServer(lookup: LookupOptions = {}): McpServer {
  const server = new McpServer({ name: "mcp-brazil-erp", version: "0.1.0" });

  server.registerTool(
    "validate_cnpj",
    {
      title: "Validate CNPJ",
      description: "Check a CNPJ's check digits and format it (accepts masked, digits-only and the new alphanumeric format). Offline.",
      inputSchema: { cnpj: z.string().min(1).max(32).describe("CNPJ, e.g. 11.222.333/0001-81") },
      annotations: { ...readOnly, openWorldHint: false },
    },
    async ({ cnpj }) => json(validateCnpj(cnpj)),
  );

  server.registerTool(
    "validate_cpf",
    {
      title: "Validate CPF",
      description: "Check a CPF's check digits and format it. Offline; does not query any registry.",
      inputSchema: { cpf: z.string().min(1).max(20).describe("CPF, masked or digits only") },
      annotations: { ...readOnly, openWorldHint: false },
    },
    async ({ cpf }) => json(validateCpf(cpf)),
  );

  server.registerTool(
    "lookup_cnpj",
    {
      title: "Look up CNPJ",
      description: "Public registry data of a company (legal name, status, main activity, address) via BrasilAPI.",
      inputSchema: { cnpj: z.string().min(1).max(32) },
      annotations: { ...readOnly, openWorldHint: true },
    },
    async ({ cnpj }) => {
      const v = validateCnpj(cnpj);
      if (!v.valid || !v.normalized) return toolError(`Invalid CNPJ: ${v.reason}`);
      try {
        return json(await lookupCnpj(v.normalized, lookup));
      } catch (err) {
        return toolError(err instanceof LookupError ? `${err.kind}: ${err.message}` : String(err));
      }
    },
  );

  server.registerTool(
    "parse_boleto",
    {
      title: "Parse boleto",
      description:
        "Decode a boleto linha digitável: 47 digits (bank) or 48 digits starting with 8 (utilities/taxes). Returns bank, amount, due date (handles the 2025 due-factor reset) and check-digit results.",
      inputSchema: {
        line: z.string().min(1).max(80).describe("Digits; spaces and dots are ignored"),
        reference_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Date used to pick between the two due-date cycles (default: today)"),
      },
      annotations: { ...readOnly, openWorldHint: false },
    },
    async ({ line, reference_date }) => {
      try {
        const ref = reference_date ? new Date(`${reference_date}T12:00:00Z`) : new Date();
        return json(parseBoleto(line, ref));
      } catch (err) {
        return toolError((err as Error).message);
      }
    },
  );

  server.registerTool(
    "parse_nfe_key",
    {
      title: "Parse NF-e access key",
      description: "Decode a 44-position NF-e/NFC-e access key: UF, year/month, issuer CNPJ, model, series, number, emission type, check digit.",
      inputSchema: { key: z.string().min(1).max(64) },
      annotations: { ...readOnly, openWorldHint: false },
    },
    async ({ key }) => {
      try {
        return json(parseNfeKey(key));
      } catch (err) {
        return toolError((err as Error).message);
      }
    },
  );

  server.registerTool(
    "lookup_cep",
    {
      title: "Look up CEP",
      description: "Address for a Brazilian postal code (CEP) via BrasilAPI.",
      inputSchema: { cep: z.string().min(1).max(12) },
      annotations: { ...readOnly, openWorldHint: true },
    },
    async ({ cep }) => {
      try {
        return json(await lookupCep(cep, lookup));
      } catch (err) {
        return toolError(err instanceof LookupError ? `${err.kind}: ${err.message}` : String(err));
      }
    },
  );

  return server;
}
