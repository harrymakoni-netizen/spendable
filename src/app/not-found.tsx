import Link from "next/link";
import { Page } from "@/components/page";

export default function NotFound() {
  return (
    <Page narrow>
      <div className="grid gap-5 pt-12">
        <h1 className="text-[clamp(1.9rem,6vw,2.8rem)]">We can’t find that page</h1>
        <p>The address may be wrong, or you may need to sign in with a different email.</p>
        <div><Link href="/" className="btn btn-primary">Go to the home page</Link></div>
      </div>
    </Page>
  );
}
