import { Metadata } from "next";

import { HelpIndexView } from "@components/home/help/HelpViews";
import { HELP_UI } from "@lib/help-ui";

export const metadata: Metadata = {
    title: `${HELP_UI.en.pageTitle} | Scenarly®`,
    description: HELP_UI.en.pageDescription,
};

export default function HelpPage() {
    return <HelpIndexView locale="en" />;
}
