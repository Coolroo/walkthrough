// Writes dist/tour.schema.json from the built schema module (npm run build).
import { writeFileSync } from "node:fs";

const { TOUR_SCHEMA } = await import("../dist/schema/index.js");
writeFileSync(
  new URL("../dist/tour.schema.json", import.meta.url),
  `${JSON.stringify(TOUR_SCHEMA, null, 2)}\n`,
);
