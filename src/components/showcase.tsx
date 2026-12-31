"use client";

import { demoReducer, initialDemo, leadView, type DemoAction, type DemoState, type PersonId } from "@/domain/demo";
import { LeadScreen } from "./demo/lead-screen";
import { MayaPhone } from "./demo/maya-phone";

const play = (...actions: DemoAction[]) => actions.reduce<DemoState>(demoReducer, initialDemo());
const settled = (person: PersonId): DemoAction[] => [{ type: "approve", person }, ...(["signing", "submitted", "confirming"] as const).map((from): DemoAction => ({ type: "advance", person, run: 1, tries: 1, from }))];
const choosing = play({ type: "choose", person: "maya", network: "solana" }, { type: "planCard", cents: 10_000n });
const paying = play(
  { type: "choose", person: "maya", network: "solana" }, { type: "saveChoice" },
  ...settled("tari"),
);
const spending = play(
  { type: "choose", person: "maya", network: "solana" }, { type: "planCard", cents: 10_000n }, { type: "saveChoice" },
  ...settled("maya"), { type: "fundCard" }, { type: "purchase" },
);
const still = () => undefined;

/** The product’s real screens, held still. Hidden from assistive tech because the demo itself is a click away. */
export function Showcase() {
  return (
    <section className="mt-14 overflow-hidden bg-ink text-white lg:mt-20" aria-labelledby="screens">
      <div className="mx-auto max-w-[84rem] px-4 pt-16 sm:px-8 lg:pt-24">
        <div className="grid gap-5 lg:grid-cols-2 lg:gap-16">
          <h2 id="screens" className="text-[clamp(2rem,4.4vw,3.5rem)]"><span className="whitespace-nowrap">Maya picks.</span> <span className="whitespace-nowrap">You pay.</span> <span className="block">She spends.</span></h2>
          <p className="max-w-[52ch] content-end text-inkwash sm:text-[1.0625rem]">
            She agrees to the least she’ll receive. If fees push it lower, you can’t pay until she says yes again. You see her network and wallet, and nothing about her card.
          </p>
        </div>
        <div inert aria-hidden="true" className="mx-auto mt-12 max-w-[26rem] pb-16 text-ink select-none sm:max-w-none lg:mt-16 lg:pb-24">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-center sm:gap-6 xl:items-center xl:justify-between">
            <div className="w-[24rem] self-start [zoom:.7] md:[zoom:.8] [&_.phone]:overflow-hidden [&_.phone]:rounded-[40px] [&_.phone]:border-[9px] [&_.phone]:border-inkhover">
              <MayaPhone state={choosing} dispatch={still} id="show-a" />
            </div>
            <div className="hidden w-[43rem] [zoom:.84] xl:block [&_.panel]:rounded-lg!">
              <LeadScreen view={leadView(paying)} dispatch={still} />
            </div>
            <div className="z-10 -mt-64 w-[24rem] self-end [zoom:.7] sm:mt-24 sm:self-start md:[zoom:.8] xl:mt-0 xl:self-center [&_.phone]:overflow-hidden [&_.phone]:rounded-[40px] [&_.phone]:border-[9px] [&_.phone]:border-inkhover">
              <MayaPhone state={spending} dispatch={still} id="show-c" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
