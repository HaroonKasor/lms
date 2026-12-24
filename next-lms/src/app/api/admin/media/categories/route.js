import { adminMediaError } from '../errors';
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { json } from "@/lib/media/http";
import { parseCategoryInput } from "@/lib/media/validators";
import { writeAdminAudit } from "@/lib/server/admin-audit";

const CATEGORY_SELECT = { id: true, name: true, sortOrder: true, createdAt: true, updatedAt: true };

export async function GET(request) {
  try {
    const { response } = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (response) return response;
    return NextResponse.json(
      await prisma.mediaCategory.findMany({
        select: CATEGORY_SELECT,
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      }),
    );
  } catch (error) {
    return adminMediaError(error);
  }
}
export async function POST(request) {
  try {
    const { session, response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const body = await json(request);
    const input = parseCategoryInput(body);
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.mediaCategory.create({ data: input, select: CATEGORY_SELECT });
      await writeAdminAudit({ organizationId: session.organizationId, actorUserId: session.uid, action: "CREATE", entity: "MEDIA_CATEGORY", entityId: created.id }, tx);
      return created;
    });
    return NextResponse.json(row, { status: 201 });
  } catch (error) {
    return adminMediaError(error);
  }
}
