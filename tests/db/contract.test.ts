// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Keeps the frontend adapter and the SQL honest with each other. Every `rpc(client, 'name', { p_x: … })`
 * call in src/services/supabase must name a real function, use only parameters it declares, supply every
 * parameter that has no default, and the function must be executable by signed-in members.
 */

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, root)), 'utf8');

const migrations = readdirSync(fileURLToPath(new URL('supabase/migrations/', root)))
  .filter((file) => file.endsWith('.sql'))
  .sort()
  .map((file) => read(`supabase/migrations/${file}`))
  .join('\n');

interface Signature {
  params: Array<{ name: string; required: boolean }>;
}

function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of text) {
    if (char === '(' || char === '[') depth += 1;
    if (char === ')' || char === ']') depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current);
  return parts;
}

function sqlFunctions(): Map<string, Signature> {
  const found = new Map<string, Signature>();
  const pattern = /create or replace function public\.(\w+)\(([\s\S]*?)\)\s*(?:returns|language)/gi;
  for (const match of migrations.matchAll(pattern)) {
    const [, name, rawParams] = match;
    const params = splitTopLevel(rawParams!)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => ({ name: part.split(/\s+/)[0]!, required: !/\sdefault\s/i.test(part) }));
    found.set(name!, { params });
  }
  return found;
}

/** Keys at the top level of the `{ … }` literal that starts at `open`. */
function topLevelKeys(source: string, open: number): string[] {
  const keys: string[] = [];
  let depth = 0;
  let token = '';
  for (let i = open; i < source.length; i += 1) {
    const char = source[i]!;
    if (char === '{' || char === '(' || char === '[') depth += 1;
    else if (char === '}' || char === ')' || char === ']') {
      depth -= 1;
      if (depth === 0) break;
    }
    if (depth === 1) {
      token += char;
      const key = /(?:^|[,{\s])(p_[a-z_]+)\s*:\s*$/.exec(token);
      if (key) {
        keys.push(key[1]!);
        token = '';
      }
    }
  }
  return keys;
}

function adapterCalls(): Array<{ file: string; fn: string; keys: string[] }> {
  const dir = fileURLToPath(new URL('src/services/supabase/', root));
  const calls: Array<{ file: string; fn: string; keys: string[] }> = [];
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))) {
    const source = readFileSync(`${dir}${file}`, 'utf8');
    for (const match of source.matchAll(/rpc(?:<[^()]*>)?\(\s*(?:client|ctx\.client)\s*,\s*'(\w+)'\s*(,\s*\{)?/g)) {
      const brace = match[2] ? match.index! + match[0].lastIndexOf('{') : -1;
      calls.push({ file, fn: match[1]!, keys: brace >= 0 ? topLevelKeys(source, brace) : [] });
    }
  }
  return calls;
}

/** Everything after the blanket REVOKE in the functions migration: the complete list of callable functions. */
// The final grant list (a later migration restates it after adding new functions).
const grantSection = () => migrations.slice(migrations.lastIndexOf('revoke execute on all functions in schema public'));

describe('frontend ↔ database contract', () => {
  const functions = sqlFunctions();
  const calls = adapterCalls();

  it('finds the adapter calls and the SQL functions it checks', () => {
    expect(functions.size).toBeGreaterThan(20);
    expect(calls.length).toBeGreaterThan(15);
  });

  it.each(calls.map((call) => [`${call.fn} (${call.file})`, call] as const))('%s matches its SQL signature', (_label, call) => {
    const signature = functions.get(call.fn);
    expect(signature, `no SQL function public.${call.fn}`).toBeDefined();
    const declared = signature!.params.map((param) => param.name);
    for (const key of call.keys) expect(declared, `${call.fn} has no parameter ${key}`).toContain(key);
    for (const param of signature!.params.filter((p) => p.required)) {
      expect(call.keys, `${call.fn} requires ${param.name}`).toContain(param.name);
    }
  });

  it('only calls functions that signed-in members may execute', () => {
    const grants = grantSection();
    for (const call of calls) {
      expect(grants, `public.${call.fn} is not granted to authenticated`).toMatch(new RegExp(`public\\.${call.fn}\\(`));
    }
  });

  it('keeps internal helpers out of the grant list', () => {
    const grants = grantSection();
    for (const name of functions.keys()) {
      if (name.startsWith('_') || name === 'run_maintenance') expect(grants, name).not.toMatch(new RegExp(`public\\.${name}\\(`));
    }
  });
});
