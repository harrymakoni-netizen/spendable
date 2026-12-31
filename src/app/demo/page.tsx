import type { Metadata } from "next";
import { Demo } from "@/components/demo/demo";
import { Page } from "@/components/page";
import { PhoneCode } from "@/components/phone-code";

export const metadata: Metadata = { title: "Try a payday", description: "Choose as Maya, pay as the lead, and watch both screens. No wallet or email needed." };

export default function DemoPage() {
  return (
    <Page app bleed>
      <Demo phoneCode={<PhoneCode />} />
    </Page>
  );
}
