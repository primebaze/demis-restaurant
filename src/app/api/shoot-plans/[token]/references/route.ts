import { getShootReference } from "@/lib/shoot-reference-api";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ token: string }> };
export async function GET(req: Request, props: Context) {
  const params = await props.params;
  return getShootReference(req, { kind: "viewer", token: params.token });
}
