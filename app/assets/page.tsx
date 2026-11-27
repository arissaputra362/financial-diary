import type { Metadata } from "next";
import { AppShell } from "@/components/layout/AppShell";
import { AssetsPageView, type AssetTab } from "@/components/assets/AssetsPageView";

export const metadata: Metadata = {
  title: "Aset — Financial Diary",
  description: "Emas dan target tabungan keluarga",
};

export default async function AssetsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const query = await searchParams;
  const rawTab = typeof query.tab === "string" ? query.tab.toLowerCase() : undefined;
  const tab: AssetTab = rawTab === "tabungan" ? "tabungan" : "emas";

  return (
    <AppShell>
      <AssetsPageView key={tab} initialTab={tab} />
    </AppShell>
  );
}
