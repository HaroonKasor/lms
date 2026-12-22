import fs from "fs";
import { Readable } from "stream";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getRequestSession } from "@/lib/server/auth";
import { canPlayMedia } from "@/lib/media/access";
import { idFrom, jsonError } from "@/lib/media/http";
import { parseRangeHeader } from "@/lib/media/range";
import { resolveMediaPath } from "@/lib/media/storage";
import { mediaError } from "@/lib/media/validators";
export const runtime = "nodejs";
export async function GET(request, { params }) {
  try {
    // Anonymous access is deliberately delegated to canPlayMedia(), which only
    // permits an item linked to an active preview section.
    const session = await getRequestSession(request);
    const id = idFrom((await params).id);
    const item = await prisma.mediaItem.findUnique({ where: { id }, select: { id: true, type: true, filePath: true, createdById: true } });
    if (!item) throw mediaError("NOT_FOUND", "Media item not found", 404);
    if (item.type !== "MP4")
      throw mediaError(
        "NOT_STREAMABLE",
        "YouTube items are embedded by youtubeId",
      );
    if (!(await canPlayMedia({ session, mediaItemId: id, mediaItem: item })))
      throw mediaError(
        "FORBIDDEN",
        "Enrollment is required to stream this media",
        403,
      );
    const filename = resolveMediaPath(item.filePath);
    const stat = await fs.promises.stat(filename);
    const range = parseRangeHeader(request.headers.get("range"), stat.size);
    if (request.headers.get("range") && !range)
      return new NextResponse(null, {
        status: 416,
        headers: {
          "Content-Range": `bytes */${stat.size}`,
          "Cache-Control": "private",
          "X-Content-Type-Options": "nosniff",
        },
      });
    const start = range?.start || 0;
    const end = range?.end ?? stat.size - 1;
    const nodeStream = fs.createReadStream(filename, { start, end });
    const headers = new Headers({
      // Uploads are MP4-checked by magic bytes; never echo a stored type such
      // as text/html, and stop browsers sniffing the body as something else.
      "Content-Type": "video/mp4",
      "X-Content-Type-Options": "nosniff",
      "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1),
      "Cache-Control": "private",
    });
    if (range)
      headers.set("Content-Range", `bytes ${start}-${end}/${stat.size}`);
    return new NextResponse(Readable.toWeb(nodeStream), {
      status: range ? 206 : 200,
      headers,
    });
  } catch (e) {
    // Expected failures carry an HTTP status; anything else (e.g. a missing
    // file whose message holds the storage path) gets a generic 500.
    if (!e?.status) return jsonError({ code: "INTERNAL_ERROR", message: "Internal server error" });
    return jsonError(e);
  }
}
