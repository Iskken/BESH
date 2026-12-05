import type { z } from "zod";

/** CORS for the extension (chrome-extension://…) and the local UI. */
export function corsHeaders(req?: Request): Record<string, string> {
  const origin = req?.headers.get("origin") ?? "";
  // The extension, local dev, and the deployed website(s) listed in LURK_WEB_ORIGINS (comma-separated).
  const sites = (process.env.LURK_WEB_ORIGINS ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
  const allowed = origin.startsWith("chrome-extension://") || origin.startsWith("http://localhost:") || sites.includes(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : "http://localhost:3000",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Lurk-Session",
    Vary: "Origin",
  };
}

export function json(data: unknown, init: { status?: number; req?: Request } = {}): Response {
  return Response.json(data, { status: init.status ?? 200, headers: corsHeaders(init.req) });
}

export function apiError(status: number, code: string, message: string, req?: Request): Response {
  return json({ error: { code, message } }, { status, req });
}

export function preflight(req: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function parseBody<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "invalid_json", "Body must be JSON");
  }
  const r = schema.safeParse(raw);
  if (!r.success) {
    throw new HttpError(400, "invalid_body", r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  }
  return r.data;
}

/** Wrap a handler: HttpError → JSON error, anything else → 500. */
export function handle<A extends unknown[]>(fn: (req: Request, ...rest: A) => Promise<Response>) {
  return async (req: Request, ...rest: A): Promise<Response> => {
    try {
      return await fn(req, ...rest);
    } catch (e) {
      if (e instanceof HttpError) return apiError(e.status, e.code, e.message, req);
      console.error(e);
      return apiError(500, "internal", "Something went wrong", req);
    }
  };
}
