import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { DemoOnly } from "@/components/live/bits";
import { PaydayView } from "@/components/live/payday-view";
import { Page } from "@/components/page";
import { isIntegration } from "@/config/env";
import { AppError } from "@/server/errors";
import { getPaydayForLead } from "@/server/paydays";
import { currentPerson } from "@/server/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Payday", robots: { index: false }, referrer: "no-referrer" };

export default async function PaydayPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isIntegration()) return <Page><DemoOnly what="This payday" /></Page>;
  const { id } = await params;
  const person = await currentPerson();
  if (!person?.canLead) redirect("/paydays/new");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const payday = await getPaydayForLead(person, id).catch((error: unknown) => {
    if (error instanceof AppError && error.status === 404) return null;
    throw error;
  });
  if (!payday) notFound();
  return <Page app><PaydayView initial={payday} /></Page>;
}
