# Groups, roles and permissions flow

## Product flow

1. An administrator opens the people accordion and selects groups.
2. The list loads groups and exposes create/edit/delete actions. Selecting create or edit opens a form with group metadata, members/role choices and a permission matrix.
3. The matrix groups capabilities into categories. A category control selects or clears the applicable cells; when only some cells are selected it shows an indeterminate state. Individual rows offer view, create, edit and delete grants.
4. On save, the form submits the complete editable group state. The list is refreshed and a success/error notice is displayed.

## States and actions

- Roles load independently; a failed role request is shown without discarding other form input.
- Existing permissions not represented by the matrix are carried through unchanged, preventing accidental privilege loss.
- Delete asks for confirmation and returns an error if the service rejects it.

## Rules and actors

Only authorised administrative users can manage the group feature. The product receives group and role data through protected service routes; deeper membership/deletion constraints are not visible here. GoSkillUp should model permissions as explicit grants, not infer them solely from the ADMIN/INSTRUCTOR label.

