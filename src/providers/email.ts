/** Sends email from a rep's own mailbox (Gmail or Outlook). */
export interface EmailProvider {
  send(message: OutgoingEmail): Promise<SentEmail>;
}

export interface OutgoingEmail {
  from: string;
  to: string;
  subject: string;
  body: string;
  /** Reply inside an existing thread. */
  threadId?: string;
}

export interface SentEmail {
  messageId: string;
  threadId: string;
}

/** Keeps sent mail in memory instead of delivering it; the dev inbox page reads `sent`. */
export class FakeEmailProvider implements EmailProvider {
  readonly sent: (OutgoingEmail & SentEmail & { sentAt: Date })[] = [];
  private nextId = 1;

  constructor(private readonly now: () => Date = () => new Date()) {}

  async send(message: OutgoingEmail): Promise<SentEmail> {
    const messageId = `fake-msg-${this.nextId++}`;
    const threadId = message.threadId ?? `fake-thread-${messageId}`;
    this.sent.push({ ...message, messageId, threadId, sentAt: this.now() });
    return { messageId, threadId };
  }
}
