# Course categories flow

## Product flow

1. An authorised staff member opens the course-category leaf inside learning management.
2. The category list loads, then the actor creates, edits or removes a taxonomy entry from that context.
3. On success the list refreshes; on refusal the page retains enough context to correct the request.

## States and rules

The product frontend protects the route and forwards mutations to its learning service. Its exact uniqueness, hierarchy and delete-in-use restrictions are not available in this source. GoSkillUp should keep category ordering only where it is a confirmed product need, use confirmation for deletion, and apply the same leaf permission used for course authoring.

