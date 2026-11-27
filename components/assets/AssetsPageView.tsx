"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/SegmentedControl";
import { GoldPageView } from "@/components/gold/GoldPageView";
import { GoalsPageView } from "@/components/goals/GoalsPageView";

export type AssetTab = "emas" | "tabungan";

const ASSET_TAB_OPTIONS: ReadonlyArray<SegmentedOption<AssetTab>> = [
  {
    value: "emas",
    label: "Emas",
    id: "assets-tab-emas",
    ariaControls: "assets-tabpanel-emas",
  },
  {
    value: "tabungan",
    label: "Tabungan",
    id: "assets-tab-tabungan",
    ariaControls: "assets-tabpanel-tabungan",
  },
];

export interface AssetsPageViewProps {
  initialTab?: AssetTab;
}

export function AssetsPageView({ initialTab = "emas" }: AssetsPageViewProps) {
  const router = useRouter();
  const [tab, setTab] = useState<AssetTab>(initialTab);
  const [addOpen, setAddOpen] = useState(false);

  const handleTabChange = (nextTab: AssetTab) => {
    setTab(nextTab);
    router.replace(`/assets?tab=${nextTab}`, { scroll: false });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Lainnya"
        title="Aset"
        description="Emas dan target tabungan keluarga"
        leading={
          <Link
            href="/home"
            aria-label="Kembali ke Beranda"
            className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-card-border bg-card text-green shadow-xs hover:bg-mint md:flex"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
        }
        beforeTitle={
          <Link
            href="/home"
            className="mb-2 inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-green hover:bg-mint md:hidden"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Kembali ke Beranda
          </Link>
        }
        actions={
          tab === "emas" ? (
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-green px-4 text-sm font-semibold text-white shadow-xs hover:bg-brand-green-hover sm:w-auto"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Tambah Emas
            </button>
          ) : undefined
        }
      />

      <SegmentedControl
        label="Jenis aset"
        value={tab}
        options={ASSET_TAB_OPTIONS}
        onChange={handleTabChange}
      />

      <div
        id={`assets-tabpanel-${tab}`}
        role="tabpanel"
        aria-labelledby={`assets-tab-${tab}`}
      >
        {tab === "emas" ? (
          <GoldPageView
            embedded
            addOpen={addOpen}
            onAddOpenChange={setAddOpen}
          />
        ) : (
          <GoalsPageView embedded />
        )}
      </div>
    </div>
  );
}
