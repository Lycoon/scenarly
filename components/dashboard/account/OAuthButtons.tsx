"use client";

import { useEffect, useRef, useState } from "react";
import { signIn } from "next-auth/react";
import { isTauri } from "@tauri-apps/api/core";
import { useTranslations } from "next-intl";
import { useDesktopBridgeAuth } from "@src/lib/utils/hooks";
import { isAppleStoreBuild } from "@src/lib/apple-iap";
import { osName } from "@src/lib/utils/platform";
import { signInWithAppleCredential } from "@src/lib/utils/requests";

import GoogleIcon from "@components/icons/GoogleIcon";
import AppleIcon from "@components/icons/AppleIcon";

import sharedStyles from "../project/ProjectSettings.module.css";
import styles from "./AuthForm.module.css";

type Provider = "google" | "apple";

type Props = {
    callbackUrl?: string;
};

/**
 * Google and Apple sign-in, by four routes:
 *
 *  - Web: Auth.js, in this page.
 *  - Windows and Linux apps: RFC 8252 temporary `127.0.0.1:0` loopback callback.
 *  - Android app: RFC 8252 `scenarly://oauth-complete` deep-link callback.
 *  - macOS and iOS apps, which App Review does not let leave the app: Apple
 *    through the system's own sheet, Google through `ASWebAuthenticationSession`
 *    intercepting `scenarly://oauth-complete`.
 */
const OAuthButtons = ({ callbackUrl = "/projects" }: Props) => {
    const { completeBridgeAuth, acceptDesktopToken } = useDesktopBridgeAuth();
    const t = useTranslations("oauth");
    const tAuth = useTranslations("auth");
    const [pendingProvider, setPendingProvider] = useState<Provider | null>(null);
    const [pendingCode, setPendingCode] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const waitAbortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        return () => {
            waitAbortRef.current?.abort();
        };
    }, []);

    /** Apple's system sheet. Closing it is not an error: the buttons just come back. */
    const signInWithAppleSheet = async () => {
        const { requestAppleCredential } = await import("@src/lib/desktop-auth");
        const credential = await requestAppleCredential();
        if (!credential) return;

        const token = await signInWithAppleCredential(credential);
        if (!token) throw new Error("The server refused the Apple credential");
        await acceptDesktopToken(token);
    };

    const signInThroughBridge = async (provider: Provider, inApp: boolean) => {
        const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";

        // macOS & iOS: ASWebAuthenticationSession intercepts the callback URL
        // directly (RFC 8252), so no polling, no verification code, and no extra
        // confirmation click are needed.
        if (inApp) {
            const { generatePkceParams, openWebAuthSession, exchangeDesktopAuthCode } = await import(
                "@src/lib/desktop-auth"
            );
            const { codeVerifier, codeChallenge, state } = await generatePkceParams();
            const startUrl = `${apiBase}/desktop-oauth/start?provider=${provider}&native=1&codeChallenge=${encodeURIComponent(codeChallenge)}&state=${encodeURIComponent(state)}`;

            const callbackUrl = await openWebAuthSession(startUrl);
            if (!callbackUrl) return "aborted" as const;

            const parsed = new URL(callbackUrl);
            const code = parsed.searchParams.get("code");
            const returnedState = parsed.searchParams.get("state");
            if (!code || returnedState !== state) {
                throw new Error("Invalid OAuth callback state or missing code");
            }

            const token = await exchangeDesktopAuthCode(code, codeVerifier);
            await acceptDesktopToken(token);
            return "success" as const;
        }

        // Windows & Linux: temporary 127.0.0.1:0 loopback callback (RFC 8252),
        // also zero extra clicks, zero code box, and zero polling.
        const os = osName();
        if (os === "Windows" || os === "Linux") {
            const {
                generatePkceParams,
                startLoopbackOAuth,
                waitLoopbackOAuth,
                cancelLoopbackOAuth,
                exchangeDesktopAuthCode,
            } = await import("@src/lib/desktop-auth");
            const { codeVerifier, codeChallenge, state } = await generatePkceParams();
            const port = await startLoopbackOAuth();

            try {
                const startUrl = `${apiBase}/desktop-oauth/start?provider=${provider}&loopbackPort=${port}&codeChallenge=${encodeURIComponent(codeChallenge)}&state=${encodeURIComponent(state)}`;
                const { openUrl } = await import("@tauri-apps/plugin-opener");
                await openUrl(startUrl);

                const query = await waitLoopbackOAuth();
                if (!query) return "aborted" as const;

                const params = new URLSearchParams(query);
                const code = params.get("code");
                const returnedState = params.get("state");
                if (!code || returnedState !== state) {
                    throw new Error("Invalid OAuth callback state or missing code");
                }

                const token = await exchangeDesktopAuthCode(code, codeVerifier);
                await acceptDesktopToken(token);
                return "success" as const;
            } catch (err) {
                await cancelLoopbackOAuth();
                if (err === "timeout") return "timeout" as const;
                throw err;
            }
        }

        // Android: RFC 8252 deep-link callback (`scenarly://oauth-complete`),
        // also zero extra clicks, zero code box, and zero server polling.
        if (os === "Android") {
            const {
                generatePkceParams,
                takeAndroidOAuthCallback,
                waitForAndroidOAuthCallback,
                exchangeDesktopAuthCode,
            } = await import("@src/lib/desktop-auth");

            // Drop any stale buffered callback before starting a fresh sign-in.
            await takeAndroidOAuthCallback().catch(() => {});

            const { codeVerifier, codeChallenge, state } = await generatePkceParams();
            const startUrl = `${apiBase}/desktop-oauth/start?provider=${provider}&native=1&codeChallenge=${encodeURIComponent(codeChallenge)}&state=${encodeURIComponent(state)}`;

            waitAbortRef.current?.abort();
            const abortController = new AbortController();
            waitAbortRef.current = abortController;

            try {
                const { openUrl } = await import("@tauri-apps/plugin-opener");
                await openUrl(startUrl);

                const callbackUrl = await waitForAndroidOAuthCallback({
                    signal: abortController.signal,
                });
                if (!callbackUrl) {
                    return abortController.signal.aborted ? ("aborted" as const) : ("timeout" as const);
                }

                const parsed = new URL(callbackUrl);
                const code = parsed.searchParams.get("code");
                const returnedState = parsed.searchParams.get("state");
                if (!code || returnedState !== state) {
                    throw new Error("Invalid OAuth callback state or missing code");
                }

                const token = await exchangeDesktopAuthCode(code, codeVerifier);
                await acceptDesktopToken(token);
                return "success" as const;
            } finally {
                if (waitAbortRef.current === abortController) {
                    waitAbortRef.current = null;
                }
            }
        }

        // Fallback for any older/unexpected environment: PKCE + userCode
        // confirmation polling bridge (RFC 8628).
        const { initDesktopBridge } = await import("@src/lib/desktop-auth");
        const { bridgeId, userCode, codeVerifier } = await initDesktopBridge();
        const bridgeUrl = `${apiBase}/desktop-oauth/start?provider=${provider}&bridgeId=${encodeURIComponent(bridgeId)}`;

        setPendingCode(userCode);
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(bridgeUrl);
        return completeBridgeAuth(bridgeId, codeVerifier);
    };

    const startOAuth = async (provider: Provider) => {
        setError(null);

        if (!isTauri()) {
            await signIn(provider, { callbackUrl });
            return;
        }

        setPendingProvider(provider);
        setPendingCode(null);
        try {
            const inApp = isAppleStoreBuild();
            if (inApp && provider === "apple") {
                await signInWithAppleSheet();
            } else {
                const result = await signInThroughBridge(provider, inApp);
                if (result === "timeout") setError(t("timeout"));
            }
        } catch (err) {
            console.error("[OAuthButtons] Desktop OAuth failed:", err);
            setError(t("error"));
        } finally {
            setPendingProvider(null);
            setPendingCode(null);
        }
    };

    // The Apple apps never send anyone to a browser, so they do not say they wait for one.
    const waitingLabel = pendingProvider && isAppleStoreBuild() ? tAuth("verifying") : t("waiting");

    return (
        <>
            <div className={styles.divider}>{t("orContinueWith")}</div>
            <div className={styles.oauthGroup}>
                <button
                    type="button"
                    className={`${sharedStyles.formBtn} ${styles.oauthBtn}`}
                    onClick={() => startOAuth("google")}
                    disabled={pendingProvider !== null}
                >
                    <GoogleIcon size={18} />
                    {pendingProvider === "google" ? waitingLabel : t("continueWithGoogle")}
                </button>
                <button
                    type="button"
                    className={`${sharedStyles.formBtn} ${styles.oauthBtn}`}
                    onClick={() => startOAuth("apple")}
                    disabled={pendingProvider !== null}
                >
                    <AppleIcon size={18} />
                    {pendingProvider === "apple" ? waitingLabel : t("continueWithApple")}
                </button>
            </div>
            {pendingCode && (
                <div className={styles.bridgeCodeBox} aria-live="polite">
                    <span className={styles.bridgeCodeValue}>{pendingCode}</span>
                </div>
            )}
            {error && <div className={`${styles.message} ${styles.error}`}>{error}</div>}
        </>
    );
};

export default OAuthButtons;
