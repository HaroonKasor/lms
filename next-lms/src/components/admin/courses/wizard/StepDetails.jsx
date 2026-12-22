'use client';

import { Info } from 'lucide-react';
import { DateRangePicker, Field, FieldError, Input, RadioGroup, RichTextEditor, Select, Switch, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { FieldGrid, FormCard } from '@/components/admin/common/FormCard';
import MultiSelect from '@/components/admin/common/MultiSelect';
import { MAX_RICH_TEXT, SECTIONS, locate } from '../form';
import { c } from '../strings';
import TestSettings, { TogglePanel } from './TestSettings';
import { fieldId, sectionId } from './fields';

/** Sticky in-page nav for the four step-2 cards (Figma "เนื้อหา · การประเมิน · การลงทะเบียน · การเผยแพร่"). */
function SectionNav({ active, errorSections, onJump }) {
    return (
        <nav aria-label={c.sectionNav} className="sticky top-[88px] hidden rounded-card border border-line bg-surface p-2 shadow-elev-xs xl:block">
            <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
                {SECTIONS.map((section, index) => {
                    const current = active === section;
                    const hasError = errorSections.has(section);
                    return (
                        <li key={section}>
                            <a
                                href={`#${sectionId(section)}`}
                                aria-current={current ? 'location' : undefined}
                                onClick={(event) => {
                                    event.preventDefault();
                                    onJump(section);
                                }}
                                className={cx(
                                    'flex min-h-11 items-center gap-3 rounded-control px-3 text-body',
                                    colorTransition,
                                    focusRing,
                                    current ? 'bg-brand-soft font-medium text-brand-strong' : 'text-ink ui-hover:bg-hover',
                                )}
                            >
                                <span
                                    aria-hidden="true"
                                    className={cx(
                                        'inline-flex size-6 shrink-0 items-center justify-center rounded-pill text-caption font-medium',
                                        current ? 'bg-brand text-on-brand' : 'bg-muted text-ink-2',
                                    )}
                                >
                                    {index + 1}
                                </span>
                                <span className="min-w-0 flex-1 truncate">{c.sections[section]}</span>
                                {hasError ? (
                                    <span className="size-2 shrink-0 rounded-pill bg-danger">
                                        <span className="sr-only">{c.err.required}</span>
                                    </span>
                                ) : null}
                            </a>
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}

function Radios({ keyName, label, value, onChange, options, error, disabled }) {
    return (
        <div id={`${fieldId(keyName)}-group`} className="min-w-0">
            <RadioGroup
                name={fieldId(keyName)}
                label={label}
                required
                value={value || null}
                onChange={onChange}
                options={options}
                error={error}
                disabled={disabled}
                orientation="horizontal"
            />
        </div>
    );
}

export default function StepDetails({ form, update, errors, lookups, activeSection, onJump, isAdmin }) {
    const errorSections = new Set(Object.keys(errors).map((key) => locate(key)).filter((loc) => loc.step === 2).map((loc) => loc.section));
    const invalidPublishing = ['status', 'visibility', 'approval', 'certificate'].some((key) => errors[key]);
    const reg = form.registration;
    const pub = form.publishing;
    const isExam = form.type === 'EXAM';

    const quizOptions = (lookups.quizzes.data || []).map((quiz) => ({ value: String(quiz.id), label: c.examSetOption(quiz.title, quiz.questionCount) }));
    const questionnaireOptions = (lookups.questionnaires.data || []).map((item) => ({ value: String(item.id), label: item.title }));
    const prerequisiteOptions = (lookups.courses.data || [])
        .filter((course) => String(course.id) !== String(lookups.courseId || ''))
        .map((course) => ({ value: String(course.id), label: `${course.courseCode} · ${course.title}` }));
    const templateOptions = [
        { value: '', label: c.certTemplateDefault },
        ...(lookups.templates.data || []).filter((tpl) => !tpl.isDefault).map((tpl) => ({ value: String(tpl.id), label: tpl.name })),
    ];

    return (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[236px_minmax(0,1fr)]">
            <SectionNav active={activeSection} errorSections={errorSections} onJump={onJump} />

            <div className="flex min-w-0 flex-col gap-5">
                <FormCard id={sectionId('content')} title={c.sections.content}>
                    <Field id={fieldId('description')} label={c.description} required error={errors.description}>
                        <RichTextEditor value={form.description} onChange={(value) => update('description', value)} rows={6} maxLength={MAX_RICH_TEXT} />
                    </Field>
                    <Field id={fieldId('instructorIds')} label={c.instructors} required error={errors.instructorIds}>
                        <MultiSelect options={lookups.instructors} value={form.instructorIds} onChange={(value) => update('instructorIds', value)} placeholder={c.instructorsPlaceholder} max={100} />
                    </Field>
                    <Field id={fieldId('prerequisiteCourseIds')} label={c.prerequisites} error={errors.prerequisiteCourseIds}>
                        <MultiSelect options={prerequisiteOptions} value={form.prerequisiteCourseIds} onChange={(value) => update('prerequisiteCourseIds', value)} placeholder={c.prerequisitesPlaceholder} max={200} />
                    </Field>
                </FormCard>

                <FormCard id={sectionId('assessment')} title={c.sections.assessment}>
                    <TogglePanel id={fieldId('preTest.enabled')} label={c.preTest} checked={form.preTest.enabled} onCheckedChange={(on) => update('preTest.enabled', on)}>
                        <TestSettings prefix="preTest" test={form.preTest} errors={errors} update={update} quizOptions={quizOptions} />
                    </TogglePanel>
                    <TogglePanel id={fieldId('postTest.enabled')} label={c.postTest} checked={form.postTest.enabled} onCheckedChange={(on) => update('postTest.enabled', on)}>
                        <TestSettings prefix="postTest" test={form.postTest} errors={errors} update={update} quizOptions={quizOptions} post />
                    </TogglePanel>
                    <TogglePanel id={fieldId('questionnaire.enabled')} label={c.questionnaireToggle} checked={form.questionnaire.enabled} onCheckedChange={(on) => update('questionnaire.enabled', on)}>
                        <Field id={fieldId('questionnaire.questionnaireId')} label={c.questionnaire} required error={errors['questionnaire.questionnaireId']}>
                            <Select options={questionnaireOptions} value={form.questionnaire.questionnaireId} onChange={(value) => update('questionnaire.questionnaireId', value)} placeholder={c.questionnairePlaceholder} />
                        </Field>
                    </TogglePanel>
                </FormCard>

                <FormCard
                    id={sectionId('registration')}
                    title={c.registration}
                    extra={
                        <span className="inline-flex h-6 items-center gap-1 rounded-pill bg-info-soft pl-1.5 pr-2 text-caption font-medium text-info-ink">
                            <Info aria-hidden="true" size={14} className="text-info" />
                            {c.registrationBadge}
                        </span>
                    }
                >
                    <Switch checked={reg.anytime} onCheckedChange={(on) => update('registration.anytime', on)} label={c.regAnytime} />
                    <Field id={fieldId('registration.range')} label={c.regRange} disabled={reg.anytime} error={errors['registration.range']}>
                        <DateRangePicker
                            value={{ from: reg.anytime ? null : reg.from, to: reg.anytime ? null : reg.to }}
                            onChange={(range) => {
                                update('registration.from', range?.from || null);
                                update('registration.to', range?.to || null);
                            }}
                            placeholder={c.regUnlimited}
                            presets={false}
                        />
                    </Field>
                    <FieldGrid cols={3}>
                        {[
                            ['hours', c.durationHours, 4],
                            ['minutes', c.durationMinutes, 2],
                            ['lessonCount', c.lessonCount, 4],
                        ].map(([key, label, max]) => (
                            <Field key={key} id={fieldId(`registration.${key}`)} label={label} error={errors[`registration.${key}`]}>
                                <Input inputMode="numeric" maxLength={max} value={reg[key]} onChange={(event) => update(`registration.${key}`, event.target.value.replace(/\D/g, ''))} className="tabular-nums" />
                            </Field>
                        ))}
                    </FieldGrid>
                    <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
                        <div className="sm:pb-2.5">
                            <Switch checked={reg.unlimitedLearners} onCheckedChange={(on) => update('registration.unlimitedLearners', on)} label={c.unlimitedLearners} />
                        </div>
                        <Field id={fieldId('registration.maxLearners')} label={c.maxLearners} disabled={reg.unlimitedLearners} required={!reg.unlimitedLearners} error={errors['registration.maxLearners']}>
                            <Input inputMode="numeric" maxLength={7} value={reg.unlimitedLearners ? '' : reg.maxLearners} placeholder={reg.unlimitedLearners ? c.regUnlimited : undefined} onChange={(event) => update('registration.maxLearners', event.target.value.replace(/\D/g, ''))} className="tabular-nums" />
                        </Field>
                    </div>
                </FormCard>

                <FormCard id={sectionId('publishing')} title={c.publishing} invalid={invalidPublishing}>
                    <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                        <Radios keyName="status" label={c.pubStatus} value={pub.status} onChange={(v) => update('publishing.status', v)} error={errors.status} options={[{ value: 'active', label: c.optActive }, { value: 'inactive', label: c.optInactive }]} />
                        <Radios keyName="visibility" label={c.pubVisibility} value={pub.visibility} onChange={(v) => update('publishing.visibility', v)} error={errors.visibility} options={[{ value: 'public', label: c.optPublic }, { value: 'hidden', label: c.optHidden }]} />
                        <Radios keyName="approval" label={c.pubApproval} value={pub.approval} onChange={(v) => update('publishing.approval', v)} error={errors.approval} options={[{ value: 'auto', label: c.optAuto }, { value: 'admin', label: c.optAdmin }]} />
                        <Radios
                            keyName="certificate"
                            label={c.pubCertificate}
                            value={isExam ? 'none' : pub.certificate}
                            onChange={(v) => update('publishing.certificate', v)}
                            error={errors.certificate}
                            disabled={isExam}
                            options={[{ value: 'issue', label: c.optIssue }, { value: 'none', label: c.optNone }]}
                        />
                    </div>
                    {!isExam && pub.certificate === 'issue' ? (
                        <div className="flex flex-col gap-5 rounded-panel border border-line bg-subtle p-4">
                            <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                                <Radios keyName="autoApproveCertificate" label={c.certApproval} value={pub.autoApproveCertificate} onChange={(v) => update('publishing.autoApproveCertificate', v)} error={errors.autoApproveCertificate} options={[{ value: 'true', label: c.optAuto }, { value: 'false', label: c.optAdmin }]} />
                                <Radios keyName="allowPrint" label={c.certPrint} value={pub.allowPrint} onChange={(v) => update('publishing.allowPrint', v)} error={errors.allowPrint} options={[{ value: 'true', label: c.optAllow }, { value: 'false', label: c.optDeny }]} />
                            </div>
                            <div className="sm:max-w-[calc(50%-12px)]">
                                {/* Instructors can read the template list but only an admin binds one (PUT is admin-only). */}
                                <Field id={fieldId('templateId')} label={c.certTemplate} disabled={!isAdmin}>
                                    <Select options={templateOptions} value={pub.templateId} onChange={(value) => update('publishing.templateId', value)} placeholder={c.certTemplateDefault} disabled={!isAdmin} />
                                </Field>
                            </div>
                        </div>
                    ) : null}
                    {errors.publishingForm ? <FieldError>{errors.publishingForm}</FieldError> : null}
                </FormCard>
            </div>
        </div>
    );
}
