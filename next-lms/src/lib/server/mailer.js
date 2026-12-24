import nodemailer from 'nodemailer';

let cachedTransporter = null;
const DEFAULT_RESEND_BASE_URL = 'https://api.resend.com';
const MAIL_TIMEOUT_MS = 15000;

function parseBoolean(value, fallback = false) {
    const raw = String(value ?? '').trim().toLowerCase();
    if (!raw) return fallback;
    return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

function getSmtpConfig() {
    const host = String(process.env.SMTP_HOST || '').trim();
    const portRaw = String(process.env.SMTP_PORT || '').trim();
    const user = String(process.env.SMTP_USER || '').trim();
    const pass = String(process.env.SMTP_PASS || '').trim();
    const from = String(process.env.SMTP_FROM || '').trim();
    const secure = parseBoolean(process.env.SMTP_SECURE, Number(portRaw || '0') === 465);

    return {
        host,
        port: Number(portRaw || '587'),
        user,
        pass,
        from,
        secure,
    };
}

function getResendConfig() {
    const apiKey = String(process.env.RESEND_API_KEY || '').trim();
    const from = String(process.env.RESEND_FROM || process.env.SMTP_FROM || '').trim();
    const baseUrl = String(process.env.RESEND_BASE_URL || DEFAULT_RESEND_BASE_URL).trim() || DEFAULT_RESEND_BASE_URL;
    return {
        apiKey,
        from,
        baseUrl,
    };
}

function hasResendConfig() {
    const cfg = getResendConfig();
    return Boolean(cfg.apiKey && cfg.from);
}

function hasStrictSmtpConfig() {
    const cfg = getSmtpConfig();
    return Boolean(cfg.host && cfg.port && cfg.from);
}

export function hasMailConfig() {
    return hasResendConfig() || hasStrictSmtpConfig();
}

// Backward-compatible export name used by existing callers.
export function hasSmtpConfig() {
    return hasMailConfig();
}

function getTransporter() {
    if (cachedTransporter) return cachedTransporter;
    const cfg = getSmtpConfig();

    if (!cfg.host || !cfg.port || !cfg.from) {
        throw new Error('Email service is not configured. Set RESEND_API_KEY/RESEND_FROM or SMTP_HOST/SMTP_PORT/SMTP_FROM.');
    }

    cachedTransporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        connectionTimeout: MAIL_TIMEOUT_MS,
        greetingTimeout: MAIL_TIMEOUT_MS,
        socketTimeout: MAIL_TIMEOUT_MS,
        ...(cfg.user || cfg.pass ? { auth: { user: cfg.user, pass: cfg.pass } } : {}),
    });

    return cachedTransporter;
}

function createTimeoutSignal(timeoutMs = MAIL_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return {
        signal: controller.signal,
        clear: () => clearTimeout(timer),
    };
}

async function sendViaResend({ to, subject, text, html }) {
    const cfg = getResendConfig();
    if (!cfg.apiKey || !cfg.from) {
        throw new Error('Email service is not configured. Missing RESEND_API_KEY or RESEND_FROM.');
    }

    const { signal, clear } = createTimeoutSignal();
    try {
        const res = await fetch(`${cfg.baseUrl.replace(/\/+$/, '')}/emails`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${cfg.apiKey}`,
            },
            body: JSON.stringify({
                from: cfg.from,
                to: [to],
                subject,
                text,
                html,
            }),
            signal,
        });

        if (!res.ok) {
            const payload = await res.json().catch(() => ({}));
            const msg = String(payload?.message || payload?.error || res.statusText || 'Resend request failed');
            throw new Error(`Resend send failed (${res.status}): ${msg}`);
        }
    } finally {
        clear();
    }
}

async function sendViaSmtp({ to, subject, text, html }) {
    const cfg = getSmtpConfig();
    const transporter = getTransporter();
    const fromAddress = cfg.from || cfg.user;
    await transporter.sendMail({
        from: fromAddress,
        to,
        subject,
        text,
        html,
    });
}

async function sendEmail({ to, subject, text, html }) {
    if (hasResendConfig()) {
        await sendViaResend({ to, subject, text, html });
        return;
    }
    await sendViaSmtp({ to, subject, text, html });
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function parseEmailList(value) {
    return Array.from(
        new Set(
            String(value || '')
                .split(/[,\n;]+/)
                .map((item) => item.trim())
                .filter(Boolean)
                .map((item) => item.toLowerCase())
        )
    );
}

export async function sendPasswordResetEmail({ to, name, resetUrl, ttlMinutes = 30 } = {}) {
    const safeTo = String(to || '').trim();
    if (!safeTo) {
        throw new Error('Missing recipient email');
    }

    const appName = String(process.env.APP_NAME || 'SkillUp').trim();
    const displayName = String(name || '').trim() || 'Learner';

    const subject = `[${appName}] Password reset request`;
    const text = [
        `Hi ${displayName},`,
        '',
        'We received a request to reset your password.',
        `Use this link within ${ttlMinutes} minutes:`,
        resetUrl,
        '',
        'If you did not request this, please ignore this email.',
    ].join('\n');

    const html = `
        <div style="font-family: 'Noto Sans Thai', 'Segoe UI', Tahoma, Arial, sans-serif; color: #1f2937; line-height: 1.6;">
          <p>Hi ${displayName},</p>
          <p>We received a request to reset your password.</p>
          <p>Please click the button below within <strong>${ttlMinutes} minutes</strong>:</p>
          <p>
            <a href="${resetUrl}" style="display: inline-block; padding: 10px 18px; border-radius: 999px; background: #F87A53; color: #fff; text-decoration: none; font-weight: 600;">
              Reset Password
            </a>
          </p>
          <p>If the button does not work, copy this link into your browser:</p>
          <p><a href="${resetUrl}">${resetUrl}</a></p>
          <p>If you did not request this, you can ignore this email.</p>
        </div>
    `;

    await sendEmail({
        to: safeTo,
        subject,
        text,
        html,
    });
}

export async function sendRegistrationSuccessEmail({ to, name } = {}) {
    const safeTo = String(to || '').trim();
    if (!safeTo) {
        throw new Error('Missing recipient email');
    }

    const appName = String(process.env.APP_NAME || 'SkillUp').trim();
    const displayName = String(name || '').trim() || 'Learner';
    const appUrl = String(process.env.NEXT_PUBLIC_APP_URL || '').trim() || 'http://localhost:8080';

    const subject = `[${appName}] Registration successful`;
    const text = [
        `Hi ${displayName},`,
        '',
        `Your account has been created successfully on ${appName}.`,
        `You can sign in here: ${appUrl}/login`,
        '',
        'If this was not you, please contact support immediately.',
    ].join('\n');

    const html = `
        <div style="font-family: 'Noto Sans Thai', 'Segoe UI', Tahoma, Arial, sans-serif; color: #1f2937; line-height: 1.6;">
          <p>Hi ${displayName},</p>
          <p>Your account has been created successfully on <strong>${appName}</strong>.</p>
          <p>
            <a href="${appUrl}/login" style="display: inline-block; padding: 10px 18px; border-radius: 999px; background: #687EFF; color: #fff; text-decoration: none; font-weight: 600;">
              Sign In
            </a>
          </p>
          <p>If this was not you, please contact support immediately.</p>
        </div>
    `;

    await sendEmail({
        to: safeTo,
        subject,
        text,
        html,
    });
}

export async function sendPasswordChangedEmail({ to, name } = {}) {
    if (!to) throw new Error('Missing recipient email');
    const safeName = escapeHtml(String(name || '').trim() || 'ผู้เรียน');
    await sendEmail({
        to,
        subject: '[SkillUp] Your password was changed',
        text: `Hi ${String(name || 'Learner').trim() || 'Learner'},\n\nYour SkillUp password was changed. If this was not you, contact support immediately.`,
        html: `<p>สวัสดี ${safeName}</p><p>รหัสผ่าน SkillUp ของคุณถูกเปลี่ยนแล้ว</p><p>หากคุณไม่ได้ดำเนินการนี้ โปรดติดต่อฝ่ายสนับสนุนทันที</p>`,
    });
}

export async function sendEmailVerificationEmail({ to, name, verificationUrl } = {}) {
    const safeName = String(name || '').trim() || 'ผู้เรียน';
    const safeUrl = String(verificationUrl || '').trim();
    if (!to || !safeUrl) throw new Error('Verification email requires recipient and URL');
    await sendEmail({
        to,
        subject: 'ยืนยันอีเมลสำหรับ SkillUp',
        text: `สวัสดี ${safeName}\n\nกรุณายืนยันอีเมลภายใน 24 ชั่วโมง: ${safeUrl}\n\nหากคุณไม่ได้สมัครสมาชิก โปรดละเว้นอีเมลนี้`,
        html: `<p>สวัสดี ${escapeHtml(safeName)}</p><p>กรุณายืนยันอีเมลภายใน 24 ชั่วโมง</p><p><a href="${escapeHtml(safeUrl)}">ยืนยันอีเมล</a></p><p>หากคุณไม่ได้สมัครสมาชิก โปรดละเว้นอีเมลนี้</p>`,
    });
}

/**
 * Sent instead of a second account when someone registers with an email that
 * already has one. The register API answers the same either way, so only the
 * mailbox owner learns that the address is registered.
 */
export async function sendAccountExistsEmail({ to, name, loginUrl, resetUrl } = {}) {
    const safeName = String(name || '').trim() || 'ผู้เรียน';
    const safeLogin = String(loginUrl || '').trim();
    const safeReset = String(resetUrl || '').trim();
    if (!to || !safeLogin || !safeReset) throw new Error('Account-exists email requires recipient and URLs');
    await sendEmail({
        to,
        subject: 'คุณมีบัญชี SkillUp อยู่แล้ว',
        text: `สวัสดี ${safeName}\n\nมีการสมัครสมาชิกด้วยอีเมลนี้ แต่คุณมีบัญชีอยู่แล้ว\nเข้าสู่ระบบ: ${safeLogin}\nลืมรหัสผ่าน: ${safeReset}\n\nหากคุณไม่ได้เป็นผู้สมัคร โปรดละเว้นอีเมลนี้ บัญชีของคุณยังปลอดภัย`,
        html: `<p>สวัสดี ${escapeHtml(safeName)}</p><p>มีการสมัครสมาชิกด้วยอีเมลนี้ แต่คุณมีบัญชีอยู่แล้ว</p><p><a href="${escapeHtml(safeLogin)}">เข้าสู่ระบบ</a> · <a href="${escapeHtml(safeReset)}">ลืมรหัสผ่าน</a></p><p>หากคุณไม่ได้เป็นผู้สมัคร โปรดละเว้นอีเมลนี้ บัญชีของคุณยังปลอดภัย</p>`,
    });
}

export async function sendContactFormEmail({
    to,
    fullName,
    email,
    subject,
    message,
} = {}) {
    const safeTo = String(to || '').trim();
    if (!safeTo) {
        throw new Error('Missing recipient email');
    }

    const safeName = String(fullName || '').trim() || 'Anonymous';
    const safeFromEmail = String(email || '').trim();
    const safeSubject = String(subject || '').trim() || 'Contact form message';
    const safeMessage = String(message || '').trim();
    if (!safeMessage) {
        throw new Error('Missing message');
    }

    const appName = String(process.env.APP_NAME || 'SkillUp').trim();
    const mailSubject = `[${appName}] Contact: ${safeSubject}`;

    const text = [
        `Name: ${safeName}`,
        `Email: ${safeFromEmail || '-'}`,
        `Subject: ${safeSubject}`,
        '',
        safeMessage,
    ].join('\n');

    const html = `
        <div style="font-family: 'Noto Sans Thai', 'Segoe UI', Tahoma, Arial, sans-serif; color: #1f2937; line-height: 1.6;">
          <h2 style="margin: 0 0 10px 0;">New contact form message</h2>
          <p style="margin: 0 0 8px 0;"><strong>Name:</strong> ${safeName}</p>
          <p style="margin: 0 0 8px 0;"><strong>Email:</strong> ${safeFromEmail || '-'}</p>
          <p style="margin: 0 0 14px 0;"><strong>Subject:</strong> ${safeSubject}</p>
          <div style="padding: 12px; border-radius: 8px; background: #f8fafc; border: 1px solid #e5e7eb; white-space: pre-wrap;">${safeMessage}</div>
        </div>
    `;

    await sendEmail({
        to: safeTo,
        subject: mailSubject,
        text,
        html,
    });
}

export async function sendNewsletterSubscriptionNotification({
    notifyTo,
    subscriberEmail,
    source = 'footer',
} = {}) {
    const safeTo = String(notifyTo || '').trim();
    const safeSubscriberEmail = String(subscriberEmail || '').trim();
    if (!safeTo) {
        throw new Error('Missing newsletter notification recipient');
    }
    if (!safeSubscriberEmail) {
        throw new Error('Missing subscriber email');
    }

    const appName = String(process.env.APP_NAME || 'SkillUp').trim();
    const safeSource = String(source || '').trim() || 'footer';
    const subject = `[${appName}] New newsletter subscriber`;
    const text = [
        `A new newsletter subscription was received.`,
        '',
        `Email: ${safeSubscriberEmail}`,
        `Source: ${safeSource}`,
    ].join('\n');

    const html = `
        <div style="font-family: 'Noto Sans Thai', 'Segoe UI', Tahoma, Arial, sans-serif; color: #1f2937; line-height: 1.6;">
          <h2 style="margin: 0 0 10px 0;">New newsletter subscription</h2>
          <p style="margin: 0 0 8px 0;"><strong>Email:</strong> ${escapeHtml(safeSubscriberEmail)}</p>
          <p style="margin: 0;"><strong>Source:</strong> ${escapeHtml(safeSource)}</p>
        </div>
    `;

    await sendEmail({
        to: safeTo,
        subject,
        text,
        html,
    });
}

export async function sendEnrollmentSuccessEmail({
    to,
    learnerName,
    courseName,
    enrollmentStatus = 'in_progress',
    learnUrl = '',
    myLearningUrl = '',
} = {}) {
    const safeTo = String(to || '').trim();
    if (!safeTo) {
        throw new Error('Missing recipient email');
    }

    const appName = String(process.env.APP_NAME || 'SkillUp').trim();
    const displayName = String(learnerName || '').trim() || 'Learner';
    const safeCourseName = String(courseName || '').trim() || 'Course';
    const status = String(enrollmentStatus || '').trim().toLowerCase();
    const isPending = status === 'enrolled' || status === 'pending';
    const targetUrl = String((isPending ? myLearningUrl : learnUrl) || '').trim() || String(myLearningUrl || learnUrl || '').trim();
    const buttonLabel = isPending ? 'View My Learning' : 'Start Learning';
    const headline = isPending
        ? 'Enrollment received successfully'
        : 'Enrollment completed successfully';
    const bodyLine = isPending
        ? 'Your enrollment has been submitted and is waiting for approval. We will notify you once it is approved.'
        : 'You can start learning right away. Your progress will be saved automatically.';

    const subject = `[${appName}] ${isPending ? 'Enrollment submitted' : 'Enrollment successful'}: ${safeCourseName}`;
    const text = [
        `Hi ${displayName},`,
        '',
        headline,
        bodyLine,
        `Course: ${safeCourseName}`,
        ...(targetUrl ? ['', `Open: ${targetUrl}`] : []),
    ].join('\n');

    const escapedDisplayName = escapeHtml(displayName);
    const escapedCourseName = escapeHtml(safeCourseName);
    const escapedHeadline = escapeHtml(headline);
    const escapedBodyLine = escapeHtml(bodyLine);
    const escapedButtonLabel = escapeHtml(buttonLabel);
    const escapedTargetUrl = escapeHtml(targetUrl);

    const html = `
        <div style="font-family: 'Noto Sans Thai', 'Segoe UI', Tahoma, Arial, sans-serif; color: #1f2937; line-height: 1.6;">
          <p>Hi ${escapedDisplayName},</p>
          <p><strong>${escapedHeadline}</strong></p>
          <p>${escapedBodyLine}</p>
          <p style="margin: 0 0 10px 0;"><strong>Course:</strong> ${escapedCourseName}</p>
          ${targetUrl
        ? `<p>
            <a href="${escapedTargetUrl}" style="display: inline-block; padding: 10px 18px; border-radius: 999px; background: #687EFF; color: #fff; text-decoration: none; font-weight: 600;">
              ${escapedButtonLabel}
            </a>
          </p>`
        : ''}
        </div>
    `;

    await sendEmail({
        to: safeTo,
        subject,
        text,
        html,
    });
}

export async function sendCourseExpiryReminderEmail({
    to,
    learnerName,
    courseName,
    daysLeft = 3,
    learnDateTo = '',
    myLearningUrl = '',
} = {}) {
    const safeTo = String(to || '').trim();
    if (!safeTo) {
        throw new Error('Missing recipient email');
    }

    const appName = String(process.env.APP_NAME || 'SkillUp').trim();
    const displayName = String(learnerName || '').trim() || 'Learner';
    const safeCourseName = String(courseName || '').trim() || 'Course';
    const safeDaysLeft = Number(daysLeft);
    const normalizedDaysLeft = Number.isInteger(safeDaysLeft) && safeDaysLeft > 0 ? safeDaysLeft : 3;
    const safeLearnDateTo = String(learnDateTo || '').trim();
    const safeMyLearningUrl = String(myLearningUrl || '').trim();
    const dayLabel = normalizedDaysLeft === 1 ? 'day' : 'days';

    const subject = `[${appName}] Reminder: "${safeCourseName}" expires in ${normalizedDaysLeft} ${dayLabel}`;
    const text = [
        `Hi ${displayName},`,
        '',
        `This is a reminder that your learning access for "${safeCourseName}" will expire in ${normalizedDaysLeft} ${dayLabel}.`,
        ...(safeLearnDateTo ? [`Expiry date: ${safeLearnDateTo}`] : []),
        safeMyLearningUrl ? `Continue learning: ${safeMyLearningUrl}` : '',
    ].filter(Boolean).join('\n');

    const escapedDisplayName = escapeHtml(displayName);
    const escapedCourseName = escapeHtml(safeCourseName);
    const escapedLearnDateTo = escapeHtml(safeLearnDateTo);
    const escapedMyLearningUrl = escapeHtml(safeMyLearningUrl);

    const html = `
        <div style="font-family: 'Noto Sans Thai', 'Segoe UI', Tahoma, Arial, sans-serif; color: #1f2937; line-height: 1.6;">
          <p>Hi ${escapedDisplayName},</p>
          <p>
            This is a reminder that your learning access for
            <strong>"${escapedCourseName}"</strong>
            will expire in <strong>${normalizedDaysLeft} ${dayLabel}</strong>.
          </p>
          ${safeLearnDateTo ? `<p style="margin: 0 0 10px 0;"><strong>Expiry date:</strong> ${escapedLearnDateTo}</p>` : ''}
          ${safeMyLearningUrl
        ? `<p>
            <a href="${escapedMyLearningUrl}" style="display: inline-block; padding: 10px 18px; border-radius: 999px; background: #F87A53; color: #fff; text-decoration: none; font-weight: 600;">
              Continue Learning
            </a>
          </p>`
        : ''}
        </div>
    `;

    await sendEmail({
        to: safeTo,
        subject,
        text,
        html,
    });
}

export async function sendCriticalNotificationEmail({
    to,
    userName = '',
    title = '',
    message = '',
    type = 'SYSTEM_CRITICAL',
    category = 'SYSTEM',
    actionUrl = '',
    payload = null,
} = {}) {
    const safeTo = String(to || '').trim();
    if (!safeTo) {
        throw new Error('Missing recipient email');
    }

    const appName = String(process.env.APP_NAME || 'SkillUp').trim();
    const displayName = String(userName || '').trim() || 'User';
    const safeTitle = String(title || '').trim() || 'Critical notification';
    const safeMessage = String(message || '').trim() || '-';
    const safeType = String(type || 'SYSTEM_CRITICAL').trim();
    const safeCategory = String(category || 'SYSTEM').trim().toUpperCase();
    const safeActionUrl = String(actionUrl || '').trim();
    const safePayload = payload && typeof payload === 'object' ? payload : {};
    const safeCourseName = String(safePayload?.courseName || '').trim();
    const safeDaysLeft = Number(safePayload?.daysLeft);
    const safeLearnDateTo = String(safePayload?.learnDateTo || '').trim();
    const safeKind = String(safePayload?.kind || '').trim().toLowerCase();

    let subject = `[${appName}][CRITICAL] ${safeTitle}`;
    let bodyTitle = safeTitle;
    let bodyMessage = safeMessage;
    let ctaLabel = 'Open Notification';

    if (safeType.includes('ENROLLMENT_REJECTED') || safeKind === 'enrollment_rejected') {
        subject = `[${appName}][CRITICAL] Enrollment Rejected${safeCourseName ? `: ${safeCourseName}` : ''}`;
        bodyTitle = 'Enrollment Request Rejected';
        bodyMessage = safeCourseName
            ? `Your enrollment request for "${safeCourseName}" was rejected by an administrator.`
            : 'Your enrollment request was rejected by an administrator.';
        ctaLabel = 'View My Learning';
    } else if (safeType.includes('COURSE_EXPIR') || safeKind === 'course_expiring_soon') {
        const daysPart = Number.isInteger(safeDaysLeft) && safeDaysLeft > 0
            ? `${safeDaysLeft} day${safeDaysLeft === 1 ? '' : 's'}`
            : 'a few days';
        subject = `[${appName}][CRITICAL] Course Near Expiry${safeCourseName ? `: ${safeCourseName}` : ''}`;
        bodyTitle = 'Course Access Near Expiry';
        bodyMessage = safeCourseName
            ? `Your access to "${safeCourseName}" will expire in ${daysPart}.${safeLearnDateTo ? ` Expiry date: ${safeLearnDateTo}.` : ''}`
            : `Your course access will expire in ${daysPart}.${safeLearnDateTo ? ` Expiry date: ${safeLearnDateTo}.` : ''}`;
        ctaLabel = 'Continue Learning';
    } else if (
        safeType.includes('CERTIFICATE') ||
        safeKind.includes('certificate_')
    ) {
        subject = `[${appName}][CRITICAL] Certificate Action Required${safeCourseName ? `: ${safeCourseName}` : ''}`;
        bodyTitle = 'Certificate Status Update';
        bodyMessage = safeCourseName
            ? `Your certificate request for "${safeCourseName}" requires attention. Please review the latest status in your training results.`
            : 'Your certificate request requires attention. Please review the latest status in your training results.';
        ctaLabel = 'View Training Results';
    }

    const text = [
        `Hi ${displayName},`,
        '',
        `Priority: CRITICAL`,
        `Category: ${safeCategory}`,
        `Type: ${safeType}`,
        '',
        bodyTitle,
        bodyMessage,
        ...(safeMessage && safeMessage !== bodyMessage ? ['', `Details: ${safeMessage}`] : []),
        ...(safeActionUrl ? ['', `Open: ${safeActionUrl}`] : []),
    ].join('\n');

    const escapedDisplayName = escapeHtml(displayName);
    const escapedBodyTitle = escapeHtml(bodyTitle);
    const escapedBodyMessage = escapeHtml(bodyMessage);
    const escapedMessage = escapeHtml(safeMessage);
    const escapedType = escapeHtml(safeType);
    const escapedCategory = escapeHtml(safeCategory);
    const escapedActionUrl = escapeHtml(safeActionUrl);
    const escapedCtaLabel = escapeHtml(ctaLabel);

    const html = `
        <div style="font-family: 'Noto Sans Thai', 'Segoe UI', Tahoma, Arial, sans-serif; color: #1f2937; line-height: 1.6;">
          <p>Hi ${escapedDisplayName},</p>
          <p><strong style="color:#b91c1c;">Critical notification</strong></p>
          <p style="margin: 0 0 8px 0;"><strong>Title:</strong> ${escapedBodyTitle}</p>
          <p style="margin: 0 0 8px 0;"><strong>Category:</strong> ${escapedCategory}</p>
          <p style="margin: 0 0 8px 0;"><strong>Type:</strong> ${escapedType}</p>
          <div style="padding: 12px; border-radius: 8px; background: #fef2f2; border: 1px solid #fecaca; white-space: pre-wrap;">${escapedBodyMessage}</div>
          ${safeMessage && safeMessage !== bodyMessage
            ? `<p style="margin: 10px 0 0 0; color: #64748b;"><strong>Details:</strong> ${escapedMessage}</p>`
            : ''
        }
          ${safeActionUrl
        ? `<p style="margin-top: 14px;">
              <a href="${escapedActionUrl}" style="display: inline-block; padding: 10px 18px; border-radius: 999px; background: #b91c1c; color: #fff; text-decoration: none; font-weight: 600;">
                ${escapedCtaLabel}
              </a>
            </p>`
        : ''}
        </div>
    `;

    await sendEmail({
        to: safeTo,
        subject,
        text,
        html,
    });
}
