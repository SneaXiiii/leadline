import { z } from "zod";

/** One change in a record's history to undo (task 5.7): its audit entry. */
export const undoInput = z.object({ auditId: z.uuid({ error: "Choose a valid change." }) });
