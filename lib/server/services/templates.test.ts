import { beforeEach, describe, expect, it } from "vitest";
import { createFakeLedger, createFakeStore, type FakeStore } from "../testing/fakes";
import type { LedgerRepositories } from "../repositories/ledger";
import { IdempotencyService } from "./idempotency";
import { MAX_QUICK_TEMPLATES, QuickTemplateService } from "./templates";
import type { CreateQuickTemplateInput } from "../contracts/retention";

const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const OWNER = { userId: OWNER_ID, householdId: HOUSEHOLD, role: "OWNER" };
const MEMBER = { userId: MEMBER_ID, householdId: HOUSEHOLD, role: "MEMBER" };
const W_SHARED = "66666666-6666-4666-8666-666666666666";
const W_OWNER = "77777777-7777-4777-8777-777777777777";
const W_MEMBER = "88888888-8888-4888-8888-888888888888";

function seedWallet(store: FakeStore, id: string, owner: string, scope: "SHARING" | "PERSONAL") {
  store.wallets.push({
    id,
    householdId: HOUSEHOLD,
    createdByUserId: owner,
    createdByDisplayName: owner === OWNER_ID ? "Owner" : "Member",
    scope,
    name: `Dompet ${id.slice(0, 4)}`,
    purpose: null,
    openingBalanceMinor: 0,
    officialInstitutionId: null,
    customInstitutionId: null,
    institution: null,
    archivedAt: null,
    archivedByUserId: null,
    systemKey: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function setup(): { service: QuickTemplateService; repos: LedgerRepositories; store: FakeStore } {
  const store = createFakeStore();
  seedWallet(store, W_SHARED, OWNER_ID, "SHARING");
  seedWallet(store, W_OWNER, OWNER_ID, "PERSONAL");
  seedWallet(store, W_MEMBER, MEMBER_ID, "PERSONAL");
  const { repos, transaction } = createFakeLedger(store);
  const service = new QuickTemplateService(repos, transaction, new IdempotencyService(transaction));
  return { service, repos, store };
}

const baseInput: CreateQuickTemplateInput = {
  label: "Kopi susu",
  type: "MONEY_OUT",
  amountMinor: 22_000,
  category: "food",
  walletId: W_MEMBER,
};

describe("QuickTemplateService", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("creates, lists, updates, and soft-deletes a private template", async () => {
    const created = await ctx.service.create(MEMBER, baseInput);
    expect(created).toMatchObject({ label: "Kopi susu", amountMinor: 22_000, walletId: W_MEMBER });
    expect((await ctx.service.list(MEMBER)).map((item) => item.id)).toEqual([created.id]);
    expect(await ctx.service.list(OWNER)).toEqual([]);

    const updated = await ctx.service.update(MEMBER, created.id, { label: "Kopi", amountMinor: 25_000 });
    expect(updated).toMatchObject({ label: "Kopi", amountMinor: 25_000 });

    await ctx.service.remove(MEMBER, created.id);
    expect(await ctx.service.list(MEMBER)).toEqual([]);
  });

  it("enforces the 6 active template limit and frees a slot after delete", async () => {
    const ids: string[] = [];
    for (let i = 0; i < MAX_QUICK_TEMPLATES; i += 1) {
      const created = await ctx.service.create(MEMBER, { ...baseInput, label: `Favorit ${i}` });
      ids.push(created.id);
    }
    await expect(
      ctx.service.create(MEMBER, { ...baseInput, label: "Ke-7" }),
    ).rejects.toMatchObject({ statusCode: 422, code: "TEMPLATE_LIMIT_REACHED" });
    await ctx.service.remove(MEMBER, ids[0]!);
    const seventh = await ctx.service.create(MEMBER, { ...baseInput, label: "Ke-7" });
    expect(seventh.label).toBe("Ke-7");
  });

  it("isolates users and rejects wallets outside the actor scope", async () => {
    const ownerTemplate = await ctx.service.create(OWNER, {
      ...baseInput,
      walletId: W_SHARED,
    });
    expect(await ctx.service.list(MEMBER)).toEqual([]);
    await expect(ctx.service.update(MEMBER, ownerTemplate.id, { label: "Curi" })).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(ctx.service.remove(MEMBER, ownerTemplate.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      ctx.service.create(MEMBER, { ...baseInput, walletId: W_OWNER }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("records a template as today's transaction and is idempotent per key", async () => {
    const template = await ctx.service.create(MEMBER, baseInput);
    const first = await ctx.service.record(MEMBER, template.id, "key-template-record-1");
    const second = await ctx.service.record(MEMBER, template.id, "key-template-record-1");
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const firstBody = first.body as { transaction: { id: string; amountMinor: number; type: string } };
    const secondBody = second.body as { transaction: { id: string } };
    expect(firstBody.transaction.id).toBe(secondBody.transaction.id);
    expect(firstBody.transaction.amountMinor).toBe(22_000);
    expect(firstBody.transaction.type).toBe("MONEY_OUT");
    expect(ctx.store.transactions).toHaveLength(1);
  });

  it("does not let another user record someone else's template", async () => {
    const template = await ctx.service.create(OWNER, { ...baseInput, walletId: W_SHARED });
    await expect(ctx.service.record(MEMBER, template.id, undefined)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
