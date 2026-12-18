import path from 'node:path';
import { NextRequest } from 'next/server';

export const REPO_ROOT = path.resolve(__dirname, '..', '..');

export interface RouteResult {
  status: number;
  text: string;
  json: any;
  headers: Headers;
}

export interface CallOptions {
  url?: string;
  body?: unknown;
  rawBody?: string;
  headers?: Record<string, string>;
  params?: Record<string, string>;
}

/** Ruft einen Route-Handler (app/api/.../route.ts) direkt auf. */
export async function callRoute(routeFile: string, method: string, opts: CallOptions = {}): Promise<RouteResult> {
  const abs = path.join(REPO_ROOT, routeFile);
  const mod: Record<string, any> = await import(/* @vite-ignore */ abs);
  const handler = mod[method];
  if (typeof handler !== 'function') throw new Error(`${routeFile} exportiert kein ${method}`);
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  const init: any = { method, headers };
  if (method !== 'GET' && method !== 'HEAD') {
    if (opts.rawBody !== undefined) {
      init.body = opts.rawBody;
    } else if (opts.body !== undefined) {
      init.body = JSON.stringify(opts.body);
      headers['content-type'] = headers['content-type'] ?? 'application/json';
    }
  }
  const req = new NextRequest(opts.url ?? `https://www.ithilfeschubert.xyz/${routeFile.replace(/^app\//, '').replace(/\/route\.ts$/, '')}`, init);
  const res: Response = await handler(req, { params: opts.params ?? {} });
  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, text, json, headers: res.headers };
}
