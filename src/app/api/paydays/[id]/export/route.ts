import { Empty, route } from "@/server/http";
import { exportPayday } from "@/server/paydays";
import { requireLead } from "@/server/session";

export const GET = route("paydays.export", Empty, async ({ params }) => exportPayday(await requireLead(), params.id!));
