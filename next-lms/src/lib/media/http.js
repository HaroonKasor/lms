import { NextResponse } from "next/server";
import { mediaError } from "./validators";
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
  const id = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw mediaError("INVALID_ID", `รหัส ${name} ไม่ถูกต้อง`);
  }
  return id;
}

export async function json(request) {
  const { data, response } = await readJsonBody(request);
  if (response?.status === 413) {
    const { error } = await response.json();
    throw mediaError(error.code, error.message, response.status);
  }
  if (response) throw mediaError("INVALID_JSON", "ข้อมูล JSON ไม่ถูกต้อง", response.status);
  return data;
}

export function dateOrNull(value) {
  if (value == null || value === "") return null;
  const date = typeof value === "string" ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) throw mediaError("INVALID_DATE", "วันที่ไม่ถูกต้อง");
  return date;
}
