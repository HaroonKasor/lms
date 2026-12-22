# Admin navigation flow

## Product flow

1. A signed-in staff member enters the back office. The shell requests the current identity before deciding which leaves are visible.
2. The sidebar begins with the home dashboard and a banner area, then people, content, learning, approval/workflow, capability-management, communication and reports. Some later areas are configured but hidden.
3. A top-level row either navigates immediately or expands an accordion. The learning and reports accordions contain sub-groups for smaller screens, without reordering desktop rows.
4. The active leaf is inferred from the longest matching route prefix. A deep page keeps its parent accordion visually open.
5. On narrow screens, the same tree becomes a modal drawer; closing the drawer returns to the current page.

## States and actions

- Loading identity: do not make permission decisions from a missing identity; navigation can render a neutral shell.
- No permitted leaf: the parent is omitted, not shown disabled.
- Expanded/collapsed: the user toggles each accordion; navigation to a leaf closes the mobile drawer.
- Error/unreachable page: the shell remains available and the page itself supplies retry/error content.

## Rules and actors

Every visible page is checked against a route permission. A parent is visible only when at least one descendant is reachable; nested parents do not grant access themselves. Administrators, instructors and specialised assessment roles therefore see different trees. GoSkillUp should enforce the same decision in the server/proxy as well as hiding the link.

