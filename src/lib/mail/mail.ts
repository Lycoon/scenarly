import nodemailer, { SendMailOptions } from "nodemailer";
import * as fs from "fs";
import { BASE_URL } from "../utils/constants";
import { logger } from "../utils/logger";
import { maskEmail } from "../utils/misc";
import { MEDIA_RETENTION_DAYS, type NoticeProjects } from "../cloud-lapse";
import hogan from "hogan.js";

const transporter = nodemailer.createTransport({
    pool: true,
    host: process.env.SMTP_HOST,
    port: process.env.SMTP_PORT,
    secure: true,
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_SECRET,
    },
});

/**
 * `label` names the mail in the log, because the subject cannot: it may carry
 * a sign-in code. The error is reduced to named fields for the same reason.
 */
const logFailure = (label: string, to: string, err: unknown) => {
    const { code, responseCode, message } = err as NodeJS.ErrnoException & { responseCode?: number };
    logger.error("[Mail] Failed to send", { mail: label, to: maskEmail(to), code, responseCode, error: message });
};

/**
 * Mail is best-effort: it neither blocks its caller nor fails it, so this is
 * the one place a failed send surfaces.
 */
const deliver = (label: string, options: SendMailOptions & { to: string }) => {
    transporter.sendMail(options).catch((err) => logFailure(label, options.to, err));
};

export const sendProjectInviteEmail = async (email: string, projectTitle: string, token: string) => {
    const link = `${BASE_URL}/api/projects/accept-invite?token=${token}`;
    const content = `You have been invited to join project '${projectTitle}' as a collaborator. Click the button below to accept the invite.`;

    sendFormattedEmail(email, "Project Invitation", "Project Invitation", content, "Join project", link);
};

/**
 * Notification only — deliberately carries no download link. The archive is
 * fetched from the account settings by the signed-in user, so this mail is
 * worth nothing to anyone who intercepts it, and it lets the account holder
 * spot an export they never asked for.
 */
export const sendDataExportEmail = async (email: string) => {
    const content = `Your personal data export is ready. Open Scenarly and go to Settings > Account > Profile to download the archive containing your account information and project memberships. You have 7 days to download it. If you did not request this export, someone may have access to your account — change how you sign in and contact us.`;

    sendFormattedEmail(email, "Your data export", "Your data export is ready", content, "Open Scenarly", BASE_URL);
};

/**
 * The code leads the subject so it shows in the notification, where mail
 * apps also offer to fill it in. No link: the code is typed where it was asked for.
 */
export const sendSignInCodeEmail = async (email: string, code: string) => {
    const content = `Enter this code in Scenarly to sign in. It expires in 10 minutes and works once. Never share it: Scenarly will never ask you for it.`;

    sendFormattedEmail(email, "Your sign-in code", `${code} is your Scenarly sign-in code`, content, null, null, code);
};

/** Coverage: a review landed on the author's submission. Carries no review text. */
export const sendReviewReceivedEmail = async (email: string, submissionTitle: string, submissionId: string) => {
    const link = `${BASE_URL}/community/submissions/${submissionId}`;
    const content = `A new review of '${submissionTitle}' has arrived on Coverage. Read it, then tell the reviewer whether it was useful — that is what keeps the exchange honest.`;

    sendFormattedEmail(email, "New review", "You received a review", content, "Read the review", link);
};

/** Coverage: the reviewer's claim expires in about two days. */
export const sendClaimExpiringEmail = async (email: string, submissionTitle: string, deadline: Date) => {
    const link = `${BASE_URL}/community/coverage/review`;
    const content = `Your review of '${submissionTitle}' is due on ${deadline.toUTCString()}. Submit it before then to earn your ticket; after the deadline the claim expires and this script cannot be claimed again.`;

    sendFormattedEmail(email, "Review due soon", "Your review is due soon", content, "Finish the review", link);
};

/** Coverage: a saved draft was sent automatically once the 7-day floor passed. */
export const sendDraftAutoSubmittedEmail = async (email: string, submissionTitle: string) => {
    const link = `${BASE_URL}/community/coverage`;
    const content = `Your saved review of '${submissionTitle}' was sent to its author now that the 7-day waiting period is over, and your ticket has been added. You can pick another script whenever you like.`;

    sendFormattedEmail(email, "Review sent", "Your review was sent", content, "Open Coverage", link);
};

const TERMS_URL = `${process.env.NEXT_PUBLIC_API_URL || "https://scenarly.com"}/terms`;

/** "1 October 2026": dates in these mails are days, counted in UTC like the server does. */
const formatDay = (date: Date) =>
    date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/**
 * Confirmation of a Stripe subscription, which the law requires on a durable
 * medium after the purchase: what was bought, how it renews and ends, and the
 * right of withdrawal with its deadline. App Store purchases are confirmed by Apple.
 */
export const sendSubscriptionConfirmationEmail = async (
    email: string,
    details: { planName: string; price: string; period: "month" | "year"; renewsOn: Date; withdrawUntil: Date },
) => {
    const { planName, price, period, renewsOn, withdrawUntil } = details;
    const content = [
        `Thank you for subscribing to Scenarly ${planName}. Your subscription is active.`,
        `Price: ${price} per ${period}, paid today. It renews automatically on ${formatDay(renewsOn)} and every ${period} after that, until you cancel it. You can cancel at any time from your account settings in Scenarly; the plan then stays active until the end of the period you paid for.`,
        `Right of withdrawal: if you are a consumer in the European Union, you can withdraw from this subscription until ${formatDay(withdrawUntil)} included, without giving a reason, with the "Withdraw from contract" button in your account settings or by writing to contact@scenarly.com. As you asked for ${planName} to start immediately, you are then refunded the amount paid minus the days already used.`,
        `Seller: Hugo Bois EI (Arko Logic), 46 rue de la Saussière, 92100 Boulogne-Billancourt, France. SIREN 994 900 512. Your receipt and invoice come in a separate email. The Terms of Service you accepted are at ${TERMS_URL}.`,
    ].join("\n\n");

    sendFormattedEmail(email, "Welcome to " + planName, `Your Scenarly ${planName} subscription`, content, "Read the Terms of Service", TERMS_URL);
};

/**
 * Confirmation of a cancellation made in the app, which the law requires
 * (Code de la consommation, L.215-1-1): when the contract ends and what that
 * changes. `withdrawUntil` is set while the withdrawal period is still open.
 */
export const sendCancellationConfirmationEmail = async (
    email: string,
    details: { planName: string; at: Date; endsOn: Date; withdrawUntil: Date | null },
) => {
    const { planName, at, endsOn, withdrawUntil } = details;
    const content = [
        `We received the cancellation of your Scenarly ${planName} subscription on ${at.toUTCString()}. It will not renew, and nothing more will be charged.`,
        `${planName} stays active until ${formatDay(endsOn)}. After that, the cloud projects you own become read-only for you and your collaborators: everyone can still open, export and keep a copy of them, but no one can edit them. Their images and audio recordings are kept for ${MEDIA_RETENTION_DAYS} days, then deleted; the scripts themselves are kept. You can reactivate the subscription from your account settings until then, or at any time later to edit your projects again.`,
        ...(withdrawUntil
            ? [
                  `You can also still withdraw until ${formatDay(withdrawUntil)} included: ${planName} would then end right away and the unused days would be refunded.`,
              ]
            : []),
    ].join("\n\n");

    sendFormattedEmail(email, "Subscription cancelled", "Your cancellation is confirmed", content, "Open Scenarly", BASE_URL);
};

/** "'Pilot' and 'Draft 2'", as the lapse notices name the projects. */
const listTitles = (titles: string[]) => {
    const quoted = titles.map((title) => `'${title}'`);
    return quoted.length < 2 ? quoted.join("") : `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
};

/**
 * The owner's Cloud plan has ended and the projects they own are now read-only
 * (see cloud-lapse-service). Sent once, whichever store billed the plan.
 */
export const sendCloudLapsedOwnerEmail = async (
    email: string,
    { titles, mediaTitles }: NoticeProjects,
    mediaDeletesAt: Date,
) => {
    const content = [
        `Your Scenarly Cloud plan has ended, so the cloud projects you own are now read-only for you and your collaborators: ${listTitles(titles)}. Everyone can still open them, export them and keep a copy on their device, but no one can edit them.`,
        ...(mediaTitles.length > 0
            ? [
                  `The images and audio recordings of ${listTitles(mediaTitles)} will be deleted on ${formatDay(mediaDeletesAt)}. The scripts themselves are kept.`,
              ]
            : []),
        `To edit again, renew Cloud from your account settings. You can also hand a project to a collaborator who has Cloud, from its settings: it then stays editable for the whole team.`,
    ].join("\n\n");

    sendFormattedEmail(email, "Cloud plan ended", "Your cloud projects are now read-only", content, "Open Scenarly", BASE_URL);
};

/** A collaborator's side of the lapse: the project they work on went read-only. */
export const sendCloudLapsedCollaboratorEmail = async (
    email: string,
    { titles, mediaTitles }: NoticeProjects,
    mediaDeletesAt: Date,
) => {
    const content = [
        `The owner of ${listTitles(titles)} no longer has a Scenarly Cloud plan, so ${titles.length > 1 ? "these projects are" : "this project is"} now read-only. You can still open and export ${titles.length > 1 ? "them" : "it"}.`,
        mediaTitles.length > 0
            ? `The images and audio recordings of ${listTitles(mediaTitles)} will be deleted on ${formatDay(mediaDeletesAt)}. To keep everything, media included, open the project and choose "Keep a local copy" before then.`
            : `To keep a copy you can edit, open the project and choose "Keep a local copy".`,
    ].join("\n\n");

    sendFormattedEmail(email, "Project now read-only", "A project you work on is now read-only", content, "Open Scenarly", BASE_URL);
};

/** A reminder that a lapsed owner's media goes on `mediaDeletesAt`; collaborators get only the last one. */
export const sendCloudMediaReminderEmail = async (
    email: string,
    titles: string[],
    mediaDeletesAt: Date,
    isOwner: boolean,
) => {
    const day = formatDay(mediaDeletesAt);
    const content = isOwner
        ? [
              `Your Scenarly Cloud plan has ended, and the images and audio recordings of ${listTitles(titles)} will be deleted on ${day}. The scripts themselves are kept.`,
              `To keep them, renew Cloud from your account settings, hand the project to a collaborator who has Cloud, or open it and choose "Keep a local copy".`,
          ].join("\n\n")
        : `The images and audio recordings of ${listTitles(titles)} will be deleted on ${day}, as the owner no longer has a Scenarly Cloud plan. To keep them, open the project and choose "Keep a local copy" before then.`;

    sendFormattedEmail(email, "Media deletion on " + day, `Project media will be deleted on ${day}`, content, "Open Scenarly", BASE_URL);
};

/** A Stripe subscription ended with the account it belonged to. */
export const sendDeletionCancellationEmail = async (email: string, planName: string, at: Date) => {
    const content = `Your Scenarly account was deleted on ${at.toUTCString()}, and with it your Scenarly ${planName} subscription ended. It will not renew and nothing more will be charged. As stated when you deleted your account, the rest of the period already paid is not refunded.`;

    sendFormattedEmail(email, "Subscription ended", "Your subscription has ended", content, "Visit Scenarly", BASE_URL);
};

/**
 * Acknowledgment of a withdrawal, which the law requires on a durable medium
 * without delay: it names the contract and the date and time it was received.
 */
export const sendWithdrawalConfirmationEmail = async (email: string, planName: string, at: Date, refund: string) => {
    const content = `We received your withdrawal from your Scenarly ${planName} subscription on ${at.toUTCString()}. Your subscription has ended and will not renew. ${refund} will be refunded to your original payment method within 14 days, usually within 5 to 10 business days. Keep this email as the acknowledgment of your withdrawal.`;

    sendFormattedEmail(email, "Withdrawal confirmed", "Your withdrawal is confirmed", content, "Open Scenarly", BASE_URL);
};

/** Something support has to finish by hand. */
export const sendInternalAlertEmail = async (subject: string, text: string) => {
    deliver("Internal alert", {
        from: "Scenarly <no-reply@scenarly.com>",
        to: "contact@scenarly.com",
        subject: `[Alert] ${subject}`,
        text,
    });
};

const sendFormattedEmail = async (
    email: string,
    welcomeMessage: string,
    subject: string,
    bodyText: string,
    buttonText: string | null,
    link: string | null,
    code: string | null = null,
) => {
    try {
        const template = fs.readFileSync("./src/lib/mail/template.html").toString();
        const signature = fs.readFileSync("./src/lib/mail/signature.html").toString();
        const compiled = hogan.compile(template);
        const rendered = compiled.render({
            bodyText,
            buttonText,
            welcomeMessage,
            link,
            code,
            // Shown as two groups of three, which are easier to hold in mind; the
            // gap is a small space, so a copied code still pastes (the form drops it).
            codeHead: code?.slice(0, 3),
            codeTail: code?.slice(3),
            signature,
        });

        deliver(welcomeMessage, {
            from: "Scenarly <no-reply@scenarly.com>",
            to: email,
            subject,
            html: rendered,
            text: code ? `${code.slice(0, 3)} ${code.slice(3)}\n\n${bodyText}` : bodyText,
        });
    } catch (err) {
        logFailure(welcomeMessage, email, err);
    }
};

/**
 * Everything a form sender typed goes through this before it is put in an HTML
 * mail: unescaped, a message could render links or markup in the support inbox
 * that look like they came from us.
 */
const escapeHtml = (value: string) =>
    value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

const htmlParagraphs = (value: string) => escapeHtml(value).replace(/\n/g, "<br>");

export const sendContactEmail = async (email: string, reason: string, message: string) => {
    const html = `
        <h2>New Contact Form Submission</h2>
        <p><strong>From:</strong> ${escapeHtml(email)}</p>
        <p><strong>Reason:</strong> ${escapeHtml(reason)}</p>
        <p><strong>Message:</strong></p>
        <p>${htmlParagraphs(message)}</p>
    `;
    const text = `From: ${email}\nReason: ${reason}\nMessage:\n${message}`;
    deliver("Contact form", {
        from: "Scenarly Form <no-reply@scenarly.com>",
        replyTo: email,
        to: "contact@scenarly.com",
        subject: `[Contact] ${reason}`,
        html,
        text,
    });
};

export type SupportRequestMail = {
    reference: string;
    email: string;
    category: string;
    message: string;
    /** Label → value rows describing the account and the client, in display order. */
    details: [string, string][];
};

/**
 * A support request from a signed-in user. The reference leads the subject so a
 * reply thread can be found by it, and reply-to is the account's address, so
 * answering the mail answers the user.
 */
export const sendSupportRequestEmail = async ({ reference, email, category, message, details }: SupportRequestMail) => {
    const rows = details
        .map(([label, value]) => `<tr><td><strong>${escapeHtml(label)}</strong></td><td>${escapeHtml(value)}</td></tr>`)
        .join("");
    const html = `
        <h2>Support request ${escapeHtml(reference)}</h2>
        <p><strong>From:</strong> ${escapeHtml(email)}</p>
        <p><strong>Category:</strong> ${escapeHtml(category)}</p>
        <p><strong>Message:</strong></p>
        <p>${htmlParagraphs(message)}</p>
        <h3>Details</h3>
        <table cellpadding="4">${rows}</table>
    `;
    const text = [
        `Support request ${reference}`,
        `From: ${email}`,
        `Category: ${category}`,
        "",
        message,
        "",
        "Details:",
        ...details.map(([label, value]) => `${label}: ${value}`),
    ].join("\n");
    deliver("Support request", {
        from: "Scenarly Support <no-reply@scenarly.com>",
        replyTo: email,
        to: "contact@scenarly.com",
        subject: `[Support ${reference}] ${category}`,
        html,
        text,
    });
};
