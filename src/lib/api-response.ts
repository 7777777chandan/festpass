import { NextResponse } from "next/server";

export function okResponse<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true as const, data }, { status });
}

export function errorResponse(
  code: string,
  message: string,
  status = 400
) {
  return NextResponse.json(
    { ok: false as const, code, message },
    { status }
  );
}
