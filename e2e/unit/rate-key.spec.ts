import { test, expect } from "@playwright/test";
import { ipRateKey, clientRateKey } from "../../lib/rate-limit";

test.describe("Clé de limitation par IP", () => {
  test("IPv4 inchangée", () => expect(ipRateKey("203.0.113.7")).toBe("203.0.113.7"));
  test("IPv4-mappée → IPv4", () => expect(ipRateKey("::ffff:1.2.3.4")).toBe("1.2.3.4"));
  test("deux IPv6 du même /64 → même clé", () => {
    expect(ipRateKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(ipRateKey("2001:db8:1:2::1"));
    expect(ipRateKey("2001:DB8:1:2:0:0:0:1")).toBe(ipRateKey("2001:db8:1:2::ffff"));
  });
  test("/64 différents → clés différentes", () => {
    expect(ipRateKey("2001:db8:1:2::1")).not.toBe(ipRateKey("2001:db8:1:3::1"));
  });
  test("loopback et zone", () => {
    expect(ipRateKey("::1")).toBe("0:0:0:0::/64");
    expect(ipRateKey("fe80::1%eth0")).toBe(ipRateKey("fe80::2"));
  });
  test("valeur inattendue conservée", () => expect(ipRateKey("unknown")).toBe("unknown"));
  test("clientRateKey : premier x-forwarded-for, repli x-real-ip, puis unknown", () => {
    const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
    expect(clientRateKey(h({ "x-forwarded-for": "2001:db8::1, 10.0.0.1" }))).toBe(ipRateKey("2001:db8::1"));
    expect(clientRateKey(h({ "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8");
    expect(clientRateKey(h({}))).toBe("unknown");
  });
});
