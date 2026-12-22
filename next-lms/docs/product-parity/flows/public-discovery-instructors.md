# Public discovery and instructor profile flow

## Product flow

1. A visitor enters the public site, browses a course catalogue or follows a search/detail link.
2. Course detail exposes the next permitted action: explore, sign in, select a session or begin the commercial path where that product branch is enabled.
3. Instructor listing/detail pages provide public profile discovery and link back to relevant learning content.

## States and rules

The product has distinct public, event and commerce branches. Its public data is served through remote-service boundaries, so availability and publication rules are not visible. GoSkillUp should align shared catalogue/discovery state handling, retain its public API validation, and leave product-only commerce/event branches to an explicit owner decision.

