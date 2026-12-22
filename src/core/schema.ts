/**
 * The JSON Schema of a tour document (draft 2020-12), for editors and for
 * checks outside JavaScript. It holds the shape only; `validateTour` also
 * checks what a schema cannot: kinds and conditions against a registry,
 * anchors, the words in each locale, rich-text tags and the version rule.
 *
 * Fields a host adds (an `area`, a group's words) are allowed: a document
 * may carry more than the library reads.
 */
export const TOUR_SCHEMA_ID = "https://unpkg.com/@coolroo/walkthrough/dist/tour.schema.json";

const id = { type: "string", pattern: "^[a-z0-9-]{1,64}$" } as const;

export const TOUR_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: TOUR_SCHEMA_ID,
  title: "Walkthrough tour",
  description:
    "A tutorial as data: its steps, the controls they point at by anchor id, and its words per locale.",
  type: "object",
  required: ["id", "version", "title", "steps"],
  properties: {
    $schema: { type: "string" },
    id: { ...id, description: "Never changes." },
    version: {
      type: "integer",
      minimum: 1,
      maximum: 1_000_000,
      description: "Raise it when the steps change: saved progress starts again.",
    },
    title: { $ref: "#/$defs/text" },
    summary: { $ref: "#/$defs/text" },
    done: { $ref: "#/$defs/text" },
    group: { type: "string" },
    minutes: { type: "number", exclusiveMinimum: 0 },
    page: { type: "string", description: "A route pattern, such as /projects/[project]." },
    needs: { type: "array", items: { type: "string" } },
    help: { type: "string" },
    audience: { description: "Who may see it, read by the host." },
    steps: { type: "array", minItems: 1, items: { $ref: "#/$defs/step" } },
    messages: {
      type: "object",
      description: "Words per locale: { \"en\": { \"steps.open.title\": \"…\" } }, flat or nested.",
      additionalProperties: { $ref: "#/$defs/messageTree" },
    },
  },
  additionalProperties: true,
  $defs: {
    text: {
      oneOf: [
        { type: "string" },
        {
          type: "object",
          required: ["key"],
          properties: { key: { type: "string" }, values: { type: "object" } },
          additionalProperties: false,
        },
        {
          type: "object",
          required: ["locales"],
          properties: {
            locales: { type: "object", additionalProperties: { type: "string" } },
            values: { type: "object" },
          },
          additionalProperties: false,
        },
      ],
    },
    messageTree: {
      type: "object",
      additionalProperties: {
        oneOf: [{ type: "string" }, { $ref: "#/$defs/messageTree" }],
      },
    },
    condition: {
      type: "object",
      required: ["type"],
      properties: {
        type: { type: "string" },
        of: { type: "array", minItems: 1, items: { $ref: "#/$defs/condition" } },
        anchor: { type: "string" },
      },
      additionalProperties: true,
    },
    stepFields: {
      type: "object",
      required: ["kind"],
      properties: {
        kind: { type: "string" },
        anchor: { type: "string", minLength: 1 },
        key: { type: "string" },
        title: { $ref: "#/$defs/text" },
        body: { $ref: "#/$defs/text" },
        slow: { $ref: "#/$defs/text" },
        until: { $ref: "#/$defs/condition" },
        timeout: { type: "number", exclusiveMinimum: 0 },
        route: { type: "string" },
      },
      additionalProperties: true,
    },
    step: {
      allOf: [
        { $ref: "#/$defs/stepFields" },
        {
          type: "object",
          required: ["id"],
          properties: {
            id,
            by: { type: "string" },
            forms: {
              type: "object",
              minProperties: 1,
              additionalProperties: { $ref: "#/$defs/stepFields" },
            },
          },
        },
        {
          if: { properties: { kind: { const: "go" } } },
          then: { required: ["route"] },
        },
        {
          if: { properties: { kind: { const: "wait" } } },
          then: { required: ["until"] },
        },
        {
          if: { properties: { kind: { const: "state" } } },
          then: { required: ["by", "forms"] },
        },
      ],
    },
  },
} as const;
