import { PageHeader } from "@/components/layout/PageHeader";
import { GoalsSection } from "./GoalsSection";

export interface GoalsPageViewProps {
  embedded?: boolean;
}

/** Dedicated savings-goal page: list, create, progress, detail, and trash. */
export function GoalsPageView({ embedded = false }: GoalsPageViewProps = {}) {
  return (
    <div className="space-y-5 sm:space-y-6">
      {!embedded ? (
        <PageHeader
          title="Target tabungan"
          description="Pelacak target menabung, terpisah dari saldo dompet."
        />
      ) : null}
      <GoalsSection />
    </div>
  );
}
