# Certificates and templates flow

## Product flow

1. An administrator enters certificate management from learning administration and sees the template collection.
2. They create or select a template, open an editor, place editable fields on the certificate surface and preview the result before saving.
3. The template is associated with course certificate behavior through the course/learning workflow; learners later access issued certificates from their learning experience.
4. Duplicate, fetch, preview and save actions report feedback in the editor/list rather than silently changing a template.

## States and actions

- List/editor loading, empty collection, preview failure and save failure are visible.
- Preview is read-only. Leaving an editor with unsaved changes is guarded.
- Template collection calls require staff access; the product service owns detailed field validation.

## Rules and actors

Product template APIs are protected proxies. GoSkillUp has a stronger split: instructors may select names but only administrators author templates; one default is maintained transactionally; issuance can be held pending questionnaire completion; verification continues after normal completion. Preserve those safeguards while matching product list → editor → preview → course-bind order.

