"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { signIn, signOut } from "next-auth/react";
import { useTranslations } from "next-intl";

import { getDesktopBridgeInfo } from "@src/lib/utils/requests";
import type { ApiResponse } from "@src/lib/utils/api-utils";
import ScenarlyLogo from "@public/images/scenarly.svg";
import layout from "../../utils/Layout.module.css";
import auth from "../auth/AuthPage.module.css";
import form from "../../utils/Form.module.css";

const PROVIDER_LABELS: Record<string, string> = {
    google: "Google",
    apple: "Apple",
};

const CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const OAUTH_STATE_PATTERN = /^[0-9a-f]{32,64}$/;

const parseLoopbackPort = (raw: string | null): number | null => {
    if (!raw || !/^\d+$/.test(raw)) return null;
    const port = Number(raw);
    return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : null;
};

type Stage = "loading" | "ready" | "redirecting" | "legacy" | "invalid";

/**
 * Bridge entry point for desktop/mobile OAuth.
 *
 * Three secure flows share this page:
 *   1. macOS/iOS in-app sheet & Android deep link (`native=1&codeChallenge=...&state=...`, RFC 8252):
 *      Auto-redirects to the provider; `/complete` returns a 60s single-use auth
 *      code straight into `scenarly://oauth-complete`.
 *   2. Windows/Linux loopback (`loopbackPort=<port>&codeChallenge=...&state=...`, RFC 8252):
 *      Auto-redirects to the provider; `/complete` returns the 60s single-use
 *      auth code straight to `http://127.0.0.1:<port>/callback`.
 *   3. External browser fallback (`bridgeId=...`, RFC 8628):
 *      Displays the matching `userCode` and waits for an explicit click.
 */
const DesktopOAuthStart = () => {
    const t = useTranslations("oauth");
    const searchParams = useSearchParams();
    const provider = searchParams.get("provider");
    const bridgeId = searchParams.get("bridgeId");
    const codeChallenge = searchParams.get("codeChallenge");
    const state = searchParams.get("state");
    const native = searchParams.get("native") === "1";
    const loopbackPort = parseLoopbackPort(searchParams.get("loopbackPort"));

    const hasValidProvider = Boolean(provider && Object.hasOwn(PROVIDER_LABELS, provider));
    const hasValidPkce = Boolean(
        codeChallenge &&
            state &&
            CODE_CHALLENGE_PATTERN.test(codeChallenge) &&
            OAUTH_STATE_PATTERN.test(state),
    );
    const isNativeDirectFlow = Boolean(hasValidProvider && hasValidPkce && (native || loopbackPort !== null));
    const hasLegacyNonce = Boolean(!bridgeId && !isNativeDirectFlow && searchParams.get("nonce"));
    const validBridgeParams = Boolean(hasValidProvider && bridgeId && !isNativeDirectFlow);

    const [stage, setStage] = useState<Stage>("loading");
    const [userCode, setUserCode] = useState<string | null>(null);
    const nativeStartedRef = useRef(false);

    // Direct RFC 8252 redirect (macOS/iOS sheet or Windows/Linux 127.0.0.1 loopback).
    useEffect(() => {
        if (!isNativeDirectFlow || !provider || !codeChallenge || !state || nativeStartedRef.current) return;
        nativeStartedRef.current = true;

        sessionStorage.removeItem("desktop-oauth-bridge-id");
        sessionStorage.setItem("desktop-oauth-native-challenge", codeChallenge);
        sessionStorage.setItem("desktop-oauth-native-state", state);

        if (loopbackPort !== null) {
            sessionStorage.setItem("desktop-oauth-loopback-port", String(loopbackPort));
            sessionStorage.removeItem("desktop-oauth-native");
        } else {
            sessionStorage.removeItem("desktop-oauth-loopback-port");
            sessionStorage.setItem("desktop-oauth-native", "1");
        }

        const callbackUrl =
            loopbackPort !== null
                ? "/desktop-oauth/complete?loopback=1"
                : "/desktop-oauth/complete?native=1";

        (async () => {
            await signOut({ redirect: false });
            await signIn(provider, { callbackUrl });
        })();
    }, [isNativeDirectFlow, provider, codeChallenge, state, loopbackPort]);

    // External-browser RFC 8628 bridge lookup.
    useEffect(() => {
        if (!validBridgeParams || !bridgeId) return;

        let cancelled = false;
        getDesktopBridgeInfo(bridgeId)
            .then(async (res) => {
                if (cancelled) return;
                if (!res.ok) {
                    setStage("invalid");
                    return;
                }
                const json = (await res.json()) as ApiResponse<{ userCode?: string }>;
                if (!json.data?.userCode) {
                    setStage("invalid");
                    return;
                }
                setUserCode(json.data.userCode);
                setStage("ready");
            })
            .catch(() => {
                if (!cancelled) setStage("invalid");
            });

        return () => {
            cancelled = true;
        };
    }, [validBridgeParams, bridgeId]);

    const effectiveStage: Stage = isNativeDirectFlow
        ? "redirecting"
        : hasLegacyNonce
          ? "legacy"
          : validBridgeParams
            ? stage
            : "invalid";

    const handleContinue = async () => {
        if (!provider || !bridgeId || effectiveStage !== "ready") return;
        setStage("redirecting");

        sessionStorage.removeItem("desktop-oauth-native-challenge");
        sessionStorage.removeItem("desktop-oauth-native-state");
        sessionStorage.removeItem("desktop-oauth-loopback-port");
        sessionStorage.removeItem("desktop-oauth-native");
        sessionStorage.setItem("desktop-oauth-bridge-id", bridgeId);

        const callbackUrl = `/desktop-oauth/complete?bridgeId=${encodeURIComponent(bridgeId)}`;
        // Drop any pre-existing browser session before starting OAuth so linking
        // to another account cannot trigger OAuthAccountNotLinked.
        await signOut({ redirect: false });
        await signIn(provider, { callbackUrl });
    };

    const providerLabel = provider ? PROVIDER_LABELS[provider] : "";
    const title = effectiveStage === "legacy" ? t("bridgeLegacyTitle") : t("bridgeTitle");

    return (
        <div className={layout.center_middle}>
            <div className={auth.authPage}>
                <ScenarlyLogo className={auth.authLogo} />
                <div className={auth.bridgeCard}>
                    <h1 className={auth.bridgeTitle}>{title}</h1>
                    <hr className={auth.divider} />
                    {effectiveStage === "loading" && (
                        <p className={auth.info}>{t("bridgeChecking")}</p>
                    )}
                    {effectiveStage === "legacy" && (
                        <p className={auth.info}>{t("bridgeLegacy")}</p>
                    )}
                    {effectiveStage === "invalid" && (
                        <p className={auth.info}>{t("bridgeInvalid")}</p>
                    )}
                    {effectiveStage === "redirecting" && (
                        <p className={auth.info}>
                            {t("bridgeRedirecting", { provider: providerLabel })}
                        </p>
                    )}
                    {effectiveStage === "ready" && userCode && (
                        <>
                            <p className={auth.info}>{t("bridgeConfirmCode")}</p>
                            <div className={auth.verificationCode}>{userCode}</div>
                            <div className={auth.actions}>
                                <button type="button" className={form.btn} onClick={handleContinue}>
                                    {t("bridgeContinueWith", { provider: providerLabel })}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

export default DesktopOAuthStart;
