import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Vercel-Projekte, deren Framework-Preset nicht "Next.js" ist, buendeln die
 * Middleware mit dem allgemeinen Routing-Middleware-Builder. Der loest
 * tsconfig-Pfadaliase wie "@/..." nicht auf; das Deployment bricht dann mit
 * "The Edge Function "middleware" is referencing unsupported modules" ab.
 * Die Middleware und alle von ihr relativ eingebundenen Dateien duerfen daher
 * nur relative Importe und gepruefte, edge-faehige Pakete verwenden.
 */

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const EDGE_PACKAGES = new Set(['next/server', '@supabase/ssr']);
const SPECIFIER =
  /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)/g;

function resolveRelative(fromFile: string, spec: string): string {
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')];
  const hit = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
  if (!hit) throw new Error(`Import ${spec} aus ${path.relative(REPO_ROOT, fromFile)} nicht gefunden`);
  return hit;
}

function walk(entry: string) {
  const files: string[] = [];
  const aliasImports: string[] = [];
  const packages = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift()!;
    if (files.includes(file)) continue;
    files.push(file);
    const source = fs.readFileSync(file, 'utf8');
    for (const m of source.matchAll(SPECIFIER)) {
      const spec = m[1] || m[2] || m[3] || m[4];
      if (spec.startsWith('@/')) aliasImports.push(`${path.relative(REPO_ROOT, file)} -> ${spec}`);
      else if (spec.startsWith('.')) queue.push(resolveRelative(file, spec));
      else packages.add(spec);
    }
  }
  return { files: files.map((f) => path.relative(REPO_ROOT, f)), aliasImports, packages: [...packages] };
}

describe('Middleware ist ohne Next.js-Preset buendelbar', () => {
  const result = walk(path.join(REPO_ROOT, 'middleware.ts'));

  it('bindet die oeffentlichen Pfade relativ ein', () => {
    expect(result.files).toContain(path.join('lib', 'security', 'public-paths.ts'));
  });

  it('verwendet keine "@/"-Pfadaliase (auch nicht indirekt)', () => {
    expect(result.aliasImports).toEqual([]);
  });

  it('nutzt nur gepruefte, edge-faehige Pakete', () => {
    expect(result.packages.filter((p) => !EDGE_PACKAGES.has(p))).toEqual([]);
  });
});
