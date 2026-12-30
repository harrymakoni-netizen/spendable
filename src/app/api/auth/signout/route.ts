import { Empty, route } from "@/server/http";
import { endSession } from "@/server/session";

export const POST = route("auth.signout", Empty, () => endSession());
