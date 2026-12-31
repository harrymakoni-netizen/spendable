import "server-only";
import { connection } from "next/server";
import { capabilities } from "@/server/capabilities";
import { PageFrame, type PageProps } from "./page-frame";

/** Asks what this server can do on each request, so the menu never offers something this server can’t do. */
export async function Page(props: PageProps) {
  await connection();
  const { payouts } = await capabilities();
  return <PageFrame {...props} payouts={payouts} />;
}
