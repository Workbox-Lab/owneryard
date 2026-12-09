import { zaPack } from "@tallyhand/country-za";

import { openDatabase } from "../client.js";
import { seedBusiness } from "../seed.js";

const url = process.env.DATABASE_URL;
if (url === undefined || url.length === 0) {
  throw new Error("DATABASE_URL is required");
}

const database = openDatabase(url);
try {
  const seeded = await seedBusiness(database.db, {
    pack: zaPack,
    businessName: "Signage Co",
    timezone: "Africa/Johannesburg",
    staffApproveMaxMinor: 500_000n,
    stepUpMinor: 5_000_000n,
    owner: { email: "owner@example.com", name: "Owner" },
  });
  console.log(
    `seeded business ${seeded.businessId} for ${zaPack.code} ${zaPack.currency}`,
  );
} finally {
  await database.close();
}
