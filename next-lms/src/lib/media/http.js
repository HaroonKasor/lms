import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/server/request-validation";

/**
 * Coded media errors pass through. Anything else (Prisma, filesystem, a
 * provider) becomes a generic 500 so its message never reaches the client.
 */
export function jsonError(error, fallback = 500) {
  const known = typeof error?.code === "string" && /^[A-Z_]+$/.test(error.code) && Number(error?.status) >= 400 && Number(error?.status) < 600;
  if (!known) {
    console.error("[media] failed", { name: error?.name, code: error?.code });
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง" } },
      { status: fallback >= 500 ? fallback : 500 },
    );
  }
  return NextResponse.json(
    {
      error: {
        code: error.code,
        // 5xx detail may come from a provider: keep the code, not the text.
        message: Number(error.status) >= 500 ? "ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง" : error.message || "",
        ...(error?.details || {}),
      },
    },
    { status: Number(error.status) },
  );
}

export function idFrom(value, name = "id") {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    const error = new Error(`Invalid ${name}`);
    error.code = "INVALID_ID";
    error.status = 400;
    throw error;
  }
  return id;
}

export async function json(request) {
  const { data, response } = await readJsonBody(request);
  if (response) {
    const error = new Error("Invalid JSON body");
    error.code = "INVALID_JSON";
    error.status = response.status;
    throw error;
  }
  return data;
}

export function dateOrNull(value) {
  if (value == null || value === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    const error = new Error("Invalid date");
    error.code = "INVALID_DATE";
    error.status = 400;
    throw error;
  }
  return date;
}
