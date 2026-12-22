# Single enrolment and approval flow

## Product flow

1. An authorised staff member opens the learning section’s enrolment work area.
2. A filter bar narrows the work table; rows can be selected individually or in bulk.
3. The operator opens a row action or bulk action to create/update an enrolment or move it through an available administrative action.
4. The action is confirmed, the table refreshes, and the result is communicated through a status notice. Pagination and row selection are maintained as part of the work-table flow.

## States and actions

- Initial load: show table skeleton/loading state.
- Empty filtered set: retain filters and present a no-results state.
- Failed create/update: show the service response; do not claim the row changed.
- Success: refresh the affected query and remove/reconcile selection.

## Rules and actors

The product requires administrative access at the frontend boundary; actual state names, allowed transitions, approval rationale and bulk semantics belong to its LRS and are not present locally. GoSkillUp must keep round capacity, group eligibility, prerequisite, date-window and duplicate checks on the server. It should add the product’s staff work-table ordering and let each transition carry an explicit reason when policy requires one.

