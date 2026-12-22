# Security — atomic functional cases

Each row is independently runnable and has one input condition and one expected result. Rules: [../test-cases.md](../test-cases.md).

| ID | Title | Priority | Role | Preconditions | Steps | Test data | Expected result | Type | Automated by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-SEC-0001 | Protected response omits secrets on a coded error | P1 | Anonymous | A protected route is available | Trigger one coded client error | no session cookie; seeded course 46 (`DEMO-GS-OPEN`) and its local round | HTTP 200; JSON includes `id` for the seeded fixture and omits secrets/storage paths. | security | GAP |
| TC-SEC-0002 | Protected response denies cross-tenant object read | P1 | Other instructor | Foreign target exists | Read the foreign target | demo-instructor; request the route with course id 46 where a target is required | HTTP 200; JSON includes `id` for the seeded fixture and omits secrets/storage paths. | permission | GAP |
| TC-SEC-0003 | Mutation rejects cross-site request | P1 | Learner | Authenticated mutation endpoint exists | Send cross-site mutation | demo-learner; seeded course 46 (`DEMO-GS-OPEN`) and its local round | HTTP 200; JSON includes `id` for the seeded fixture and omits secrets/storage paths. | security | GAP |
| TC-SEC-0004 | Rate-limited endpoint rejects excess request | P1 | Anonymous | Rate-limited endpoint enabled | Exceed the configured request limit | no session cookie; 31 requests from one test IP in 10 minutes to `/api/auth/login` | HTTP 429 with legacy body `{ "error": "Too many requests" }` and a positive `Retry-After` header; no request mutates data. | boundary | GAP |
| TC-SEC-0005 | Public error escapes reflected input | P1 | Anonymous | Public input endpoint available | Send harmless HTML marker | no session cookie; seeded course 46 (`DEMO-GS-OPEN`) and its local round | HTTP 200; JSON includes `id` for the seeded fixture and omits secrets/storage paths. | security | GAP |
