import { formatCents } from "@/domain/money";

/** A drawn card, with only what the owner needs: balance, last four digits and whether it’s frozen. */
export function VirtualCard({ balance, last4, frozen, label }: { balance: bigint | null; last4: string | null; frozen: boolean; label: string }) {
  return (
    <div
      className={`relative flex aspect-[1.62] w-full max-w-88 flex-col justify-between overflow-hidden rounded-[14px] border-[1.5px] border-ink p-5 ${
        frozen ? "bg-ivory text-ink" : "bg-ink text-paper"
      }`}
    >
      <div aria-hidden="true" className={`absolute inset-y-0 right-14 border-l-2 border-dashed ${frozen ? "border-field" : "border-paper/60"}`} />
      <div aria-hidden="true" className={`absolute inset-y-0 right-0 w-14 ${frozen ? "bg-rule" : "bg-lime"}`} />
      <p className="relative font-medium">{label}</p>
      <div className="relative">
        <p className="money text-[2.4rem] leading-none font-semibold">{balance === null ? "Balance pending" : `$${formatCents(balance)}`}</p>
        <p className="figures mt-3 flex gap-4 text-[0.9375rem]">
          <span>{last4 ? `Ends in ${last4}` : "Number pending"}</span>
          <span>{frozen ? "Frozen" : "Ready to use"}</span>
        </p>
      </div>
    </div>
  );
}
