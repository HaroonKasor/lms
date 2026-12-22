# Admin dashboard flow

## Product flow

1. Staff enters the back-office home leaf.
2. The home view requests overview, attention and activity data and composes operational summary cards/feeds.
3. A staff member follows a card or attention item into the relevant management/report route.
4. If a panel cannot load, it renders a local failure/retry state without collapsing the entire administrative shell.

## States and rules

The product treats the dashboard as an operations entry point rather than the complete reporting catalogue. The admin boundary is permission gated; deeper count definitions come from the reporting service. GoSkillUp should preserve its existing admin/instructor data scoping and add task-oriented attention states only where a real follow-up route exists.

