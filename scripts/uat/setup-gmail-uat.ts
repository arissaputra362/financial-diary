/**
 * Seeds a clean local PostgreSQL UAT household for Gmail Sync & PWA Push testing.
 * Usage:
 *   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/financial_planner_uat_gmail bun scripts/uat/setup-gmail-uat.ts
 */

import bcrypt from "bcryptjs";
import { createIntegrationPrisma } from "../../lib/server/testing/integration-db";

const OWNER_EMAIL = "owner@uat.local";
const MEMBER_EMAIL = "member@uat.local";
const PASSWORD = "Password123!";

const prisma = createIntegrationPrisma();

try {
  const existing = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
  if (existing) {
    console.log(`[uat-seed] Accounts already exist (${OWNER_EMAIL}, ${MEMBER_EMAIL}). Skipping.`);
  } else {
    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const owner = await prisma.user.create({
      data: { email: OWNER_EMAIL, passwordHash, displayName: "Aris (Owner UAT)" },
    });
    const member = await prisma.user.create({
      data: { email: MEMBER_EMAIL, passwordHash, displayName: "Dina (Member UAT)" },
    });
    const household = await prisma.household.create({
      data: { name: "Keluarga UAT Gmail", ownerUserId: owner.id },
    });
    await prisma.membership.createMany({
      data: [
        { householdId: household.id, userId: owner.id, role: "OWNER", status: "APPROVED" },
        { householdId: household.id, userId: member.id, role: "MEMBER", status: "APPROVED" },
      ],
    });
    await prisma.wallet.createMany({
      data: [
        {
          householdId: household.id,
          createdByUserId: owner.id,
          scope: "PERSONAL",
          name: "BCA Pribadi",
          openingBalanceMinor: 2_500_000,
        },
        {
          householdId: household.id,
          createdByUserId: owner.id,
          scope: "SHARING",
          name: "BCA Bersama",
          openingBalanceMinor: 5_000_000,
        },
        {
          householdId: household.id,
          createdByUserId: owner.id,
          scope: "PERSONAL",
          name: "Bank Jago",
          openingBalanceMinor: 1_500_000,
        },
        {
          householdId: household.id,
          createdByUserId: member.id,
          scope: "PERSONAL",
          name: "Mandiri Dina",
          openingBalanceMinor: 1_000_000,
        },
      ],
    });
    console.log(`[uat-seed] Seeded UAT household successfully!`);
    console.log(`  Owner : ${OWNER_EMAIL} / ${PASSWORD}`);
    console.log(`  Member: ${MEMBER_EMAIL} / ${PASSWORD}`);
  }
} finally {
  await prisma.$disconnect();
}
