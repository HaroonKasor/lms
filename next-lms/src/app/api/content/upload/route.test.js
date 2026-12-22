/** @jest-environment node */

import { DELETE, GET, POST, PUT } from "./route";
import { GET as resolve } from "../resolve/route";
import { GET as content } from "../../../content/[...slug]/route";

describe("TinCan upload route", () => {
  const originalFlag = process.env.TINCAN_ENABLED;
  const originalOrigin = process.env.TINCAN_CONTENT_ORIGIN;

  afterEach(() => {
    if (originalFlag === undefined) delete process.env.TINCAN_ENABLED;
    else process.env.TINCAN_ENABLED = originalFlag;
    if (originalOrigin === undefined) delete process.env.TINCAN_CONTENT_ORIGIN;
    else process.env.TINCAN_CONTENT_ORIGIN = originalOrigin;
  });

  test.each([
    ["upload GET", (request) => GET(request), "GET"],
    ["upload POST", (request) => POST(request), "POST"],
    ["upload PUT", (request) => PUT(request), "PUT"],
    ["upload DELETE", (request) => DELETE(request), "DELETE"],
    ["resolve", (request) => resolve(request), "GET"],
    [
      "content route",
      (request) =>
        content(request, {
          params: Promise.resolve({ slug: ["example", "index.html"] }),
        }),
      "GET",
    ],
  ])(
    "returns 404 for %s when TinCan is disabled",
    async (_label, handler, method) => {
      delete process.env.TINCAN_ENABLED;
      delete process.env.TINCAN_CONTENT_ORIGIN;
      const response = await handler(
        new Request("http://localhost/api/content/upload", { method }),
      );
      expect(response.status).toBe(404);
    },
  );

  test("content route owns its sandbox headers even for its flag-off 404", async () => {
    delete process.env.TINCAN_ENABLED;
    delete process.env.TINCAN_CONTENT_ORIGIN;
    const response = await content(
      new Request("http://localhost/content/example/index.html"),
      {
        params: Promise.resolve({ slug: ["example", "index.html"] }),
      },
    );
    expect(response.headers.get("content-security-policy")).toBe(
      "sandbox allow-scripts allow-forms allow-popups allow-downloads; frame-ancestors 'self'; object-src 'none'; base-uri 'none'",
    );
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "same-origin",
    );
  });
});
