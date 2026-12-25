"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { submitDesktopAuthCode, submitDesktopToken } from "@src/lib/utils/requests";
import type { ApiResponse } from "@src/lib/utils/api-utils";
import { NATIVE_OAUTH_CALLBACK_URL } from "@src/lib/desktop-auth";

import ScenarlyLogo from "@public/images/scenarly.svg";
import layout from "../../utils/Layout.module.css";
import auth from "../auth/AuthPage.module.css";

type Status = "working" | "done" | "error";

/**
 * Final step of the desktop/mobile OAuth bridge.
 *
 *   1. macOS/iOS/Android direct callback (`scenarly://oauth-complete?code=...&state=...`)
 *      or Windows/Linux loopback (`http://127.0.0.1:<port>/callback?code=...&state=...`):
 *      requests a 60s single-use authorization code and redirects immediately.
 *   2. External browser bridge fallback (`desktop-oauth-bridge-id` in sessionStorage):
 *      requires exact same-tab provenance written on `/start`'s button click
 *      and attaches the minted JWE to that pre-registered session.
 *   3. Plain web users returning from Apple `form_post`: redirects to `/projects`.
 */
const DesktopOAuthComplete = () => {
    const t = useTranslations("oauth");
    const searchParams = useSearchParams();
    const router = useRouter();
    const urlBridgeId = searchParams.get("bridgeId");
    const urlNative = searchParams.get("native") === "1" || searchParams.get("loopback") === "1";
    const [status, setStatus] = useState<Status>("working");
    const startedRef = useRef(false);

    useEffect(() => {
        if (startedRef.current) return;

        const nativeChallenge = sessionStorage.getItem("desktop-oauth-native-challenge");
        const nativeState = sessionStorage.getItem("desktop-oauth-native-state");
        const storedLoopbackPort = sessionStorage.getItem("desktop-oauth-loopback-port");
        const storedBridgeId = sessionStorage.getItem("desktop-oauth-bridge-id");

        // Plain web user signed in with Apple — no native/desktop bridge involved.
        if (!urlBridgeId && !urlNative && !storedBridgeId && !nativeChallenge) {
            router.replace("/projects");
            return;
        }

        startedRef.current = true;

        // 1. RFC 8252 direct callback (Apple sheet or Windows/Linux loopback).
        if (nativeChallenge && nativeState) {
            sessionStorage.removeItem("desktop-oauth-native-challenge");
            sessionStorage.removeItem("desktop-oauth-native-state");
            sessionStorage.removeItem("desktop-oauth-loopback-port");
            sessionStorage.removeItem("desktop-oauth-native");

            const loopbackPort =
                storedLoopbackPort && /^\d+$/.test(storedLoopbackPort)
                    ? Number(storedLoopbackPort)
                    : null;
            const validLoopback =
                loopbackPort !== null && loopbackPort >= 1024 && loopbackPort <= 65535;
            if (storedLoopbackPort && !validLoopback) {
                Promise.resolve().then(() => setStatus("error"));
                return;
            }

            submitDesktopAuthCode(nativeChallenge, nativeState)
                .then(async (res) => {
                    if (!res.ok) {
                        setStatus("error");
                        return;
                    }
                    const json = (await res.json()) as ApiResponse<{ code?: string; state?: string }>;
                    const code = json.data?.code;
                    const returnedState = json.data?.state;
                    if (!code || !returnedState) {
                        setStatus("error");
                        return;
                    }
                    setStatus("done");
                    const params = `code=${encodeURIComponent(code)}&state=${encodeURIComponent(returnedState)}`;
                    const callback = validLoopback
                        ? `http://127.0.0.1:${loopbackPort}/callback?${params}`
                        : `${NATIVE_OAUTH_CALLBACK_URL}?${params}`;
                    window.location.replace(callback);
                })
                .catch(() => setStatus("error"));
            return;
        }

        // 2. External browser bridge: refuse forged direct links without matching
        // same-tab sessionStorage provenance written on /start's Continue click.
        if (!storedBridgeId || (urlBridgeId && urlBridgeId !== storedBridgeId)) {
            Promise.resolve().then(() => setStatus("error"));
            return;
        }

        sessionStorage.removeItem("desktop-oauth-bridge-id");
        sessionStorage.removeItem("desktop-oauth-native");

        submitDesktopToken(storedBridgeId)
            .then((res) => setStatus(res.ok ? "done" : "error"))
            .catch(() => setStatus("error"));
    }, [urlBridgeId, urlNative, router]);

    const message =
        status === "working"
            ? t("bridgeFinishing")
            : status === "done"
              ? t("bridgeDone")
              : t("bridgeCompleteError");

    return (
        <div className={layout.center_middle}>
            <div className={auth.authPage}>
                <ScenarlyLogo className={auth.authLogo} />
                <div className={auth.bridgeCard}>
                    <h1 className={auth.bridgeTitle}>{t("bridgeTitle")}</h1>
                    <hr className={auth.divider} />
                    <p className={auth.info}>{message}</p>
                </div>
            </div>
        </div>
    );
};

export default DesktopOAuthComplete;
