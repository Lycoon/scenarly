"use client";

import styles from "../Landing.module.css";
import Footer from "../Footer";

export default function PrivacyContent() {
    return (
        <div className={styles.pageWrapper}>
            <div className={styles.gradientBackground}></div>
            <div className={styles.pageContainer}>
                <h1 className={styles.pageTitle}>Privacy Policy</h1>

                <section>
                    <p className={styles.pageText}>
                        <i>Last updated December 26, 2026</i>
                    </p>
                    <p className={styles.pageText}>
                        We are committed to protecting the privacy and security of the people who use our screenwriting
                        software. This Privacy Policy explains what information we collect, how we use and store it, the
                        choices available to you, and the safeguards we put in place — whether you use Scenarly® offline
                        on desktop, sign in to synchronize with the cloud, or use Scenarly® in a web browser. Please
                        read this policy carefully. By using Scenarly® you accept the practices described below.
                    </p>
                </section>

                <section>
                    <h2 className={styles.pageSectionTitle}>Transparency</h2>
                    <p className={styles.pageText}>
                        At Scenarly®, we believe that trust is earned through radical transparency, not vague promises.
                        We understand that your creative work is your most valuable asset, and you deserve to know
                        exactly how it is handled, stored, and protected. To honor this commitment, we have made the
                        choice to be a source-available platform.
                    </p>
                </section>

                <section>
                    <h2 className={styles.pageSectionTitle}>Data residency</h2>
                    <p className={styles.pageText}>
                        Our core database, stored project assets, backups, and emails are hosted in the European
                        Union. Real-time collaboration rooms and optional third-party services (sign-in and payments)
                        operate as described below.
                    </p>
                    <ul>
                        <li className={styles.pageText}>
                            <b>User Accounts & Core Database</b> — Your identity, account details, and project
                            metadata are hosted on servers located in France, operated by OVHcloud.
                        </li>
                        <li className={styles.pageText}>
                            <b>Project Assets & Backups</b> — Stored screenplay snapshots, images, audio recordings,
                            and posters are kept in the <b>European Union (EU)</b> jurisdiction via Cloudflare R2.
                        </li>
                        <li className={styles.pageText}>
                            <b>Real-Time Collaboration</b> — Active cloud project state and live edits are
                            synchronized through Cloudflare Workers and Durable Objects.
                        </li>
                        <li className={styles.pageText}>
                            <b>Emailing & Communications</b> — Notifications, sign-in codes, and support exchanges are
                            managed through Zoho.eu within data centers located in Europe.
                        </li>
                    </ul>
                </section>

                <section>
                    <h2 className={styles.pageSectionTitle}>Information we collect</h2>
                    <p className={styles.pageText}>
                        We limit collection to the minimum required to deliver the service, including <b>account</b> and
                        <b> project</b> information. Scenarly® is passwordless — we do not store passwords. Signing in
                        is entirely optional, on desktop, mobile and in the browser alike, and is only needed to enable
                        cloud synchronization and collaboration features. The only sign-in methods available are a
                        one-time code sent to your e-mail address and OAuth sign-in with Apple or Google.
                    </p>
                    <p className={styles.pageText}>
                        Screenplays, user preferences, boards, notes and other creative content you create or edit in
                        Scenarly® whenever your project is synced to cloud.
                    </p>
                    <p className={styles.pageText}>
                        Technical and diagnostic data: minimal technical information necessary to operate, secure and
                        improve the product (for example, basic error reports). We do not collect advertising or
                        behavioral tracking data. Desktop use can be entirely offline and does not require an account,
                        signing in on desktop is optional and enables cloud synchronization.
                    </p>
                    <p className={styles.pageText}>
                        Dictation: Scenarly® does not run a speech recognition service of its own. Voice dictation uses
                        the speech engine built into your device or browser (such as Apple’s or Google’s). We never
                        receive or store your voice; only the resulting text typed into your script is saved.
                    </p>
                </section>

                <section>
                    <h2 className={styles.pageSectionTitle}>How we use your information</h2>
                    <p className={styles.pageText}>
                        We use the information we collect for the following purposes and only to the extent necessary:
                        To create and manage your Scenarly® account and to authenticate you. To provide cloud
                        synchronization between devices when you sign in. To enable collaboration features, but only
                        where you explicitly authorize sharing. To operate, maintain and improve Scenarly®, including
                        diagnosing and fixing errors and securing the service. To send you service notices about the
                        projects you own or collaborate on, such as notice that a project became read-only because its
                        owner’s Cloud plan ended, and of the date its media will be deleted. To respond to your
                        requests, support inquiries and legal obligations. We do not sell your personal data to third parties under any
                        circumstances.
                    </p>
                </section>

                <section>
                    <h2 className={styles.pageSectionTitle}>Sharing and disclosure</h2>
                    <p className={styles.pageText}>
                        No sale of data, no AI training. We do not sell, trade, or otherwise monetize user personal
                        data, and we do not use your screenplays or project content to train AI models or send them to
                        third-party AI services. Project files and screenplay content are never shared with other users
                        unless the project owner explicitly grants access. Project content is not transferred to
                        external third parties for commercial or marketing purposes. We may disclose information if
                        required by law, governmental request, or to protect the rights, property or safety of
                        Scenarly®, our users, or others — only to the extent required.
                    </p>
                    <p className={styles.pageText}>
                        To operate Scenarly®, we rely on the following service providers:
                    </p>
                    <ul>
                        <li className={styles.pageText}>
                            <b>OVHcloud</b> (France) — hosting for user accounts, project metadata, and the core
                            database.
                        </li>
                        <li className={styles.pageText}>
                            <b>Cloudflare</b> — object storage (R2, EU jurisdiction), real-time collaboration (Workers
                            and Durable Objects), and edge delivery.
                        </li>
                        <li className={styles.pageText}>
                            <b>Zoho.eu</b> (Europe) — transactional emails, sign-in codes, and support messages.
                        </li>
                        <li className={styles.pageText}>
                            <b>Stripe</b> — subscription billing on the web. We never see or store your full card
                            details.
                        </li>
                        <li className={styles.pageText}>
                            <b>Apple & Google</b> — optional OAuth sign-in, app distribution, and in-app subscription
                            billing through the App Store and Google Play.
                        </li>
                    </ul>
                    <p className={styles.pageText}>
                        Some of these providers (such as Cloudflare, Stripe, Apple, and Google) are headquartered in the
                        United States and operate globally under their own privacy policies and applicable data
                        protection safeguards.
                    </p>
                </section>

                <section>
                    <h2 className={styles.pageSectionTitle}>Security</h2>
                    <p className={styles.pageText}>
                        We apply reasonable technical and organizational measures to protect your personal data and
                        project content from unauthorized access, alteration, disclosure or destruction. All cloud and
                        collaboration communications are encrypted in transit using TLS, and stored data is protected
                        using provider-managed encryption at rest and strict access controls. As Scenarly® is
                        passwordless, we never store passwords that could be compromised. In the unlikely event of a
                        security breach affecting personal data, we will follow applicable law and promptly notify
                        affected users and authorities where required.
                    </p>
                </section>

                <section>
                    <h2 className={styles.pageSectionTitle}>Data retention</h2>
                    <p className={styles.pageText}>
                        We retain personal data for as long as necessary to provide Scenarly® services and as required
                        by law. In general: Account information is retained while your account is active and for a
                        limited period after account deletion to comply with legal obligations or to prevent fraud.
                        Project content stored in the cloud will be deleted upon request, subject to any backup or legal
                        hold obligations. Feel free to reach out to us through our contact form
                    </p>
                    <p className={styles.pageText}>
                        From December 10, 2026, when the Cloud plan of a project’s owner ends, the images and audio
                        recordings of the cloud projects they own are kept for 90 days and then permanently deleted
                        from our servers. We tell the owner and the project’s collaborators by e-mail beforehand, as
                        described in section 9 of our <a href="/terms">Terms of Service</a>. The text of those
                        projects and their saved versions are kept until the project or the owner’s account is
                        deleted.
                    </p>
                    <p className={styles.pageText}>
                        When an invited user uploads assets to a shared project, those assets become part of the
                        project owner workspace storage quota. Deleting your personal user account will erase
                        your personal profile and account credentials, but assets uploaded to shared projects will
                        remain part of the project workspace to prevent breaking collaborative work.
                    </p>
                </section>

                <section>
                    <h2 className={styles.pageSectionTitle}>Your Rights</h2>
                    <p className={styles.pageText}>
                        Where applicable (for example under the GDPR), you have rights in relation to your personal
                        data, including the right to: Access the personal data we hold about you. Request correction of
                        inaccurate information. Request deletion of your personal data (subject to contractual or legal
                        retention obligations). Request portability of your personal data in a commonly used format.
                        Object to or restrict certain processing activities. Withdraw consent where processing is based
                        on consent.
                    </p>
                    <p className={styles.pageText}>
                        Once authenticated, you can reclaim a copy of your personal data or delete your account
                        directly from your profile section within the app. If you are unable to access your account,
                        you may request access to or deletion of your personal data by contacting us at:
                        contact@scenarly.com. We will respond within the timeframe required by applicable law.
                    </p>
                </section>

                <section>
                    <h2 className={styles.pageSectionTitle}>Changes to This Policy</h2>
                    <p className={styles.pageText}>
                        We may update this Privacy Policy from time to time to reflect changes in our practices or legal
                        requirements. We will post the revised policy within the application and on our website and
                        update the “Last updated” date. Significant changes will be communicated by appropriate means.
                    </p>
                </section>
            </div>
            <Footer />
        </div>
    );
}
