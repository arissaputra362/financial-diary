import { AppShell } from "@/components/layout/AppShell";
import { BalanceAdjustmentView } from "@/components/wallets/BalanceAdjustmentView";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function WalletAdjustPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const walletId = typeof params.walletId === "string" && UUID_PATTERN.test(params.walletId)
    ? params.walletId
    : undefined;
  return (
    <AppShell>
      <BalanceAdjustmentView initialWalletId={walletId} />
    </AppShell>
  );
}
