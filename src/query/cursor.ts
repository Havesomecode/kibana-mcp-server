import { z } from "zod";

const cursorSchema = z.object({
  source_id: z.string().min(1),
  sort: z.enum(["asc", "desc"]),
  sort_by: z.string().min(1),
  values: z.array(z.unknown()).min(1),
});

export type QueryCursorPayload = z.infer<typeof cursorSchema>;

export const invalidCursorMessage = "Invalid cursor for this query. Start again without a cursor.";

export function encodeQueryCursor(payload: QueryCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeQueryCursor(cursor: string): QueryCursorPayload {
  const bytes = Buffer.from(cursor, "base64url");
  if (bytes.toString("base64url") !== cursor) {
    throw new Error(invalidCursorMessage);
  }

  try {
    const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return cursorSchema.parse(JSON.parse(json));
  } catch {
    throw new Error(invalidCursorMessage);
  }
}
