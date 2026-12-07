import type { NetworkInterfaceInfo } from "node:os";

// The addresses other devices on the network can open the demo at (task 6.2).

/** Adapters that aren't the real network: WSL, Hyper-V, Docker, VirtualBox, VPNs and so on. */
const VIRTUAL =
  /vethernet|wsl|hyper-v|docker|virtualbox|vmware|vbox|loopback|tailscale|zerotier|utun|tun\d|tap/i;

/** 192.168.x.x, 10.x.x.x and 172.16-31.x.x: the ranges home and office networks use. */
function isPrivate(address: string): boolean {
  const [a = 0, b = 0] = address.split(".").map(Number);
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/**
 * This computer's IPv4 addresses on its network, the likeliest one first: private addresses on
 * real adapters (Wi-Fi, Ethernet) before virtual ones. Loopback and link-local are left out.
 */
export function lanAddresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): { address: string; adapter: string }[] {
  const found = Object.entries(interfaces).flatMap(([adapter, infos]) =>
    (infos ?? [])
      .filter((i) => i.family === "IPv4" && !i.internal && !i.address.startsWith("169.254."))
      .map((i) => ({ address: i.address, adapter })),
  );
  const rank = (a: { address: string; adapter: string }) =>
    (VIRTUAL.test(a.adapter) ? 2 : 0) + (isPrivate(a.address) ? 0 : 1);
  return found.sort((x, y) => rank(x) - rank(y));
}
