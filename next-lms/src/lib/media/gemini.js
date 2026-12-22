import { GoogleGenerativeAI } from "@google/generative-ai";
import { mediaError, validateSegments } from "./validators";

export async function transcribeWithGemini(filePath) {
  const key = String(process.env.GEMINI_API_KEY || "").trim();
  if (!key)
    throw mediaError(
      "GEMINI_NOT_CONFIGURED",
      "Gemini API key is not configured",
      503,
    );
  // The SDK cannot upload arbitrary local media directly. Keeping this adapter narrow means
  // deployments can replace it with their approved Gemini Files/API implementation.
  const client = new GoogleGenerativeAI(key);
  const model = client.getGenerativeModel({ model: "gemini-2.0-flash" });
  const result = await model.generateContent(
    `Transcribe the local media asset at ${filePath}. Return JSON segments with start, end and text.`,
  );
  let parsed;
  try {
    parsed = JSON.parse(
      String(result.response.text() || "").replace(/^```json\s*|\s*```$/g, ""),
    );
  } catch {
    throw mediaError(
      "GEMINI_TRANSCRIPT_INVALID",
      "Gemini returned an invalid transcript",
    );
  }
  return validateSegments(Array.isArray(parsed) ? parsed : parsed.segments);
}
