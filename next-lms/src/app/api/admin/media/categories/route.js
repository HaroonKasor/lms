import { adminMediaError } from '../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { json } from "@/lib/media/http";
import { mediaError } from "@/lib/media/validators";

export async function GET(request) {
  try {
    const { response } = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (response) return response;
    return NextResponse.json(
      await prisma.mediaCategory.findMany({
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      }),
    );
  } catch (error) {
    return adminMediaError(error);
  }
}
export async function POST(request) {
  try {
    const { response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const body = await json(request);
    const name = String(body.name || "").trim();
    if (!name || name.length > 60)
      throw mediaError("INVALID_NAME", "Name must be 1–60 characters");
    return NextResponse.json(
      await prisma.mediaCategory.create({
        data: { name, sortOrder: Number(body.sortOrder) || 0 },
      }),
      { status: 201 },
    );
  } catch (error) {
    return adminMediaError(error, error?.code === "P2002" ? 409 : 500);
  }
}
