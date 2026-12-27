import { z } from 'zod';

type Json = Record<string, unknown>;
const KEEP = new Set(['type', 'properties', 'required', 'items', 'enum', 'const', 'anyOf', 'description', 'additionalProperties']);

/**
 * Converts a Zod schema to the part of JSON Schema that both providers accept in strict mode:
 * every object closed, every property required, no length or range keywords, no references.
 * Limits dropped here are still enforced, because every reply is parsed with the original Zod schema.
 */
export function toStrictJsonSchema(schema: z.ZodType): Json {
  return clean(z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'input', reused: 'inline' }) as Json, '$');
}
function clean(node: Json, path: string): Json {
  if (node.$ref || node.allOf || node.not) throw new Error(`Schema at ${path} uses a feature that is not supported by both AI providers`);
  const out: Json = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === 'oneOf') out.anyOf = (v as Json[]).map((n, i) => clean(n, `${path}|${i}`));
    else if (!KEEP.has(k)) continue;
    else if (k === 'anyOf') out.anyOf = (v as Json[]).map((n, i) => clean(n, `${path}|${i}`));
    else if (k === 'items') out.items = clean(v as Json, `${path}[]`);
    else if (k === 'properties') out.properties = Object.fromEntries(Object.entries(v as Json).map(([p, n]) => [p, clean(n as Json, `${path}.${p}`)]));
    else out[k] = v;
  }
  if (out.type === 'object') {
    if (!out.properties || !Object.keys(out.properties as Json).length) throw new Error(`Schema at ${path} must list its keys`);
    out.additionalProperties = false;
    out.required = Object.keys(out.properties as Json);
  }
  return out;
}
