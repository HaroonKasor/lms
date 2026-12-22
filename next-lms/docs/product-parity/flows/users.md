# User administration flow

## Product flow

1. An authorised administrator opens the people section and lands on a searchable, paged user list.
2. They filter/find a person, open a row action, then enter either a create or edit view. The product represents these form states in the list route rather than requiring a separate menu entry.
3. The form loads the record, presents editable identity/account fields and available group/role selections, validates before save, then returns to a refreshed list with feedback.
4. Row actions expose status/account operations only when the actor has the needed leaf permission.

## States and actions

- Initial loading uses a skeleton/list loading treatment.
- Empty results stay in the list and offer the creation path.
- Read/save failures are shown in context and retain entered data where possible.
- Success returns the changed row/list state; destructive actions require confirmation.

## Rules and actors

The UI is permission-filtered by route. Detailed field validation, user status transitions and deletion behavior are owned by the product’s user service and are not visible in this source. In GoSkillUp, retain the documented close, trash, restore and retention actions, but place them in the same list → form → confirmation sequence and authorize each action independently.

