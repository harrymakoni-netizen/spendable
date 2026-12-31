import "server-only";
import { encode } from "uqr";
import { env } from "@/config/env";

/** Always the public example and nothing else. A private invitation must never end up in a code people can photograph. */
export function phoneCodeAddress(origin: string): string {
  return new URL("/demo", origin).href;
}

export function PhoneCode() {
  const address = phoneCodeAddress(env().APP_ORIGIN);
  const local = /^https?:\/\/(localhost|127\.|\[::1\])/.test(address);
  const { data, size } = encode(address, { ecc: "M", border: 3 });
  const path = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
  return (
    <aside aria-label="Try it on your phone" className="hidden w-[17rem] content-start rounded-lg bg-white p-5 lg:grid">
      <h2 className="text-xl">Try it on your phone</h2>
      <svg role="img" aria-label={`QR code for ${address}`} data-testid="phone-code" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="mt-3 w-full rounded-sm bg-white">
        <path d={path} fill="#0b2f24" />
      </svg>
      <p className="mt-2 text-[0.9375rem]">{local ? "This copy runs on one computer, so other devices can’t open it." : "It opens its own fresh example. It isn’t linked to this screen."}</p>
    </aside>
  );
}
