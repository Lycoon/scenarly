import { auth } from "@src/auth";
import AdminShell from "@components/admin/AdminShell";
import StatsCards from "@components/admin/StatsCards";
import BuildUsage from "@components/admin/BuildUsage";
import LanguageUsage from "@components/admin/LanguageUsage";

export default async function AdminHomePage() {
    const session = await auth();
    const email = session?.user?.email ?? "";

    return (
        <AdminShell email={email} section="overview" title="Overview" subtitle="Platform-wide metrics">
            <StatsCards />
            <BuildUsage />
            <LanguageUsage />
        </AdminShell>
    );
}
