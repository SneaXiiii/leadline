import { z } from "zod";

/** A lead in the call queue (task 5.6). */
export const claimRef = z.object({ leadId: z.uuid({ error: "Choose a valid lead." }) });
