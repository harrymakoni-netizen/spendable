import type { Metadata } from "next";
import { Demo } from "@/components/demo/demo";
import { Page } from "@/components/ui";

export const metadata: Metadata = { title: "Try a payday", description: "Decide where Maya gets paid, approve three simulated payments and use a virtual card. No wallet or email needed." };

export default function DemoPage() {
  return (
    <Page>
      <Demo />
    </Page>
  );
}
