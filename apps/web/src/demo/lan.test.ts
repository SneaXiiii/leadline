import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, test } from "vitest";
import { lanAddresses } from "./lan.ts";

const v4 = (address: string, internal = false): NetworkInterfaceInfo => ({
  address,
  netmask: "255.255.255.0",
  family: "IPv4",
  mac: "00:00:00:00:00:00",
  internal,
  cidr: `${address}/24`,
});

describe("lanAddresses", () => {
  test("puts the Wi-Fi address first, after leaving out loopback and virtual adapters", () => {
    const found = lanAddresses({
      "Loopback Pseudo-Interface 1": [v4("127.0.0.1", true)],
      "vEthernet (WSL (Hyper-V firewall))": [v4("172.25.48.1")],
      "Wi-Fi": [
        v4("192.168.1.23"),
        { ...v4("fe80::1"), family: "IPv6", cidr: "fe80::1/64", scopeid: 1 },
      ],
      Ethernet: [v4("169.254.10.2")],
    });
    expect(found).toEqual([
      { address: "192.168.1.23", adapter: "Wi-Fi" },
      { address: "172.25.48.1", adapter: "vEthernet (WSL (Hyper-V firewall))" },
    ]);
  });

  test("finds nothing when the computer isn't on a network", () => {
    expect(lanAddresses({ lo: [v4("127.0.0.1", true)] })).toEqual([]);
  });
});
