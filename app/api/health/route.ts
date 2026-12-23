import { NextResponse } from "next/server";

/**
 * Public health probe for uptime monitors.
 * Minimal, dependency-free, and secret-free by design.
 */
const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const HEALTH_BODY = { status: "ok" } as const;

export function GET(): NextResponse {
  return NextResponse.json(HEALTH_BODY, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}

export function HEAD(): NextResponse {
  return new NextResponse(null, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}
