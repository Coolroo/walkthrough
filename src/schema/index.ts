// @coolroo/walkthrough/schema: the JSON Schema of a tour document and the
// checks a document passes before it is used (`validateTour`). The schema
// is also published as a file: `@coolroo/walkthrough/tour.schema.json`.
export { TOUR_SCHEMA, TOUR_SCHEMA_ID } from "../core/schema.js";
export {
  MAX_VERSION,
  TEXT_TAGS,
  TOUR_ID,
  textKeys,
  validateTour,
  type NameSet,
  type TourProblem,
  type ValidateOptions,
  type ValidateResult,
} from "../core/validate.js";
