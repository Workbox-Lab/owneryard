import { zaPack } from "@tallyhand/country-za";

import { openDatabase } from "../client.js";
import { fictionalDemoBusiness, seedDemoBusiness } from "../seed.js";

const url = process.env.DATABASE_URL;
if (url === undefined || url.length === 0) {
  throw new Error("DATABASE_URL is required");
}

const database = openDatabase(url);
try {
  const seeded = await seedDemoBusiness(database.db, zaPack);
  const demo = fictionalDemoBusiness;
  console.log(
    `Fictional demo ${demo.businessName} (${seeded.businessId}), created=${String(seeded.created)}. Not a real business.`,
  );
  console.log(`Owner ${demo.owner.email}`);
  console.log(`Staff ${demo.staff.email}`);
  console.log(`Accountant ${demo.accountant.email}`);
} finally {
  await database.close();
}
