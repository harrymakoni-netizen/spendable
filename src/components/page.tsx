import "server-only";
import { connection } from "next/server";
import { isIntegration } from "@/config/env";
import { PageFrame, type PageProps } from "./page-frame";

/** Reads the server’s mode on each request, so the menu never offers something this server can’t do. */
export async function Page(props: PageProps) {
  await connection();
  return <PageFrame {...props} payouts={isIntegration()} />;
}
