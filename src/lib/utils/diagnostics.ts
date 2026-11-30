import { isTauri } from "@tauri-apps/api/core";
import { osName } from "./platform";

/**
 * What this build and shell are, read the same way by the About tab (to show
 * them) and the Help tab's support form (to attach them to a request).
 * Client-only: the platform reads the user agent and Tauri's globals.
 */

export const REPO_URL = "https://github.com/Lycoon/scriptio";

export const appVersion = () => process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";

export const buildId = () => process.env.NEXT_PUBLIC_COMMIT_SHA ?? "local";

/** The commit this build came from, or null for a local build. */
export const commitUrl = () => {
    const id = buildId();
    return id === "local" ? null : `${REPO_URL}/commit/${id}`;
};

/** Which shell is running the app, e.g. "Windows app" / "iOS app" / "Web · macOS". */
export const platformLabel = (): string => {
    const os = osName();
    if (!isTauri()) return os ? `Web · ${os}` : "Web";
    return os ? `${os} app` : "Desktop app";
};
