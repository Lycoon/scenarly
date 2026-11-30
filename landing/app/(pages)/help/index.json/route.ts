import { getHelpIndex } from "@lib/help";

// Written to out/help/index.json by the static export. The CORS header only
// matters under `next dev`, where the app runs on another port; in production
// nginx sets it for everything under /help/.
export const dynamic = "force-static";

export function GET() {
    return Response.json(getHelpIndex(), { headers: { "Access-Control-Allow-Origin": "*" } });
}
