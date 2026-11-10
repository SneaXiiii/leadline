/** Places phone calls from the browser (Twilio Voice in production). */
export interface CallProvider {
  placeCall(call: OutgoingCall): Promise<PlacedCall>;
}

export interface OutgoingCall {
  /** E.164 number, e.g. +923001234567. */
  to: string;
  repId: string;
  leadId: string;
}

export interface PlacedCall {
  callId: string;
}

export type CallStatus = "ringing" | "in-progress" | "completed" | "no-answer" | "busy" | "failed";

/** Records calls instead of dialing anyone; tests move each call through its statuses. */
export class FakeCallProvider implements CallProvider {
  readonly calls: (OutgoingCall & PlacedCall & { status: CallStatus; durationSec: number })[] = [];
  private nextId = 1;

  async placeCall(call: OutgoingCall): Promise<PlacedCall> {
    if (!/^\+[1-9]\d{6,14}$/.test(call.to)) {
      throw new Error(`Not an E.164 phone number: ${call.to}`);
    }
    const callId = `fake-call-${this.nextId++}`;
    this.calls.push({ ...call, callId, status: "ringing", durationSec: 0 });
    return { callId };
  }

  setStatus(callId: string, status: CallStatus, durationSec = 0): void {
    const call = this.calls.find((c) => c.callId === callId);
    if (!call) throw new Error(`Unknown call ${callId}`);
    call.status = status;
    call.durationSec = durationSec;
  }
}
