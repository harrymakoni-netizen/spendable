"use client";

import { PageFrame } from "@/components/page-frame";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <PageFrame narrow>
      <div role="alert" className="grid gap-5 pt-12">
        <h1 className="text-[clamp(1.9rem,6vw,2.8rem)]">This page didn’t load</h1>
        <p>Loading a page never sends money. Anything already sent keeps moving on its own network. Try again to see where it is.</p>
        <div><button type="button" className="btn btn-primary" onClick={reset}>Try again</button></div>
      </div>
    </PageFrame>
  );
}
