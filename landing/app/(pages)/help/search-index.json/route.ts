import { getHelpSearchIndex } from "@lib/help";

// Written to out/help/search-index.json by the static export, and fetched the
// first time a search box is used: the /help one (see HelpSearch) and the app's
// Help tab (src/lib/help/help-search.ts). The CORS header only matters under
// `next dev`, where the app runs on another port; in production nginx sets it
// for everything under /help/.
export const dynamic = "force-static";

export function GET() {
    return Response.json(getHelpSearchIndex(), {
        headers: { "Access-Control-Allow-Origin": "*" },
    });
}
