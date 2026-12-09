import { migrateDown, migrateUp } from "../migrate.js";

const url = process.env.DATABASE_URL;
const command = process.argv[2];

if (url === undefined || url.length === 0) {
  throw new Error("DATABASE_URL is required");
}

if (command === "up") {
  await migrateUp(url);
} else if (command === "down") {
  await migrateDown(url);
} else {
  throw new Error('Use "up" or "down"');
}
